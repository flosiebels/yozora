// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/window_controller.h"

#include <algorithm>
#include <cmath>
#include <utility>
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/json/json_reader.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/resource_coordinator/tab_lifecycle_unit_external.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/browser/ui/browser_tabstrip.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/tabs/tab_enums.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/webui/yozora/yozora_find_text.h"
#include "chrome/browser/ui/webui/yozora/yozora_library.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell_host.h"
#include "chrome/browser/ui/webui/yozora/yozora_updater.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/base_window.h"
#include "ui/base/mojom/window_open_disposition.mojom.h"
#include "ui/base/page_transition_types.h"

namespace yozora {
void WindowController::Toast(std::string text) {
  toast_ = std::move(text);
  ++toast_id_;
  toast_timer_.Start(FROM_HERE, base::Milliseconds(2200),
                     base::BindOnce(
                         [](base::WeakPtr<WindowController> self) {
                           if (self) {
                             self->toast_.clear();
                             self->Schedule();
                           }
                         },
                         weak_factory_.GetWeakPtr()));
  Schedule();
}

void WindowController::Dismiss() {
  if (quitting_)
    quitting_ = false;
  else if (!capture_tab_.empty()) {
    capture_tab_.clear();
    capture_url_ = GURL();
  } else if (!command_.empty()) {
    command_.clear();
    initial_text_.clear();
    query_.clear();
    completion_.clear();
    suggestions_.clear();
    destinations_.clear();
    actions_.clear();
    ++query_id_;
    suggestion_timer_.Stop();
  } else if (choosing_icon_)
    choosing_icon_.reset();
  else if (!editing_.empty())
    editing_.clear();
  else if (!panel_.empty())
    panel_.clear();
  else if (extensions_open_)
    extensions_open_ = false;
  else if (find_.open()) {
    find_.Close();
    StopFinding(selected_, true);
  } else if (!peek_.empty()) {
    EndPeek(false, false);
    return;
  } else
    floating_ = false;
  Schedule();
}

void WindowController::Close(const std::string& id) {
  auto* model = browser_->GetTabStripModel();
  int index = workspace_.FindTab(id);
  if (index < 0)
    return;
  if (WindowState()->little && id == selected_) {
    browser_->GetWindow()->Close();
    return;
  }
  // Keep the frame alive on the last tab of a space, including pinned tabs
  // whose home must remain in the sidebar after their live contents close.
  if (!workspace_.IsPrivate() && model->active_index() == index) {
    const auto& state = workspace_.state();
    int next = -1;
    double recent = -1;
    const auto leaving = workspace_.tabs_.find(model->GetActiveWebContents());
    const bool ordinary = leaving != workspace_.tabs_.end() &&
                          !state.IsFavorite(id) &&
                          state.SpaceForShortcut(id).empty();
    // Prefer the tab directly below, then directly above, then the most
    // recently used live tab in this space.
    int below = -1, above = -1;
    double lower = 0, upper = 0;
    for (const auto& [contents, info] : workspace_.tabs_) {
      if (info.id == id || info.id == peek_ ||
          info.space != workspace_.current() || state.IsFavorite(info.id) ||
          workspace_.EmptyPage(contents))
        continue;
      const int at = model->GetIndexOfWebContents(contents);
      if (info.seen > recent && !Workspace::Asleep(contents)) {
        recent = info.seen;
        next = at;
      }
      if (!ordinary || !state.SpaceForShortcut(info.id).empty())
        continue;
      if (info.at > leaving->second.at && (below < 0 || info.at < lower)) {
        lower = info.at;
        below = at;
      } else if (info.at < leaving->second.at &&
                 (above < 0 || info.at > upper)) {
        upper = info.at;
        above = at;
      }
    }
    next = below >= 0 ? below : above >= 0 ? above : next;
    // A page that opened by itself goes back to the one it opened over.
    const auto over =
        std::ranges::find_if(workspace_.tabs_, [&](const auto& tab) {
          return leaving != workspace_.tabs_.end() &&
                 tab.second.id == leaving->second.opened_over &&
                 (tab.second.space == workspace_.current() ||
                  state.IsFavorite(tab.second.id));
        });
    if (over != workspace_.tabs_.end()) {
      next = model->GetIndexOfWebContents(over->first);
    }
    if (next < 0)
      workspace_.ShowEmpty();
    else
      model->ActivateTabAt(next);
    index = workspace_.FindTab(id);
    if (index < 0)
      return;
  }
  const auto& state = workspace_.state();
  if (state.IsFavorite(id) || state.Owns(state.SpaceForShortcut(id))) {
    auto* contents = model->GetWebContentsAt(index);
    const auto* homes = state.data().FindDict("tabs");
    const auto* saved = homes ? homes->FindDict(id) : nullptr;
    const auto* home =
        saved ? saved->FindStringByDottedPath("home.url") : nullptr;
    // As in the previous sidebar, start the return to the saved address
    // before unloading. The tab keeps its last committed title, favicon and
    // history in this window. Never rewrite the pinned URL or custom name.
    const GURL url(home ? *home : std::string());
    if (contents != model->GetActiveWebContents() && url.is_valid() &&
        url.SchemeIsHTTPOrHTTPS()) {
      if (Workspace::Asleep(contents))
        return;
      if (contents->GetVisibleURL() != url) {
        auto weak = weak_factory_.GetWeakPtr();
        auto tab = contents->GetWeakPtr();
        content::NavigationController::LoadURLParams params(url);
        params.transition_type = ui::PAGE_TRANSITION_AUTO_BOOKMARK;
        contents->GetController().LoadURLWithParams(params);
        if (!weak || !tab || contents == model->GetActiveWebContents())
          return;
        index = model->GetIndexOfWebContents(contents);
        if (index == TabStripModel::kNoTab)
          return;
      }
      auto* unit =
          resource_coordinator::TabLifecycleUnitExternal::FromWebContents(
              contents);
      if (unit &&
          unit->DiscardTab(::mojom::LifecycleUnitDiscardReason::EXTERNAL))
        return;
    }
    // Without a lifecycle unit fall back to the saved shortcut. Do not
    // offer to reopen it as an ordinary tab.
    model->CloseWebContentsAt(index, CLOSE_USER_GESTURE);
    return;
  }
  model->CloseWebContentsAt(index,
                            CLOSE_CREATE_HISTORICAL_TAB | CLOSE_USER_GESTURE);
}
void WindowController::Select(const std::string& id) {
  const int index = workspace_.FindTab(id);
  if (index >= 0) {
    browser_->GetTabStripModel()->ActivateTabAt(index);
    return;
  }
  const auto& state = workspace_.state();
  auto visit = [&](auto& self, const std::vector<Shortcut>& items) -> bool {
    for (const auto& item : items) {
      if (item.is_folder) {
        if (self(self, item.children))
          return true;
      } else if (item.id == id) {
        workspace_.OpenShortcut(item);
        return true;
      }
    }
    return false;
  };
  if (!visit(visit, state.Favorites()))
    visit(visit, state.Pinned(workspace_.current()));
}

void WindowController::Find(bool forward, bool refocus) {
  if (selected_.empty())
    return;
  // These would cover the find bar that is to be typed in.
  if (refocus || !find_.open()) {
    command_.clear();
    choosing_icon_.reset();
    quitting_ = false;
  }
  if (!find_.open())
    matches_ = match_ = 0;
  // Use Selection for Find works in every window. FindInTab only writes
  // back to macOS from a regular profile.
  if (find_.Request(SharedFindText(), refocus))
    SearchPage(forward);
  Schedule();
}

void WindowController::SearchPage(bool forward) {
  if (!find_.text().empty())
    FindInTab(selected_, find_.text(), forward);
  else {
    matches_ = match_ = 0;
    StopFinding(selected_, false);
  }
}

void WindowController::Peek(const GURL& url) {
  if (!peek_.empty())
    EndPeek(false, false);
  if (!url.SchemeIsHTTPOrHTTPS() || selected_.empty())
    return;
  NavigateParams navigation(browser_, url, ui::PAGE_TRANSITION_LINK);
  navigation.disposition = ui::mojom::WindowOpenDisposition::kNewBackgroundTab;
  ::Navigate(&navigation);
  auto it = workspace_.tabs_.find(navigation.navigated_or_inserted_contents);
  if (it == workspace_.tabs_.end())
    return;
  peek_ = it->second.id;
  Schedule();
}

void WindowController::EndPeek(bool expand, bool split) {
  std::string id = std::exchange(peek_, {});
  if (id.empty())
    return;
  if (auto* host = ShellHost::FromWebContents(shell_contents_))
    host->SetPeek(nullptr, gfx::Rect(), 0);
  Schedule();
  if (expand || split) {
    // A promoted Peek belongs immediately below the source tab. When the
    // source is a pin or favorite, leave it first in the ordinary list.
    auto* source = TabContents(selected_);
    auto* promoted = TabContents(id);
    if (workspace_.CanSplit(source, promoted))
      workspace_.PlaceAfter(workspace_.tabs_.at(source),
                            workspace_.tabs_.at(promoted));
  }
  if (split)
    SplitTabs(selected_, id, base::DoNothing());
  if (expand || split)
    Select(id);
  else
    Close(id);
}

bool WindowController::Command(int code) {
  auto* model = browser_->GetTabStripModel();
  auto* active = model->GetActiveWebContents();
  const auto window = WindowState();
  auto& state = workspace_.state_;
  const auto& spaces = state.spaces();
  const bool sidebar = !window->little && !window->private_window;
  if (code >= IDC_YOZORA_SELECT_SPACE_1 && code <= IDC_YOZORA_SELECT_SPACE_9) {
    size_t i = static_cast<size_t>(code - IDC_YOZORA_SELECT_SPACE_1);
    if (sidebar && i < spaces.size()) {
      ClosePanel();
      workspace_.Select(spaces[i].id);
    }
    return true;
  }
  if ((code >= IDC_SELECT_TAB_0 && code <= IDC_SELECT_TAB_7) ||
      code == IDC_SELECT_LAST_TAB || code == IDC_SELECT_NEXT_TAB ||
      code == IDC_SELECT_PREVIOUS_TAB || code == IDC_CYCLE_TO_NEXT_TAB ||
      code == IDC_CYCLE_TO_PREV_TAB) {
    const auto frame = Snapshot();
    const auto space =
        std::ranges::find(frame.spaces, frame.current, &FrameSpace::id);
    if (space == frame.spaces.end() || space->tabs.empty())
      return true;
    const auto& list = space->tabs;
    const auto at =
        static_cast<size_t>(std::ranges::find(list, selected_) - list.begin());
    size_t index = 0;
    if (code == IDC_SELECT_LAST_TAB)
      index = list.size() - 1;
    else if (code == IDC_SELECT_NEXT_TAB || code == IDC_CYCLE_TO_NEXT_TAB)
      index = at >= list.size() ? 0 : (at + 1) % list.size();
    else if (code == IDC_SELECT_PREVIOUS_TAB || code == IDC_CYCLE_TO_PREV_TAB)
      index = (at + list.size() - 1) % list.size();
    else
      index = code - IDC_SELECT_TAB_0;
    if (index < list.size()) {
      ClosePanel();
      Select(list[index]);
    }
    return true;
  }
  switch (code) {
    case IDC_NEW_TAB:
    case IDC_FOCUS_LOCATION:
    case IDC_FOCUS_SEARCH:
    case IDC_YOZORA_NEW_SPLIT: {
      if (!peek_.empty())
        EndPeek(false, false);
      choosing_icon_.reset();
      quitting_ = false;
      if ((code == IDC_NEW_TAB && command_ == "new-tab") ||
          (code == IDC_YOZORA_NEW_SPLIT && command_ == "split") ||
          ((code == IDC_FOCUS_LOCATION || code == IDC_FOCUS_SEARCH) &&
           command_ == "edit-url")) {
        Dismiss();
        return true;
      }
      command_ = selected_.empty() || code == IDC_NEW_TAB ? "new-tab"
                 : code == IDC_YOZORA_NEW_SPLIT           ? "split"
                                                          : "edit-url";
      initial_text_ = command_ == "edit-url" && active && !selected_.empty()
                          ? EditUrl(active->GetVisibleURL())
                          : "";
      ++edit_id_;
      Query(initial_text_, false);
      break;
    }
    case IDC_OPEN_FILE:
      if (!peek_.empty())
        EndPeek(true, false);
      else if (window->little && !selected_.empty())
        KeepLittleTab(selected_, base::DoNothing());
      else
        return false;
      return true;
    case IDC_CLOSE_TAB:
      if (!command_.empty() || choosing_icon_ || !panel_.empty())
        Dismiss();
      else if (!peek_.empty())
        EndPeek(false, false);
      else if (!selected_.empty())
        Close(selected_);
      else
        return false;
      return true;
    case IDC_YOZORA_WHITEBOARDS:
      workspace_.OpenPage("whiteboards");
      break;
    case IDC_SHOW_DOWNLOADS:
      if (!sidebar)
        return false;
      workspace_.OpenPage("downloads");
      break;
    case IDC_YOZORA_ADD_PAGE:
    case IDC_YOZORA_CAPTURE:
      BeginBoardAction(selected_, code == IDC_YOZORA_CAPTURE);
      break;
    case IDC_OPTIONS:
      workspace_.OpenPage("settings");
      break;
    case IDC_COPY_URL:
      if (active && !selected_.empty()) {
        CopyText(active->GetVisibleURL().spec());
        Toast(Say("Copied URL"));
      }
      break;
    case IDC_YOZORA_TOGGLE_SIDEBAR:
    case IDC_YOZORA_PEEK_SIDEBAR: {
      if (!sidebar || HasBars())
        break;
      bool hidden = state.data()
                        .FindBoolByDottedPath("settings.sidebarHidden")
                        .value_or(false);
      if (code == IDC_YOZORA_PEEK_SIDEBAR) {
        if (hidden) {
          floating_ = !floating_;
          instant_ = false;
        }
      } else {
        state.data().EnsureDict("settings")->Set("sidebarHidden", !hidden);
        floating_ = false;
        instant_ = !hidden;
        workspace_.Commit();
      }
      break;
    }
    case IDC_YOZORA_NEW_FOLDER:
      if (sidebar) {
        editing_ = state.AddFolder(workspace_.current(), Say("New Folder"));
        workspace_.Commit();
      }
      break;
    case IDC_YOZORA_NEW_SPACE:
      if (sidebar) {
        editing_ = state.Add(Say("New Space"));
        workspace_.Commit();
        workspace_.Select(editing_);
      }
      break;
    case IDC_YOZORA_CHANGE_ICON:
      if (sidebar) {
        command_.clear();
        choosing_icon_ = IconTarget{workspace_.current(), workspace_.current()};
      }
      break;
    case IDC_YOZORA_TOGGLE_PIN:
    case IDC_YOZORA_TOGGLE_FAVORITE:
      if (sidebar && !selected_.empty())
        workspace_.ToggleShortcut(code == IDC_YOZORA_TOGGLE_FAVORITE);
      break;
    case IDC_YOZORA_TOGGLE_MUTE:
      if (active)
        ToggleMute(selected_);
      break;
    case IDC_YOZORA_CLEAR_TABS:
      if (sidebar)
        workspace_.ClearTabs();
      break;
    case IDC_YOZORA_NEXT_SPACE:
    case IDC_YOZORA_PREVIOUS_SPACE: {
      if (!sidebar || spaces.empty())
        break;
      const auto it =
          std::ranges::find(spaces, workspace_.current(), &Space::id);
      size_t i = it - spaces.begin();
      i += code == IDC_YOZORA_NEXT_SPACE ? 1 : spaces.size() - 1;
      workspace_.Select(spaces[i % spaces.size()].id);
      break;
    }
    case IDC_YOZORA_CLOSE_SPLIT:
      UnsplitTab(selected_);
      break;
    case IDC_YOZORA_READER:
      ToggleReader();
      break;
    case IDC_YOZORA_PICTURE_IN_PICTURE:
      RunPageScript(selected_, mojom::PageScript::kPictureInPicture,
                    base::BindOnce(
                        [](base::WeakPtr<WindowController> self, std::string id,
                           const std::string& answer) {
                          if (self && self->selected_ == id && answer != "true")
                            self->Toast(Say("This page has no video to float"));
                        },
                        weak_factory_.GetWeakPtr(), selected_));
      break;
    case IDC_YOZORA_NEW_LITTLE_WINDOW:
      if (!workspace_.IsPrivate())
        OpenLittleWindow(std::nullopt, window->little ? window->origin_space
                                                      : workspace_.current());
      break;
    case IDC_FIND:
    case IDC_FIND_NEXT:
    case IDC_FIND_PREVIOUS:
      Find(code != IDC_FIND_PREVIOUS, code == IDC_FIND);
      break;
    default:
      return false;
  }
  ClosePanel();
  Schedule();
  return true;
}

void WindowController::Activate(mojom::GesturePtr e) {
  const auto surface = receivers_.current_context();
  const auto& name = e->name;
  const auto& id = e->id;
  const auto& text = e->text;
  if (name.size() > 48 || id.size() > 1024 || text.size() > 16384)
    return;
  if (surface == Surface::kScrim && !name.starts_with("peek-") &&
      name != "escape")
    return;
  if ((name == "accept" || name == "query" || name == "quit" ||
       name == "ask-quit" || name == "space-icon") &&
      surface != Surface::kOverlay)
    return;
  auto& state = workspace_.state_;
  auto* host = ShellHost::FromWebContents(shell_contents_);
  if (!host)
    return;
  // The floating sidebar has begun to move, from `x` to `y` points from its
  // place, `width` milliseconds ago. Not something the user did, so nothing else changes.
  if (name == "slide") {
    int duration = 0;
    if (surface == Surface::kOverlay && base::StringToInt(text, &duration) &&
        last_controls_ && std::get<0>(*last_controls_)) {
      constexpr int kFurthest = 2 * WindowLayout::kMaxSidebar;
      host->SlideWindowControls(
          std::clamp(e->x, -kFurthest, kFurthest),
          std::clamp(e->y, -kFurthest, kFurthest),
          base::Milliseconds(std::clamp(duration, 0, 1000)),
          base::Milliseconds(std::clamp(e->width, 0, 1000)), e->alternate);
    }
    return;
  }
  // Hovering the notice only keeps it open and changes nothing else.
  if (name == "library-hold") {
    HoldNews(text == "true");
    return;
  }
  revealed_for_update_ = false;
  // The bounds of the pressed button, which anchor its menu or panel.
  const gfx::Rect anchor(
      std::clamp(e->x, 0, size_.width()), std::clamp(e->y, 0, size_.height()),
      std::clamp(e->width, 1, 512), std::clamp(e->height, 1, 512));
  auto& saved = state.data();
  auto run = [this](int code) {
    if (chrome::IsCommandEnabled(browser_, code))
      chrome::ExecuteCommand(browser_, code);
  };
  if (name == "capture" && surface == Surface::kOverlay &&
      !capture_tab_.empty()) {
    if (text == "all")
      FinishCapture(gfx::Rect());
    else if (e->width >= 12 && e->height >= 12 && e->width <= size_.width() &&
             e->height <= size_.height() && e->x >= 0 && e->y >= 0 &&
             e->x < size_.width() && e->y < size_.height())
      FinishCapture(gfx::Rect(e->x, e->y, e->width, e->height));
    else
      Dismiss();
    return;
  }
  if (name == "appearance" && surface == Surface::kFrame) {
    for (auto& [contents, info] : workspace_.tabs_)
      info.icon.reset();
  } else if (name == "activate")
    Select(id);
  else if (name == "close-empty-window") {
    if (workspace_.IsPrivate() && selected_.empty())
      browser_->GetWindow()->Close();
    return;
  } else if (name == "close") {
    Close(id);
    return;
  } else if (name == "mute") {
    ToggleMute(id);
  } else if (name == "play" || name == "dismiss-media") {
    auto entry = workspace_.tabs_.find(TabContents(id));
    if (entry == workspace_.tabs_.end() || !entry->second.playback.visible())
      return;
    auto& media = entry->second.playback;
    if (name == "dismiss-media") {
      media.Dismiss();
    } else {
      media.Toggle(base::TimeTicks::Now());
      SetTabPlaying(id, media.playing());
    }
  } else if (name == "focus-page") {
    if (command_.empty() && !choosing_icon_ && !quitting_ && editing_.empty() &&
        panel_.empty() && extension_.empty())
      FocusPage();
    return;
  } else if (name == "escape" || name == "dismiss")
    Dismiss();
  else if (name == "sidebar")
    Command(IDC_YOZORA_TOGGLE_SIDEBAR);
  else if (name == "back")
    run(IDC_BACK);
  else if (name == "forward")
    run(IDC_FORWARD);
  else if (name == "reload")
    run(IDC_RELOAD);
  else if (name == "stop")
    run(IDC_STOP);
  else if (name == "zoom-reset")
    run(IDC_ZOOM_NORMAL);
  else if (name == "site") {
    panel_anchor_ = anchor;
    PresentMenu("site", selected_);
  } else if (name == "popups") {
    panel_anchor_ = anchor;
    ShowBlockedPopups();
  } else if (name == "bookmark")
    run(IDC_BOOKMARK_THIS_TAB);
  else if (name == "reader")
    Command(IDC_YOZORA_READER);
  else if (name == "clear")
    workspace_.ClearTabs();
  else if (name == "about")
    workspace_.OpenPage("about");
  else if (name == "check-for-update")
    CheckForUpdate();
  else if (name == "install-update")
    InstallAvailableUpdate();
  else if (name == "restart-to-update")
    RestartToUpdate();
  else if (name == "new-tab")
    Command(IDC_NEW_TAB);
  else if (name == "edit-url")
    Command(IDC_FOCUS_LOCATION);
  else if (name == "query" && !command_.empty())
    Query(text, e->alternate);
  else if (name == "accept" && !command_.empty()) {
    Accept(id, text, e->alternate);
    return;
  } else if (name == "space") {
    ClosePanel();
    workspace_.Select(id);
  } else if (name == "space-next")
    Command(IDC_YOZORA_NEXT_SPACE);
  else if (name == "space-previous")
    Command(IDC_YOZORA_PREVIOUS_SPACE);
  else if (name == "keep") {
    KeepLittleTab(selected_, base::DoNothing());
    return;
  } else if (name == "float") {
    floating_ = true;
    instant_ = false;
  } else if (name == "hide-floating") {
    floating_ = false;
    instant_ = false;
  } else if (name == "resize" || name == "reset-width") {
    int width = 230;
    if (name == "resize" && !base::StringToInt(text, &width))
      return;
    saved.EnsureDict("settings")
        ->Set("sidebarWidth", std::clamp(width, 169, 500));
    workspace_.Commit();
  } else if (name == "legacy-layout" && surface == Surface::kFrame &&
             !workspace_.IsPrivate()) {
    if (auto legacy = base::JSONReader::ReadDict(text, base::JSON_PARSE_RFC)) {
      auto* settings = saved.EnsureDict("settings");
      if (!settings->Find("sidebarWidth") && !settings->Find("sidebarHidden")) {
        settings->Set("sidebarWidth",
                      std::clamp(legacy->FindInt("sidebarWidth").value_or(230),
                                 169, 500));
        settings->Set("sidebarHidden",
                      legacy->FindBool("sidebarHidden").value_or(false));
        if (const auto* fronts = legacy->FindDict("fronts")) {
          for (const auto [space, tab] : *fronts) {
            if (state.Owns(space) && tab.is_string() &&
                tab.GetString().size() <= 128)
              workspace_.last_active_.try_emplace(space, tab.GetString());
          }
        }
        workspace_.Commit();
        const auto space_id = StringOr(*legacy, "spaceId");
        auto* active = browser_->GetTabStripModel()->GetActiveWebContents();
        if (state.Owns(space_id) && active && workspace_.EmptyPage(active))
          workspace_.Select(space_id);
      }
    }
  } else if (name == "balance")
    SetSplitRatio(selected_, 0.5);
  else if (name == "resize-split") {
    int x;
    if (!base::StringToInt(text, &x))
      return;
    const auto frame = Snapshot();
    const WindowLayout layout(frame.metrics);
    if (layout.panes.size() == 2 && layout.content.width() > 8)
      SetSplitRatio(selected_, std::clamp((static_cast<double>(x) -
                                           layout.content.x() - 4) /
                                              (layout.content.width() - 8),
                                          0.15, 0.85));
  } else if (name == "edit")
    editing_ = id;
  else if (name == "rename" && editing_ == id) {
    editing_.clear();
    if (!e->alternate)
      Edit(id, text);
  } else if (name == "move")
    Drop(id, text);
  else if (name == "home" || name == "collapse")
    Choose(name, id);
  else if (name == "add" || name == "space-menu" || name == "tab-menu" ||
           name == "folder-menu" || name == "layout-menu")
    PresentMenu(name, id);
  else if (name == "spaces" || name == "folder") {
    const std::string opened =
        name == "spaces" ? std::string(kSpacesPanel) : id;
    const bool open = panel_ != opened;
    ClosePanel();
    if (open)
      panel_ = opened;
    panel_anchor_ = anchor;
  } else if (name == "close-panel")
    ClosePanel();
  else if (name == "new-space")
    Command(IDC_YOZORA_NEW_SPACE);
  else if (name == "downloads")
    run(IDC_SHOW_DOWNLOADS);
  else if (name == "library") {
    const Library* const library = Library::Of(browser_->GetProfile());
    workspace_.OpenPage(library && library->HasNews() ? "library-new"
                                                      : "library");
  } else if (name == "library-news")
    OpenNews();
  else if (name == "library-show")
    ShowNewsInFinder();
  else if (name == "extensions") {
    panel_.clear();
    extensions_open_ = !extensions_open_;
    panel_anchor_ = anchor;
  } else if (name == "hide-extensions")
    extensions_open_ = false;
  else if (name == "extension" || name == "extension-menu" ||
           name == "pin-extension") {
    auto buttons = host->GetExtensionButtons();
    auto it = std::ranges::find_if(buttons,
                                   [&](const auto& b) { return b->id == id; });
    if (it == buttons.end())
      return;
    if (name == "pin-extension") {
      if (!IsLittleWindow(browser_) && state.ToggleExtensionPin(id))
        workspace_.Commit();
    } else if (name == "extension-menu")
      host->ShowExtensionButtonMenu(id);
    else {
      if (!(*it)->has_panel || !(*it)->enabled)
        extensions_open_ = false;
      host->PressExtensionButton(id, anchor);
    }
  } else if (name == "find" && find_.open()) {
    if (find_.Type(text, !workspace_.IsPrivate()))
      SearchPage(true);
  } else if (name == "next" && find_.open())
    Find(true);
  else if (name == "previous" && find_.open())
    Find(false);
  else if (name == "close-find") {
    find_.Close();
    StopFinding(selected_, true);
  } else if (name == "ask-quit" && quitting_)
    g_browser_process->local_state()->SetBoolean(::prefs::kConfirmToQuitEnabled,
                                                 text == "true");
  else if (name == "quit" && quitting_) {
    quitting_ = false;
    Schedule();
    Quit();
    return;
  } else if (name == "close-current" && quitting_) {
    quitting_ = false;
    Schedule();
    Close(selected_);
    return;
  } else if (name == "peek-close" || name == "peek-open" ||
             name == "peek-split") {
    EndPeek(name == "peek-open", name == "peek-split");
    return;
  } else if (name.starts_with("notice-") && surface == Surface::kOverlay) {
    int notice;
    if (!base::StringToInt(id, &notice))
      return;
    AnswerNotice(selected_, notice,
                 name == "notice-accept"   ? mojom::NoticeAnswer::kAccept
                 : name == "notice-cancel" ? mojom::NoticeAnswer::kCancel
                 : name == "notice-link"   ? mojom::NoticeAnswer::kLink
                                           : mojom::NoticeAnswer::kDismiss);
  } else if (name == "space-icon" && choosing_icon_) {
    const auto target = *std::exchange(choosing_icon_, std::nullopt);
    if (target.opened_in == workspace_.current() &&
        state.SetIcon(target.space, id))
      workspace_.Commit();
  } else
    return;
  Schedule();
}
}  // namespace yozora
