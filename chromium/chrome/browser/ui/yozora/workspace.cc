// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/workspace.h"

#include <algorithm>
#include <limits>
#include <utility>
#include <vector>

#include "base/auto_reset.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/time/time.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/resource_coordinator/tab_lifecycle_unit_external.h"
#include "chrome/browser/sessions/session_service.h"
#include "chrome/browser/sessions/session_service_factory.h"
#include "chrome/browser/themes/theme_service.h"
#include "chrome/browser/themes/theme_service_factory.h"
#include "chrome/browser/ui/browser_tabstrip.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/alert/tab_alert_controller.h"
#include "chrome/browser/ui/tabs/tab_change_type.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_strip_api/tab_strip_model_impl/converters/tab_converters.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/browser/ui/webui/yozora/yozora_tab_data.h"
#include "chrome/browser/ui/yozora/address.h"
#include "components/browser_apis/tab_strip/types/tab_states.h"
#include "components/prefs/pref_service.h"
#include "components/sessions/content/session_tab_helper.h"
#include "components/tabs/public/split_tab_data.h"
#include "components/tabs/public/tab_alert.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/favicon_status.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_entry.h"
#include "content/public/browser/web_contents.h"
#include "skia/ext/codec_utils.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "ui/base/base_window.h"
#include "ui/base/page_transition_types.h"
#include "url/url_constants.h"

namespace yozora {
namespace {

double Now() {
  return base::Time::Now().InMillisecondsFSinceUnixEpoch();
}

std::string ProfileId(Profile* profile) {
  if (profile->IsOffTheRecord()) {
    return "private";
  }
  std::string name = profile->GetPath().BaseName().AsUTF8Unsafe();
  return name == "Default" ? "default" : name;
}

}  // namespace

DEFINE_USER_DATA(Workspace);

Workspace::Workspace(BrowserWindowInterface& browser)
    : browser_(browser),
      scoped_(browser.GetUnownedUserDataHost(), *this),
      state_(ProfileId(browser.GetProfile())) {
  if (!IsPrivate()) {
    auto* local = g_browser_process->local_state();
    auto* profile = browser.GetProfile()->GetPrefs();
    if (local->GetString(prefs::kShellState).empty()) {
      // Preserve the profile copy as a fallback for older installations.
      const auto& legacy = profile->GetString(prefs::kShellState);
      if (!legacy.empty()) {
        local->SetString(prefs::kShellState, legacy);
      }
    }
    Load();
    // Give a new profile a stable initial space before another window opens.
    if (state_.needs_initial_space() && !ReceivingSpace(state_.profile())) {
      Commit();
    }
    prefs_.Init(local);
    prefs_.Add(prefs::kShellState,
               base::BindRepeating(&Workspace::Load, base::Unretained(this)));
    archive_timer_.Start(FROM_HERE, base::Minutes(5), this,
                         &Workspace::ArchiveIdleTabs);
  }
  current_ = state_.First().id;
  auto* model = browser.GetTabStripModel();
  model->AddObserver(this);
  for (int i = 0; i < model->count(); ++i) {
    Attach(model->GetWebContentsAt(i));
  }
  OnActiveChanged(model->GetActiveWebContents());
}

Workspace::~Workspace() {
  browser_->GetTabStripModel()->RemoveObserver(this);
}

// static
Workspace* Workspace::From(BrowserWindowInterface* browser) {
  return browser ? Get(browser->GetUnownedUserDataHost()) : nullptr;
}

void Workspace::OnTabChangedAt(tabs::TabInterface* tab, TabChangeType change) {
  auto entry = tabs_.find(tab->GetContents());
  if (entry != tabs_.end()) {
    if (change == TabChangeType::kAll)
      entry->second.icon.reset();
    entry->second.requested_mute.reset();
    // Once a real document has committed, a later visit to about:blank
    // belongs to the user. A cancelled navigation must leave the spare alone.
    if (entry->second.spare &&
        !IsPlaceholder(tab->GetContents()->GetLastCommittedURL(),
                       /*spare=*/true)) {
      entry->second.spare = false;
      Remember(tab->GetContents(), entry->second);
    }
  }
  ScheduleChange();
}
void Workspace::OnSplitTabChanged(const SplitTabChange&) {
  splits_dirty_ = true;
  ScheduleChange();
}

bool Workspace::IsPrivate() const {
  return browser_->GetProfile()->IsOffTheRecord();
}

base::CallbackListSubscription Workspace::Observe(
    base::RepeatingClosure callback) {
  return changes_.Add(std::move(callback));
}

void Workspace::Load() {
  if (writing_ || IsPrivate()) {
    return;
  }
  splits_dirty_ = true;
  state_.Load(g_browser_process->local_state()->GetString(prefs::kShellState));
  if (!state_.Owns(current_)) {
    current_ = state_.First().id;
  }
  for (auto& [contents, info] : tabs_) {
    const auto home = state_.SpaceForShortcut(info.id);
    if (state_.Owns(home)) {
      info.space = home;
    } else if (!state_.Owns(info.space) || !home.empty()) {
      // Site sessions stay with the original profile. When the saved shortcut
      // changes owner, its open page becomes an ordinary tab in this profile.
      if (!home.empty())
        info.id = NewId("t_");
      info.space = current_;
      Remember(contents, info);
    }
  }
  SyncColorScheme();
  ScheduleChange();
}

std::string Workspace::Theme() const {
  auto name = state_.Theme();
  if (!name.empty())
    return name;
  // Before the first choice, the mode Settings had until there were themes
  // still counts.
  switch (ThemeServiceFactory::GetForProfile(browser_->GetProfile())
              ->GetBrowserColorScheme()) {
    case ThemeService::BrowserColorScheme::kSystem:
      return "system";
    case ThemeService::BrowserColorScheme::kLight:
      return "light";
    case ThemeService::BrowserColorScheme::kDark:
      return "dark";
  }
}

void Workspace::SyncColorScheme() {
  // Pages, menus and Chromium's own dialogs are light or dark with the theme.
  // That setting belongs to a profile, whereas a theme is for all of them, so
  // each window brings its own profile into line.
  const auto mode = ModeOf(state_.Theme());
  if (!mode)
    return;
  auto scheme = ThemeService::BrowserColorScheme::kSystem;
  if (*mode == ThemeMode::kLight)
    scheme = ThemeService::BrowserColorScheme::kLight;
  else if (*mode == ThemeMode::kDark)
    scheme = ThemeService::BrowserColorScheme::kDark;
  auto* themes = ThemeServiceFactory::GetForProfile(browser_->GetProfile());
  if (themes->GetBrowserColorScheme() != scheme)
    themes->SetBrowserColorScheme(scheme);
}

bool Workspace::Commit() {
  splits_dirty_ = true;
  if (!IsPrivate()) {
    auto serialized = state_.Serialize();
    if (!serialized) {
      // Refuse to replace an unknown format or a file we cannot round trip.
      Load();
      return false;
    }
    base::AutoReset<bool> guard(&writing_, true);
    g_browser_process->local_state()->SetString(prefs::kShellState,
                                                *serialized);
  }
  ScheduleChange();
  return true;
}

void Workspace::ScheduleChange() {
  // A click can invalidate both the sender and the surrounding menu. Rebuild
  // views only once the tab strip and any nested observers have unwound.
  if (!pending_change_) {
    pending_change_ = true;
    base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&Workspace::Notify, weak_.GetWeakPtr()));
  }
}

void Workspace::Notify() {
  // Native split observers can run between the move and the final reversal.
  // Wait until Chromium has finished both before touching the tab strip.
  if (std::exchange(splits_dirty_, false))
    ReconcileSplits();
  pending_change_ = false;
  changes_.Notify();
}

const std::string& Workspace::TabIcon(tabs::TabInterface* tab, TabInfo& info) {
  auto* active = browser_->GetTabStripModel()->GetActiveWebContents();
  const bool selected = active == tab->GetContents();
  if (!info.icon || info.icon_active != selected) {
    // Chromium 159 also supplies a themed bitmap for the default globe.
    // Keep Yozora's own fallback when the page provided no actual icon.
    auto* entry = tab->GetContents()->GetController().GetLastCommittedEntry();
    if (!entry ||
        (!entry->GetFavicon().valid && !entry->GetURL().SchemeIs("chrome"))) {
      info.icon_active = selected;
      info.icon = std::string();
      return *info.icon;
    }
    // Match the same themed 1x bitmap sent to the old window by the native
    // tab strip, including chrome:// icons and monochrome site icons.
    const auto& colors =
        (active ? active : tab->GetContents())->GetColorProvider();
    const auto data = tabs_api::converters::BuildMojoTab(
        tab, colors, {.is_active = selected, .is_selected = selected});
    const auto* bitmap =
        data.favicon.isNull() ? nullptr : data.favicon.bitmap();
    info.icon = bitmap && !bitmap->isNull()
                    ? skia::EncodePngAsDataUri(bitmap->pixmap())
                    : std::string();
    info.icon_active = selected;
  }
  return *info.icon;
}

void Workspace::UpdateSound(tabs::TabInterface* tab,
                            TabInfo& info,
                            base::TimeTicks now) {
  auto* contents = tab->GetContents();
  if (auto* controller = tabs::TabAlertController::From(tab)) {
    const auto alerts = controller->GetAllActiveAlerts();
    info.audible = std::ranges::contains(alerts, tabs::TabAlert::kAudioPlaying);
    info.muted = std::ranges::contains(alerts, tabs::TabAlert::kAudioMuting);
  } else {
    info.audible = contents->IsCurrentlyAudible();
    info.muted = contents->IsAudioMuted();
  }
  // The pending choice updates the button only. A silent page receiving
  // a mute command must not create a player in the sidebar.
  info.playback.Observe(contents->GetLastCommittedURL(),
                        info.audible || info.muted, now);
}

bool Workspace::CanSplit(content::WebContents* first,
                         content::WebContents* second) const {
  auto a = tabs_.find(first);
  auto b = tabs_.find(second);
  if (a == tabs_.end() || b == tabs_.end() || a == b ||
      a->second.space != b->second.space || EmptyPage(first) ||
      EmptyPage(second))
    return false;
  const auto ordinary = [this](const std::string& id) {
    return !state_.IsFavorite(id) && state_.SpaceForShortcut(id).empty();
  };
  return ordinary(a->second.id) && ordinary(b->second.id);
}

void Workspace::ReconcileSplits() {
  auto* model = browser_->GetTabStripModel();
  if (model->closing_all())
    return;
  for (const auto& id : model->ListSplits()) {
    const auto* data = model->GetSplitData(id);
    if (!data)
      continue;
    const auto members = data->ListTabs();
    if (members.size() != 2u ||
        !CanSplit(members[0]->GetContents(), members[1]->GetContents())) {
      // A previously paired page may now be a shortcut or in another space.
      model->RemoveSplit(id);
      continue;
    }
    PlaceAfter(tabs_.at(members[0]->GetContents()),
               tabs_.at(members[1]->GetContents()));
  }
}

void Workspace::PlaceAfter(const TabInfo& anchor, const TabInfo& next) {
  if (IsPrivate())
    return;  // Private windows follow Chromium's tab strip directly.
  auto* model = browser_->GetTabStripModel();
  std::vector<const TabInfo*> entries;
  for (int i = 0; i < model->count(); ++i) {
    auto it = tabs_.find(model->GetWebContentsAt(i));
    if (it != tabs_.end() && it->second.space == anchor.space)
      entries.push_back(&it->second);
  }
  std::ranges::stable_sort(entries, {}, &TabInfo::at);
  std::vector<std::string> order;
  for (const auto* entry : entries)
    order.push_back(entry->id);
  if (OrderAdjacent(order, anchor.id, next.id))
    RememberOrder(order);
}

void Workspace::RememberOrder(const std::vector<std::string>& ids) {
  std::map<std::string, size_t> positions;
  for (size_t i = 0; i < ids.size(); ++i)
    positions.emplace(ids[i], i);
  for (auto& [contents, info] : tabs_) {
    const auto found = positions.find(info.id);
    if (found != positions.end() && info.at != found->second) {
      info.at = static_cast<double>(found->second);
      Remember(contents, info);
    }
  }
}

void Workspace::Remember(content::WebContents* contents, const TabInfo& info) {
  if (IsPrivate()) {
    return;
  }
  base::DictValue data;
  data.Set("id", info.id);
  data.Set("space", info.space);
  data.Set("seen", info.seen);
  data.Set("at", info.at);
  if (info.spare)
    data.Set("spare", true);
  auto text = base::WriteJson(data);
  if (!text || text->size() > 4096 || *text == GetTabData(contents)) {
    return;
  }
  SetTabData(contents, *text);
  auto* service =
      SessionServiceFactory::GetForProfileIfExisting(browser_->GetProfile());
  const auto tab = sessions::SessionTabHelper::IdForTab(contents);
  if (service && tab.is_valid()) {
    service->AddTabExtraData(browser_->GetSessionID(), tab, kTabDataKey, *text);
  }
}

double Workspace::NewPosition() const {
  double first = 0;
  double last = 0;
  for (const auto& entry : tabs_) {
    first = std::min(first, entry.second.at);
    last = std::max(last, entry.second.at);
  }
  return state_.Layout() == TabLayout::kVertical ? first - 1 : last + 1;
}

void Workspace::Attach(content::WebContents* contents) {
  if (!contents) {
    return;
  }
  auto stored =
      base::JSONReader::ReadDict(GetTabData(contents), base::JSON_PARSE_RFC);
  TabInfo info{NewId("t_"), current_, Now(), NewPosition()};
  if (stored) {
    info.restored = true;
    if (auto at = stored->FindDouble("at"); at && *at > -1e12 && *at < 1e12)
      info.at = *at;
    info.spare = stored->FindBool("spare").value_or(false) &&
                 IsPlaceholder(contents->GetLastCommittedURL(), /*spare=*/true);
    auto id = StringOr(*stored, "id");
    if (!id.empty() && id.size() <= 128 && !id.starts_with("f_") &&
        FindTab(id) == TabStripModel::kNoTab) {
      info.id = std::move(id);
    }
    auto space = state_.SpaceForShortcut(info.id);
    if (!state_.Owns(space)) {
      space = StringOr(*stored, "space");
    }
    if (state_.Owns(space)) {
      info.space = std::move(space);
    }
    if (auto seen = stored->FindDouble("seen");
        seen && *seen > 0 && *seen <= info.seen) {
      info.seen = *seen;
    }
  }
  tabs_[contents] = info;
  Remember(contents, info);
}

void Workspace::OnActiveChanged(content::WebContents* contents) {
  auto it = tabs_.find(contents);
  if (it == tabs_.end()) {
    return;
  }
  auto& info = it->second;
  info.seen = Now();
  if (!state_.IsFavorite(info.id) && state_.Owns(info.space)) {
    current_ = info.space;
  }
  last_active_[current_] = EmptyPage(contents) ? std::string() : info.id;
  Remember(contents, info);
}

void Workspace::OnTabStripModelChanged(
    TabStripModel* model,
    const TabStripModelChange& change,
    const TabStripSelectionChange& selection) {
  splits_dirty_ = true;
  for (auto& [contents, info] : tabs_)
    info.requested_mute.reset();
  if (change.type() == TabStripModelChange::kInserted) {
    // Batches keep Chromium's internal order. In a regular window the
    // entire batch goes above the other tabs in the current space.
    const auto& inserted = change.GetInsert()->contents;
    for (auto it = inserted.rbegin(); it != inserted.rend(); ++it)
      Attach(it->contents);
  } else if (change.type() == TabStripModelChange::kRemoved) {
    for (const auto& item : change.GetRemove()->contents) {
      tabs_.erase(item.contents);
    }
  } else if (change.type() == TabStripModelChange::kReplaced) {
    const auto* item = change.GetReplace();
    auto old = tabs_.extract(item->old_contents);
    if (old.empty()) {
      Attach(item->new_contents);
    } else {
      old.key() = item->new_contents;
      auto result = tabs_.insert(std::move(old));
      Remember(item->new_contents, result.position->second);
    }
  }
  if (selection.active_tab_changed()) {
    OnActiveChanged(selection.new_contents);
    const auto previous = tabs_.find(selection.old_contents);
    if (selection.new_contents && previous != tabs_.end() &&
        previous->second.spare) {
      // The model cannot be modified inside its own observer. A fast switch
      // back can also put the spare in front again before this runs.
      base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
          FROM_HERE, base::BindOnce(&Workspace::RetireSpare, weak_.GetWeakPtr(),
                                    previous->first->GetWeakPtr()));
    }
  }
  ScheduleChange();
}

void Workspace::OnTabPinnedStateChanged(tabs::TabInterface* tab, int index) {
  ScheduleChange();
}

int Workspace::FindTab(std::string_view id) const {
  for (const auto& [contents, info] : tabs_) {
    if (info.id == id) {
      return browser_->GetTabStripModel()->GetIndexOfWebContents(contents);
    }
  }
  return TabStripModel::kNoTab;
}

void Workspace::Open(const GURL& url, bool foreground) {
  chrome::AddTabAt(&browser_.get(), url, -1, foreground);
}

void Workspace::OpenOnce(const GURL& url, bool foreground) {
  auto* page = FindPage(url);
  if (!page) {
    Open(url, foreground);
    return;
  }
  if (!foreground)
    return;
  auto* model = browser_->GetTabStripModel();
  model->ActivateTabAt(model->GetIndexOfWebContents(page));
  // The board that is open in Whiteboards stays, unless another is asked for.
  const GURL& at = page->GetVisibleURL();
  if (url != (url.has_ref() ? at : at.GetWithoutRef())) {
    content::NavigationController::LoadURLParams params(url);
    params.transition_type = ui::PAGE_TRANSITION_AUTO_BOOKMARK;
    page->GetController().LoadURLWithParams(params);
  }
}

content::WebContents* Workspace::FindPage(const GURL& url) const {
  auto* active = browser_->GetTabStripModel()->GetActiveWebContents();
  content::WebContents* found = nullptr;
  double latest = -1;
  for (const auto& [contents, info] : tabs_) {
    if ((info.space != current_ && !state_.IsFavorite(info.id)) ||
        !IsSamePage(contents->GetVisibleURL(), url))
      continue;
    if (contents == active)
      return contents;
    if (info.seen > latest) {
      latest = info.seen;
      found = contents;
    }
  }
  return found;
}

bool Workspace::EmptyPage(content::WebContents* contents) const {
  const auto it = tabs_.find(contents);
  return IsPlaceholder(contents->GetVisibleURL(),
                       it != tabs_.end() && it->second.spare);
}

// static
bool Workspace::Asleep(content::WebContents* contents) {
  // WasDiscarded also stays true for the document reloaded on activation.
  // Only an unloaded tab should still have its dimmed icon.
  auto* unit =
      resource_coordinator::TabLifecycleUnitExternal::FromWebContents(contents);
  return unit ? unit->GetTabState() == ::mojom::LifecycleUnitState::DISCARDED
              : contents->WasDiscarded();
}

void Workspace::ShowEmpty() {
  last_active_[current_].clear();
  // A single hidden tab keeps an empty window alive. It follows the
  // selected space, and stops being a placeholder as soon as it navigates.
  auto* model = browser_->GetTabStripModel();
  for (auto& [contents, info] : tabs_) {
    if (!EmptyPage(contents))
      continue;
    int index = model->GetIndexOfWebContents(contents);
    if (index == TabStripModel::kNoTab)
      continue;
    info.space = current_;
    Remember(contents, info);
    model->ActivateTabAt(index);
    return;
  }
  AddSpare(&browser_.get());
}

// static
void Workspace::AddSpare(BrowserWindowInterface* browser) {
  // An empty GURL opens Chromium's new-tab page, which an extension can
  // override and redirect. Keep an empty space blank even with an override.
  auto* page = chrome::AddAndReturnTabAt(browser, GURL(url::kAboutBlankURL), -1,
                                         /*foreground=*/true);
  if (!page)
    return;
  auto* workspace = From(browser);
  if (!workspace || !workspace->tabs_.contains(page)) {
    // A Little Window can receive its first tab before its workspace attaches.
    SetTabData(page, R"({"spare":true})");
    return;
  }
  auto& info = workspace->tabs_.at(page);
  info.spare = true;
  if (browser->GetTabStripModel()->GetActiveWebContents() == page)
    workspace->last_active_[workspace->current_].clear();
  workspace->Remember(page, info);
  workspace->ScheduleChange();
}

void Workspace::RetireSpare(base::WeakPtr<content::WebContents> page) {
  // A real tab now keeps the window open. Remove only our own unused
  // placeholder so extensions see the same tab list as the sidebar.
  if (!page)
    return;
  const auto it = tabs_.find(page.get());
  if (it == tabs_.end() || !it->second.spare ||
      !page->GetVisibleURL().IsAboutBlank() ||
      page->GetController().GetPendingEntry() || page->NeedToFireBeforeUnload())
    return;
  auto* model = browser_->GetTabStripModel();
  auto* active = model->GetActiveWebContents();
  if (model->closing_all() || !active || active == page.get() ||
      EmptyPage(active))
    return;
  const int index = model->GetIndexOfWebContents(page.get());
  if (index != TabStripModel::kNoTab && !model->IsTabSelected(index) &&
      !model->IsTabPinned(index) && !model->GetSplitForTab(index) &&
      !model->GetTabGroupForTab(index)) {
    model->CloseWebContentsAt(index, CLOSE_NONE);
  }
}

void Workspace::OpenPage(std::string_view page, bool foreground) {
  if (page == "settings") {
    OpenOnce(GURL("chrome://settings/"), foreground);
  } else if (page == "appearance") {
    OpenOnce(GURL("chrome://settings/appearance"), foreground);
  } else if (page == "about") {
    OpenOnce(GURL("chrome://settings/help"), foreground);
  } else if (page == "blocked-downloads") {
    // Chromium's own page asks whether to keep what it blocked.
    OpenOnce(GURL("chrome://downloads/"), foreground);
  } else if (page == "downloads" || page == "archive") {
    // Sections of the Library.
    OpenOnce(GURL("chrome://yozora-shell/tab.html?page=library#" +
                  std::string(page)),
             foreground);
  } else if (page == "library-new") {
    // Scrolls to the first unseen item.
    OpenOnce(GURL("chrome://yozora-shell/tab.html?page=library#new"),
             foreground);
  } else if (page == "library" || page == "whiteboards" || page == "welcome" ||
             page == "changelog") {
    OpenOnce(GURL("chrome://yozora-shell/tab.html?page=" + std::string(page)),
             foreground);
  }
}

void Workspace::OpenWhiteboard(const std::string& id) {
  OpenOnce(GURL("chrome://yozora-shell/tab.html?page=whiteboards#" + id));
}

void Workspace::OpenChangelog() {
  auto* model = browser_->GetTabStripModel();
  std::string front;
  bool foreground = true;
  if (const auto tab = tabs_.find(model->GetActiveWebContents());
      tab != tabs_.end() && !EmptyPage(tab->first)) {
    // A page that was just asked for, such as a link from another app, keeps
    // its place.
    foreground = tab->second.restored;
    front = tab->second.id;
  }
  OpenPage("changelog", foreground);
  if (const auto page = tabs_.find(model->GetActiveWebContents());
      foreground && page != tabs_.end() && page->second.id != front) {
    page->second.opened_over = std::move(front);
  }
}

void Workspace::Select(std::string id, std::optional<GURL> url) {
  const auto* space = state_.Find(id);
  if (!space || (url && (!url->is_valid() || !url->SchemeIsHTTPOrHTTPS()))) {
    return;
  }
  if (!state_.Owns(id)) {
    SwitchProfile(*space, std::move(url));
    return;
  }
  auto* model = browser_->GetTabStripModel();
  const auto active = tabs_.find(model->GetActiveWebContents());
  if (!url && current_ == id && active != tabs_.end() &&
      (active->second.space == id || state_.IsFavorite(active->second.id))) {
    return;
  }
  if (id != current_ && active != tabs_.end() && !EmptyPage(active->first) &&
      (active->second.space == current_ ||
       state_.IsFavorite(active->second.id))) {
    last_active_[current_] = active->second.id;
  }
  current_ = id;
  ScheduleChange();
  if (url) {
    Open(*url);
    return;
  }
  // A pin or favorite is outside the list of ordinary tabs. When it was
  // last in front, switching back should not wake it or reveal an unrelated
  // ordinary page. Use timestamps only for restored tabs with no front.
  const auto remembered = last_active_.find(id);
  int target = TabStripModel::kNoTab;
  double latest = -1;
  for (const auto& [contents, info] : tabs_) {
    if (info.space != id || info.seen <= latest || EmptyPage(contents) ||
        state_.IsFavorite(info.id) ||
        !state_.SpaceForShortcut(info.id).empty() ||
        (remembered != last_active_.end() && remembered->second != info.id))
      continue;
    target = model->GetIndexOfWebContents(contents);
    latest = info.seen;
  }
  if (target == TabStripModel::kNoTab) {
    ShowEmpty();
  } else {
    model->ActivateTabAt(target);
  }
}

void Workspace::OpenShortcut(const Shortcut& shortcut) {
  if (shortcut.is_folder || !shortcut.url.SchemeIsHTTPOrHTTPS()) {
    return;
  }
  const auto space = state_.SpaceForShortcut(shortcut.id);
  if (!state_.IsFavorite(shortcut.id) && !state_.Owns(space)) {
    return;
  }
  const int index = FindTab(shortcut.id);
  auto* model = browser_->GetTabStripModel();
  if (index != TabStripModel::kNoTab) {
    model->ActivateTabAt(index);
    return;
  }
  if (!space.empty()) {
    current_ = space;
  }
  Open(shortcut.url);
  auto* contents = model->GetActiveWebContents();
  if (auto it = tabs_.find(contents); it != tabs_.end()) {
    it->second.id = shortcut.id;
    Remember(contents, it->second);
  }
}

void Workspace::ForgetShortcut(std::string id) {
  if (state_.IsFavorite(id) || state_.Owns(state_.SpaceForShortcut(id))) {
    state_.RemoveShortcut(id);
    Commit();
  }
}

void Workspace::ToggleShortcut(bool favorite, std::string folder) {
  auto* contents = browser_->GetTabStripModel()->GetActiveWebContents();
  const auto it = tabs_.find(contents);
  if (it == tabs_.end()) {
    return;
  }
  const auto id = it->second.id;
  if (folder.empty() && (favorite ? state_.IsFavorite(id)
                                  : state_.Owns(state_.SpaceForShortcut(id)))) {
    ForgetShortcut(id);
  } else if (state_.SaveShortcut(
                 id, contents->GetLastCommittedURL(),
                 base::UTF16ToUTF8(contents->GetTitle()), current_, favorite,
                 folder, std::numeric_limits<size_t>::max(),
                 TabIcon(browser_->GetTabStripModel()->GetActiveTab(),
                         it->second))) {
    Commit();
  }
}

void Workspace::MoveActive(std::string space) {
  auto* model = browser_->GetTabStripModel();
  if (!state_.Owns(space) || !model->GetActiveTab()) {
    return;
  }
  auto* active = model->GetActiveTab();
  // Move the entire group or split as a unit.
  for (int i = 0; i < model->count(); ++i) {
    auto* tab = model->GetTabAtIndex(i);
    if (tab != active &&
        !(active->GetGroup() && active->GetGroup() == tab->GetGroup()) &&
        !(active->GetSplit() && active->GetSplit() == tab->GetSplit())) {
      continue;
    }
    auto it = tabs_.find(tab->GetContents());
    if (it != tabs_.end()) {
      auto& info = it->second;
      info.space = space;
      if (state_.Owns(state_.SpaceForShortcut(info.id))) {
        state_.SaveShortcut(info.id, tab->GetContents()->GetLastCommittedURL(),
                            base::UTF16ToUTF8(tab->GetContents()->GetTitle()),
                            space, false);
      }
      Remember(tab->GetContents(), info);
    }
  }
  current_ = space;
  Commit();
}

void Workspace::CreateSpace(std::string name) {
  auto id = state_.Add(std::move(name));
  if (Commit()) {
    Select(id);
  }
}

// Only reached after a confirmed change has been saved. Operate on the exact
// pages that belonged to this space before the preference listeners ran.
void Workspace::FinishDeparture(
    bool current,
    const std::string& neighbour,
    const std::vector<base::WeakPtr<content::WebContents>>& tabs) {
  auto weak = weak_.GetWeakPtr();
  auto* model = browser_->GetTabStripModel();
  if (current && !neighbour.empty() && state_.Owns(neighbour))
    current_ = neighbour;
  if (current && !model->empty() &&
      tabs.size() >= static_cast<size_t>(model->count()))
    ShowEmpty();
  for (const auto& tab : tabs) {
    if (!weak)
      return;
    if (!tab)
      continue;
    const int index = model->GetIndexOfWebContents(tab.get());
    if (index != TabStripModel::kNoTab)
      model->CloseWebContentsAt(
          index, CLOSE_CREATE_HISTORICAL_TAB | CLOSE_USER_GESTURE);
  }
  if (!weak || !current)
    return;
  if (!neighbour.empty()) {
    Select(neighbour);
  } else if (auto* window = browser_->GetWindow()) {
    window->Close();
  }
}

void Workspace::CreateFolder(std::string space, std::string name) {
  if (!state_.AddFolder(space, std::move(name)).empty()) {
    Commit();
  }
}

void Workspace::ClearTabs() {
  auto* model = browser_->GetTabStripModel();
  std::vector<base::WeakPtr<content::WebContents>> closing;
  bool closing_active = false;
  int remaining = TabStripModel::kNoTab;
  double recent = -1;
  for (int i = 0; i < model->count(); ++i) {
    auto* contents = model->GetWebContentsAt(i);
    const auto it = tabs_.find(contents);
    if (it == tabs_.end() || it->second.space != current_ ||
        EmptyPage(contents) || state_.IsFavorite(it->second.id))
      continue;
    if (model->IsTabPinned(i) ||
        !state_.SpaceForShortcut(it->second.id).empty()) {
      if (it->second.seen > recent && !Asleep(contents)) {
        remaining = i;
        recent = it->second.seen;
      }
    } else {
      closing.push_back(contents->GetWeakPtr());
      closing_active |= i == model->active_index();
    }
  }

  // The current tab stays, unless it is the only one there is to clear.
  if (closing_active && closing.size() > 1) {
    std::erase_if(closing,
                  [active = model->GetActiveWebContents()](const auto& tab) {
                    return tab.get() == active;
                  });
    closing_active = false;
  }

  // Clearing ordinary tabs must leave an open pin or favorite in view.
  // If the current tab goes, prefer the last live pin in this space.
  auto weak = weak_.GetWeakPtr();
  if (closing_active) {
    if (remaining == TabStripModel::kNoTab)
      ShowEmpty();
    else
      model->ActivateTabAt(remaining);
  }
  for (auto& tab : closing) {
    if (!weak)
      return;
    int index =
        tab ? model->GetIndexOfWebContents(tab.get()) : TabStripModel::kNoTab;
    if (index != TabStripModel::kNoTab) {
      model->CloseWebContentsAt(
          index, CLOSE_CREATE_HISTORICAL_TAB | CLOSE_USER_GESTURE);
    }
  }
}

void Workspace::ArchiveIdleTabs() {
  int hours = state_.ArchiveHours();
  if (!hours || IsPrivate()) {
    return;
  }
  auto* model = browser_->GetTabStripModel();
  const double now = Now();
  const double threshold = now - base::Hours(hours).InMillisecondsF();
  for (int i = model->count() - 1; i >= 0; --i) {
    auto* contents = model->GetWebContentsAt(i);
    const auto it = tabs_.find(contents);
    if (it == tabs_.end() || it->second.seen >= threshold ||
        model->IsTabSelected(i) || model->IsTabPinned(i) ||
        model->GetSplitForTab(i) || model->GetTabGroupForTab(i) ||
        state_.IsFavorite(it->second.id) ||
        !state_.SpaceForShortcut(it->second.id).empty()) {
      continue;
    }
    const auto& url = contents->GetLastCommittedURL();
    auto* alerts = tabs::TabAlertController::From(model->GetTabAtIndex(i));
    if (!url.SchemeIsHTTPOrHTTPS() || url.spec().size() > 2000 ||
        contents->IsLoading() || contents->IsBeingCaptured() ||
        contents->IsCurrentlyAudible() ||
        contents->HasPictureInPictureVideo() ||
        contents->HasPictureInPictureDocument() ||
        contents->NeedToFireBeforeUnload() ||
        (alerts && !alerts->GetAllActiveAlerts().empty())) {
      continue;
    }
    state_.Archive(url, base::UTF16ToUTF8(contents->GetTitle()),
                   it->second.space, now, it->second.id);
    if (Commit()) {
      model->CloseWebContentsAt(i, CLOSE_CREATE_HISTORICAL_TAB);
    }
  }
}

void Workspace::ReportError(std::string text) {
  if (on_error_)
    on_error_.Run(std::move(text));
}

bool Workspace::SetLittleWindows(bool on) {
  if (IsPrivate())
    return false;
  state_.data().EnsureDict("settings")->Set("littleWindows", on);
  return Commit();
}

bool Workspace::SetTheme(std::string_view name) {
  if (IsPrivate() || !state_.SetTheme(name) || !Commit())
    return false;
  SyncColorScheme();
  return true;
}

bool Workspace::SetSidebarRight(bool right) {
  return !IsPrivate() && state_.SetSidebarRight(right) && Commit();
}

bool Workspace::SetLayout(TabLayout layout) {
  return !IsPrivate() && state_.SetLayout(layout) && Commit();
}

bool Workspace::SetArchiveHours(int hours) {
  return !IsPrivate() && state_.SetArchiveHours(hours) && Commit();
}

bool Workspace::SetRoute(std::string pattern, std::string space) {
  return !IsPrivate() &&
         state_.SetRoute(std::move(pattern), std::move(space)) && Commit();
}

bool Workspace::RestoreArchived(std::string id) {
  auto* items = state_.data().FindList("archived");
  if (IsPrivate() || !items || id.empty()) {
    return false;
  }
  for (const auto& entry : *items) {
    const auto* item = entry.GetIfDict();
    if (!item || StringOr(*item, "profileId") != state_.profile() ||
        StringOr(*item, "id") != id) {
      continue;
    }
    const auto space = StringOr(*item, "spaceId");
    const GURL url(StringOr(*item, "url"));
    if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS()) {
      return false;
    }
    Select(state_.Owns(space) ? space : current_, url);
    ForgetArchived(std::move(id));
    return true;
  }
  return false;
}

void Workspace::ForgetArchived(std::string id) {
  if (!IsPrivate() && !id.empty()) {
    state_.data()
        .EnsureList("archived")
        ->EraseIf([&](const base::Value& value) {
          return value.is_dict() &&
                 StringOr(value.GetDict(), "profileId") == state_.profile() &&
                 StringOr(value.GetDict(), "id") == id;
        });
    Commit();
  }
}

void Workspace::ClearArchive() {
  if (!IsPrivate()) {
    state_.data()
        .EnsureList("archived")
        ->EraseIf([&](const base::Value& value) {
          return value.is_dict() &&
                 StringOr(value.GetDict(), "profileId") == state_.profile();
        });
    Commit();
  }
}

size_t Workspace::ImportBookmarks(const std::vector<Shortcut>& entries) {
  if (IsPrivate()) {
    return 0;
  }
  size_t count = 0;
  auto visit = [&](auto& self, const std::vector<Shortcut>& items,
                   const std::string& folder) -> void {
    for (const auto& item : items) {
      if (count >= 60)
        return;
      if (item.is_folder) {
        auto group =
            folder.empty() ? state_.AddFolder(current_, item.title) : folder;
        self(self, item.children, group);
      } else if (state_.SaveShortcut(NewId("t_"), item.url, item.title,
                                     current_, false, folder)) {
        ++count;
      }
    }
  };
  visit(visit, entries, {});
  return count && Commit() ? count : 0;
}

}  // namespace yozora
