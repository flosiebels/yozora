// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/window_controller.h"

#include <algorithm>
#include <cmath>
#include <utility>
#include "base/build_time.h"
#include "base/functional/bind.h"
#include "base/json/json_writer.h"
#include "base/strings/escape.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/time/time.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/bookmarks/bookmark_model_factory.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/extensions/yozora_ublock_origin.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell_host.h"
#include "chrome/browser/ui/webui/yozora/yozora_updater.h"
#include "chrome/browser/ui/webui/yozora/yozora_version.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "components/tabs/public/split_tab_data.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/document_user_data.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"

namespace yozora {
namespace {
// Reader mode changes one document in place. Two tabs with the same URL
// are independent, and a reload gets fresh state even at the same address.
class ReaderState final : public content::DocumentUserData<ReaderState> {
 public:
  ~ReaderState() override = default;
  base::WeakPtr<ReaderState> GetWeakPtr() { return weak_factory_.GetWeakPtr(); }

  bool checked = false;
  bool readable = false;
  bool reading = false;

 private:
  friend content::DocumentUserData<ReaderState>;
  explicit ReaderState(content::RenderFrameHost* host)
      : DocumentUserData(host) {}
  DOCUMENT_USER_DATA_KEY_DECL();
  base::WeakPtrFactory<ReaderState> weak_factory_{this};
};
DOCUMENT_USER_DATA_KEY_IMPL(ReaderState);

ReaderState* ReaderFor(content::WebContents* tab) {
  if (!tab || !tab->GetLastCommittedURL().SchemeIsHTTPOrHTTPS() ||
      !tab->GetPrimaryMainFrame()->IsRenderFrameLive())
    return nullptr;
  return ReaderState::GetOrCreateForCurrentDocument(tab->GetPrimaryMainFrame());
}

void Page(FrameTab& tab, const GURL& url, std::string title) {
  tab.url = url.spec();
  tab.host = SidebarAddress(url);
  tab.title = url.SchemeIs("chrome") && url.host() == "yozora-shell"
                  ? tab.host
                  : std::move(title);
  if (tab.title.empty())
    tab.title = tab.host.empty() ? Say("New Tab") : tab.host;
}
void Populate(FrameState& frame, const std::vector<Shortcut>& nodes) {
  for (const auto& item : nodes) {
    if (item.is_folder) {
      Populate(frame, item.children);
      continue;
    }
    if (auto it = frame.tabs.find(item.id); it != frame.tabs.end()) {
      it->second.away =
          it->second.awake &&
          GURL(it->second.url).GetWithoutRef() != item.url.GetWithoutRef();
      continue;
    }
    auto& tab = frame.tabs[item.id];
    tab.id = item.id;
    Page(tab, item.url, item.title);
    tab.icon = item.icon;
    tab.awake = false;
  }
}
}  // namespace

void WindowController::CollectReader(content::WebContents* contents,
                                     FrameState& frame) {
  if (contents->IsLoading())
    return;
  auto* page = ReaderFor(contents);
  if (!page)
    return;
  frame.readable = page->readable;
  frame.reading = page->reading;
  if (page->checked)
    return;
  page->checked = true;
  RunPageScript(
      selected_, mojom::PageScript::kReadable,
      base::BindOnce(
          [](base::WeakPtr<WindowController> self,
             base::WeakPtr<ReaderState> state, const std::string& answer) {
            if (state && answer == "true") {
              state->readable = true;
              if (self)
                self->Schedule();
            }
          },
          weak_factory_.GetWeakPtr(), page->GetWeakPtr()));
}

void WindowController::ToggleReader() {
  auto* page = ReaderFor(TabContents(selected_));
  if (!page) {
    Toast(Say("This page has no article to show by itself"));
    return;
  }
  RunPageScript(
      selected_, mojom::PageScript::kReader,
      base::BindOnce(
          [](base::WeakPtr<WindowController> self,
             base::WeakPtr<ReaderState> state, std::string id,
             const std::string& answer) {
            if (!state)
              return;
            state->reading = answer == "entered";
            if (!self || self->selected_ != id)
              return;
            if (!state->reading && answer != "left")
              self->Toast(Say("This page has no article to show by itself"));
            self->Schedule();
          },
          weak_factory_.GetWeakPtr(), page->GetWeakPtr(), selected_));
}

bool WindowController::Connected() const {
  const auto it = clients_.find(Surface::kFrame);
  return it != clients_.end() && it->second.is_connected();
}

void WindowController::Watch(mojo::PendingRemote<mojom::SurfaceClient> client) {
  const auto kind = receivers_.current_context();
  auto& pipe = clients_[kind];
  pipe.reset();
  pipe.Bind(std::move(client));
  painted_.erase(kind);
  ObserveFullscreen();
  pipe.set_disconnect_handler(base::BindOnce(
      [](base::WeakPtr<WindowController> self, Surface kind) {
        if (!self)
          return;
        self->clients_.erase(kind);
        self->painted_.erase(kind);
        if (kind == Surface::kOverlay) {
          self->takes_notices_ = false;
          if (auto* host = ShellHost::FromWebContents(self->shell_contents_)) {
            host->SetOverlay(std::nullopt);
            if (self->keyboard_.Reset())
              host->FocusPage();
            host->LayoutChanged();
          }
        }
      },
      weak_factory_.GetWeakPtr(), kind));
  Schedule();
}

void WindowController::Resize(const gfx::Size& size) {
  if (size_ == size)
    return;
  size_ = size;
  // The panel is anchored to a button, which resizing may have moved.
  ClosePanel();
  Schedule();
}
bool WindowController::HasBars() const {
  return !workspace_.IsPrivate() && !IsLittleWindow(browser_) &&
         workspace_.state().Layout() != TabLayout::kVertical;
}
void WindowController::ClosePanel() {
  if (panel_.empty() && !extensions_open_)
    return;
  panel_.clear();
  // In the sidebar, the extension grid is not a panel and stays open.
  if (HasBars())
    extensions_open_ = false;
  Schedule();
}
void WindowController::Schedule() {
  if (pending_ || !Connected())
    return;
  pending_ = true;
  base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&WindowController::Paint, weak_factory_.GetWeakPtr()));
}

FrameState WindowController::Snapshot() {
  FrameState frame;
  const auto window = WindowState();
  auto& metrics = frame.metrics;
  metrics.kind = window->little           ? WindowKind::kLittle
                 : window->private_window ? WindowKind::kPrivate
                                          : WindowKind::kNormal;
  metrics.width = size_.width();
  metrics.height = size_.height();
  metrics.page_fullscreen = window->page_fullscreen;
  metrics.fullscreen = window->fullscreen;
  const auto& state = workspace_.state();
  const auto& saved = state.data();
  metrics.sidebar = std::clamp(
      saved.FindIntByDottedPath("settings.sidebarWidth").value_or(230), 169,
      500);
  metrics.sidebar_right = state.SidebarRight();
  metrics.tabs = state.Layout();
  metrics.compact =
      saved.FindBoolByDottedPath("settings.sidebarHidden").value_or(false) &&
      metrics.kind == WindowKind::kNormal && !metrics.HasBars();
  metrics.floating = floating_;
  if (choosing_icon_ && (choosing_icon_->opened_in != workspace_.current() ||
                         !state.Find(choosing_icon_->space)))
    choosing_icon_.reset();
  if (choosing_icon_)
    frame.icon_space = choosing_icon_->space;
  metrics.modal = quitting_ || choosing_icon_ || !command_.empty();
  frame.focused = window->active;
  frame.current = workspace_.current();
  frame.theme = workspace_.Theme();
  frame.accent = window->accent_color;
  if (window->little) {
    // A little window shows no spaces, only which one its page came from.
    frame.current.clear();
    if (state.Owns(window->origin_space)) {
      const auto* origin = state.Find(window->origin_space);
      frame.current = origin->id;
      frame.little_destination = origin->icon + " " + origin->name;
    }
  } else {
    frame.favorites = state.Favorites();
    for (const auto& space : state.spaces()) {
      frame.spaces.push_back({space.id,
                              space.name,
                              space.icon,
                              state.Owns(space.id) ? state.Pinned(space.id)
                                                   : std::vector<Shortcut>{},
                              {}});
    }
  }

  auto* model = browser_->GetTabStripModel();
  auto* active = model->GetActiveWebContents();
  if (peek_.size() && (!TabContents(peek_) || TabContents(peek_) == active))
    peek_.clear();
  metrics.peek = !peek_.empty();
  const auto* homes = saved.FindDict("tabs");
  const auto now = base::TimeTicks::Now();
  std::pair<bool, double> media_rank{false, -1.0};
  for (int i = 0; i < model->count(); ++i) {
    auto* contents = model->GetWebContentsAt(i);
    const auto it = workspace_.tabs_.find(contents);
    if (it == workspace_.tabs_.end())
      continue;
    auto& info = it->second;
    const auto& url = contents->GetVisibleURL();
    if (info.id == peek_ || workspace_.EmptyPage(contents))
      continue;
    auto& tab = frame.tabs[info.id];
    tab.id = info.id;
    tab.at = info.at;
    Page(tab, url, base::UTF16ToUTF8(contents->GetTitle()));
    tab.icon = workspace_.TabIcon(model->GetTabAtIndex(i), info);
    tab.loading = contents->IsLoading();
    tab.awake = contents == active || !Workspace::Asleep(contents);
    workspace_.UpdateSound(model->GetTabAtIndex(i), info, now);
    tab.muted = info.requested_mute.value_or(info.muted);
    tab.audible = info.audible;
    tab.playing = info.playback.playing();
    const auto rank = std::pair(tab.playing, info.seen);
    if (contents != active && info.playback.visible() && rank > media_rank &&
        !(active && model->GetSplitForTab(i) &&
          model->GetActiveTab()->GetSplit() == model->GetSplitForTab(i))) {
      media_rank = rank;
      frame.media = info.id;
    }
    if (active == contents)
      frame.selected = info.id;
    if (auto split = model->GetSplitForTab(i)) {
      tab.split = split->ToString();
      if (const auto* data = model->GetSplitData(*split);
          data && active == contents) {
        metrics.split = data->visual_data()->split_ratio();
        auto members = data->ListTabs();
        metrics.second_active =
            members.size() > 1 && members.back()->GetContents() == active;
      }
    }
    if (auto* home = homes ? homes->FindDict(info.id) : nullptr) {
      if (auto* title = home->FindStringByDottedPath("home.title");
          title && !title->empty())
        tab.title = *title;
    }
    if (!state.IsFavorite(info.id) && state.SpaceForShortcut(info.id).empty()) {
      auto space = std::ranges::find(frame.spaces, info.space, &FrameSpace::id);
      if (space != frame.spaces.end())
        space->tabs.push_back(info.id);
      else if (!frame.spaces.empty())
        frame.spaces.front().tabs.push_back(info.id);
    }
  }
  if (!workspace_.IsPrivate()) {
    for (auto& space : frame.spaces)
      std::ranges::stable_sort(
          space.tabs, {}, [&](const auto& id) { return frame.tabs.at(id).at; });
  }
  Populate(frame, frame.favorites);
  for (const auto& space : frame.spaces)
    Populate(frame, space.pinned);
  const auto here =
      std::ranges::find(frame.spaces, frame.current, &FrameSpace::id);
  const bool in_space = here != frame.spaces.end();
  // kDynamic hides its tab row while the only open tab is selected. If another
  // tab is selected, the row is the only way to switch back to the open tab.
  metrics.tab_row =
      in_space && !here->tabs.empty() &&
      (here->tabs.size() > 1 || here->tabs.front() != frame.selected);
  // Close a folder's panel if the folder was deleted or the space has changed.
  if (!metrics.HasBars() ||
      (panel_ != kSpacesPanel &&
       (!in_space || std::ranges::none_of(here->pinned, [&](const auto& item) {
         return item.is_folder && item.id == panel_;
       })))) {
    panel_.clear();
  }
  if (frame.selected != selected_) {
    if (find_.open() && !selected_.empty())
      StopFinding(selected_, true);
    find_.Close();
    matches_ = match_ = 0;
    hovered_.clear();
    selected_ = frame.selected;
    capture_tab_.clear();
  }
  metrics.page_visible = !frame.selected.empty();
  if (active && metrics.page_visible) {
    frame.back = active->GetController().CanGoBack();
    frame.forward = active->GetController().CanGoForward();
    const auto* bookmarks =
        BookmarkModelFactory::GetForBrowserContext(browser_->GetProfile());
    frame.bookmarked = bookmarks && bookmarks->loaded() &&
                       bookmarks->IsBookmarked(active->GetVisibleURL());
    CollectIndicators(active, frame);
    if (clients_.contains(Surface::kOverlay))
      CollectNotices(active, frame);
    CollectReader(active, frame);
  }
  if (metrics.kind == WindowKind::kNormal) {
    const auto* pinned =
        saved.FindListByDottedPath("settings.pinnedExtensions");
    if (auto* host = ShellHost::FromWebContents(shell_contents_)) {
      for (const auto& e : host->GetExtensionButtons()) {
        bool pin = pinned && std::ranges::any_of(*pinned, [&](const auto& id) {
                     return id.is_string() && id.GetString() == e->id;
                   });
        frame.extensions.push_back(
            {e->id, e->title, e->icon, e->enabled, e->open, pin});
      }
      frame.PrepareExtensions(kUBlockOriginId);
    }
  }
  if (metrics.kind != WindowKind::kLittle) {
    CollectDownloads(frame);
  }
  frame.ask_to_quit = g_browser_process->local_state()->GetBoolean(
      ::prefs::kConfirmToQuitEnabled);
  frame.extensions_open = extensions_open_;
  frame.panel = panel_;
  frame.panel_anchor = panel_anchor_;
  frame.panel_closed_by_window = panel_closed_by_window_;
  frame.instant = instant_;
  frame.editing = editing_;
  frame.hovered = hovered_;
  frame.command = command_;
  frame.edit_id = edit_id_;
  frame.initial_text = initial_text_;
  frame.find_text = find_.text();
  frame.find_focus = find_.focus_request();
  frame.find_replacement = find_.replacement();
  frame.toast = toast_;
  frame.toast_id = toast_id_;
  frame.quitting = quitting_;
  if (active && !capture_tab_.empty() &&
      capture_url_ != active->GetLastCommittedURL())
    capture_tab_.clear();
  frame.capture = !capture_tab_.empty();
  metrics.modal |= frame.capture || !panel_.empty() ||
                   (metrics.HasBars() && extensions_open_);
  frame.matches = matches_;
  frame.match = match_;
  frame.suggestions = suggestions_;
  frame.query = query_;
  frame.completion = completion_;
  metrics.find = find_.open();
  metrics.toast = !toast_.empty();
  metrics.notices = static_cast<int>(frame.notices.size());
  frame.update = AvailableUpdate();
#if defined(OFFICIAL_BUILD)
  frame.built_at = base::GetBuildTime().InMillisecondsFSinceUnixEpoch();
#endif
  return frame;
}

void WindowController::Paint() {
  pending_ = false;
  if (!Connected() || size_.IsEmpty())
    return;
  auto* host = ShellHost::FromWebContents(shell_contents_);
  if (!host)
    return;
  if (IsLittleWindow(browser_) && ForwardLittleTabs())
    return;
  if (revealed_for_update_ &&
      AvailableUpdate().stage == BrowserUpdate::Stage::kNone) {
    revealed_for_update_ = false;
    floating_ = false;
    instant_ = false;
  }
  // The Library is visible and shows the item itself.
  if (!news_.empty() && LibraryShows(news_.front().kind))
    LeaveNews();
  auto frame = Snapshot();
  auto* active = browser_->GetTabStripModel()->GetActiveWebContents();
  if (first_frame_ && active) {
    first_frame_ = false;
    if (frame.metrics.kind == WindowKind::kLittle &&
        WindowState()->little_is_empty && command_.empty()) {
      Command(IDC_NEW_TAB);
      return;
    }
    if (frame.metrics.kind == WindowKind::kNormal) {
      auto& data = workspace_.state_.data();
      const bool updated = workspace_.state_.NoteVersion(PackagedVersion());
      if (!data.FindBoolByDottedPath("settings.welcomed").value_or(false) &&
          workspace_.EmptyPage(active) &&
          std::ranges::none_of(
              frame.tabs, [](const auto& tab) { return tab.second.awake; })) {
        data.EnsureDict("settings")->Set("welcomed", true);
        if (workspace_.Commit()) {
          workspace_.OpenPage("welcome");
          return;
        }
      } else if (updated && workspace_.Commit()) {
        // The browser opens its windows one after another. The first to get
        // here is not always the one in front.
        auto* front = LastUsed();
        (front ? front : this)->workspace_.OpenChangelog();
        return;
      }
    }
  }
  if (frame.metrics.compact &&
      (!frame.metrics.page_visible || !editing_.empty()))
    floating_ = true;
  if (!frame.metrics.compact)
    floating_ = false;
  const WindowLayout layout(frame.metrics);
  for (auto& [kind, client] : clients_) {
    auto serialized = base::WriteJson(PaintWindow(kind, frame, layout));
    if (!serialized || *serialized == painted_[kind])
      continue;
    painted_[kind] = *serialized;
    client->Paint(*serialized);
  }
  const auto& m = frame.metrics;
  host->SetContentBounds(layout.content, layout.radius, m.page_visible);
  host->SetHiddenSidebar(layout.hidden);
  if (clients_.contains(Surface::kOverlay)) {
    host->SetOverlay(layout.overlay);
    const auto turn = keyboard_.Next(frame, layout, host->OverlayHasFocus());
    if (turn == OverlayKeyboard::Turn::kOverlay)
      host->FocusOverlay();
    else if (turn == OverlayKeyboard::Turn::kPage)
      host->FocusPage();
  }
  // A rename can begin in a native menu or the command bar. Closing the
  // overlay gives the page focus, so focus the docked editor once after
  // that handoff. Later paints must leave the user's focus alone.
  if (focused_edit_ != editing_) {
    focused_edit_ = editing_;
    if (!editing_.empty() && !m.compact && !m.modal)
      shell_contents_->Focus();
  }
  if (m.peek || host->IsPeeking())
    host->SetPeek(m.peek ? TabContents(peek_) : nullptr, layout.peek,
                  layout.radius);
  // In full screen they are the menu bar's, on the left as in any window.
  const auto& bar = layout.floating.IsEmpty() ? layout.dock : layout.floating;
  const std::tuple controls(
      !m.page_fullscreen && (!m.compact || !layout.floating.IsEmpty()),
      layout.top_bar ? WindowLayout::kWindowControlsInBar
      : m.compact    ? WindowLayout::kSidebarInset
                     : 0,
      layout.right && !m.fullscreen && !bar.IsEmpty()
          ? layout.window.right() - bar.x()
          : 0);
  if (last_controls_ != controls) {
    const bool were_hidden = last_controls_ && !std::get<0>(*last_controls_);
    last_controls_ = controls;
    std::apply(
        [host](bool visible, int inset, int trailing) {
          host->SetWindowControls(visible, inset, trailing);
        },
        controls);
    // A sidebar that slides in brings them along. They wait out of sight
    // until its page says that it is on its way (see "slide" in Activate).
    if (were_hidden && !layout.floating.IsEmpty() && !frame.instant &&
        clients_.contains(Surface::kOverlay)) {
      const int away = layout.right
                           ? layout.window.right() - layout.floating.x()
                           : -layout.floating.right();
      host->SlideWindowControls(away, away, base::TimeDelta(),
                                base::TimeDelta(), false);
    }
  }
  host->SetPressDragAreas(layout.field.IsEmpty()
                              ? std::vector<gfx::Rect>{}
                              : std::vector<gfx::Rect>{layout.field});
}

void WindowController::OnExtensionChanged(const std::string& id,
                                          mojom::ExtensionPanelGone gone) {
  extension_ = id;
  panel_closed_by_window_ =
      id.empty() && gone == mojom::ExtensionPanelGone::kWindowUsed;
  if (id.empty() && gone == mojom::ExtensionPanelGone::kOther)
    extensions_open_ = false;
  Schedule();
}
}  // namespace yozora
