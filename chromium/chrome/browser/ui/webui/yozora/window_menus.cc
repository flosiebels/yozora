// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/window_controller.h"

#include <algorithm>
#include <limits>
#include <utility>
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/extensions/yozora_ublock_origin.h"
#include "chrome/browser/resource_coordinator/tab_lifecycle_unit_external.h"
#include "chrome/browser/shell_integration.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/webui/yozora/yozora_blocker.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell_host.h"
#include "chrome/browser/ui/yozora/address.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/web_contents.h"

namespace yozora {
namespace {
std::string Note(const mojom::Download& file) {
  switch (file.state) {
    case mojom::Download::State::kFailed:
      return " (failed)";
    case mojom::Download::State::kCancelled:
      return " (cancelled)";
    case mojom::Download::State::kInProgress:
      if (file.total_bytes <= 0)
        return " (downloading)";
      return " (" +
             base::NumberToString(static_cast<int>(std::min(
                 99.0, 100.0 * file.received_bytes / file.total_bytes))) +
             "%)";
    case mojom::Download::State::kComplete:
      return file.can_open ? "" : " (moved or deleted)";
  }
}
std::string Label(std::string text) {
  base::ReplaceSubstringsAfterOffset(&text, 0, "&", "&&");
  return text;
}
std::string ProfileId(const std::string& key) {
  return key == "Default" ? "default" : key;
}
std::string Location(std::string_view list,
                     std::string_view space,
                     int index = -1) {
  base::DictValue target;
  target.Set("list", list);
  target.Set("spaceId", space);
  if (index >= 0)
    target.Set("index", index);
  return base::WriteJson(target).value_or("");
}
}  // namespace

void WindowController::PresentMenu(std::string name, std::string id) {
  std::vector<mojom::MenuItemPtr> items;
  auto row = [&](std::string key, std::string title, bool enabled = true,
                 bool checked = false) {
    items.push_back(mojom::MenuItem::New(
        std::move(key), Label(std::move(title)), enabled, checked));
  };
  auto divider = [&] {
    if (!items.empty())
      row("", "", false);
  };
  const auto& state = workspace_.state();
  const bool sidebar = !workspace_.IsPrivate() && !WindowState()->little;
  if (name == "add" && sidebar) {
    row("new-tab", "New Tab");
    row("new-folder", "New Folder");
    divider();
    row("new-space", "New Space");
  } else if (name == "space-menu" && sidebar) {
    const auto* space = state.Find(id);
    if (!space)
      return;
    row("rename", "Rename…", state.Owns(id));
    row("theme", "Edit Theme…", state.Owns(id));
    divider();
    row("", "Profile", false);
    for (const auto& profile : BrowserProfiles())
      row("profile " + profile->key, profile->name, true,
          ProfileId(profile->key) == space->profile);
    row("profile ", "New Profile “" + space->name + "”");
    divider();
    row("new-space", "New Space");
    divider();
    row("delete-space", "Delete Space",
        state.Owns(id) &&
            std::ranges::any_of(state.spaces(), [&](const auto& other) {
              return state.Owns(other.id) && other.id != id;
            }));
  } else if (name == "folder-menu" && sidebar) {
    if (!state.Owns(state.SpaceForShortcut(id)))
      return;
    row("rename", "Rename…");
    divider();
    row("ungroup", "Ungroup");
  } else if (name == "tab-menu") {
    const auto frame = Snapshot();
    auto space =
        std::ranges::find(frame.spaces, frame.current, &FrameSpace::id);
    if (space == frame.spaces.end() || !frame.tabs.contains(id))
      return;
    const auto& tab = frame.tabs.at(id);
    const auto& list = space->tabs;
    auto at = std::ranges::find(list, id);
    bool favorite = state.IsFavorite(id);
    bool pinned = state.SpaceForShortcut(id) == frame.current;
    bool kept = pinned || favorite;
    if (at == list.end() && !kept)
      return;
    if (sidebar && !favorite)
      row("pin", pinned ? "Unpin Tab" : "Pin Tab");
    if (sidebar)
      row("favorite", favorite ? "Remove from Favorites" : "Add to Favorites");
    if (kept)
      row("rename", "Rename…");
    if (!favorite && sidebar)
      for (const auto& other : state.spaces()) {
        if (state.Owns(other.id) && other.id != frame.current)
          row("move " + other.id, "Move to " + other.icon + " " + other.name);
      }
    if (!kept && tab.split.empty() && id != frame.selected &&
        std::ranges::contains(list, frame.selected) &&
        frame.tabs.at(frame.selected).split.empty())
      row("split", "Open in Split View");
    if (!tab.split.empty())
      row("unsplit", "Separate Split View");
    divider();
    row("reload", "Reload");
    row("duplicate", "Duplicate");
    row("mute", tab.muted ? "Unmute" : "Mute");
    if (tab.awake && id != frame.selected)
      row("unload", "Unload Tab");
    divider();
    row("copy", "Copy Link");
    divider();
    row("close", kept ? "Close and Reset" : "Close Tab");
    if (at != list.end()) {
      row("close-others", "Close Other Tabs", list.size() > 1);
      row("close-below",
          sidebar ? "Close Tabs Below" : "Close Tabs to the Right",
          at + 1 != list.end());
    }
  } else if (name == "site") {
    id = selected_;
    auto* tab = TabContents(id);
    auto* host = ShellHost::FromWebContents(shell_contents_);
    if (!tab || !host)
      return;
    const auto buttons = host->GetExtensionButtons();
    auto button = std::ranges::find_if(
        buttons, [](const auto& b) { return b->id == kUBlockOriginId; });
    if (button == buttons.end()) {
      row("", "Block Ads and Trackers (uBlock Origin is switched off)", false);
    } else {
      auto site = workspace_.IsPrivate() ? std::string() : BlockerSiteOf(tab);
      const bool blocking = BlockerIsOnFor((*button)->title);
      auto shown = site.size() > 60 ? site.substr(0, 59) + "…" : site;
      row((blocking ? "unblock " : "block ") + site,
          "Block Ads and Trackers" + (!site.empty() ? " on " + shown
                                      : workspace_.IsPrivate()
                                          ? std::string(" (private window)")
                                          : std::string()),
          !site.empty(), blocking);
    }
    divider();
    row("site-info", "Connection and Permissions…");
  } else if (name == "downloads") {
    LookForMissingDownloads();
    base::SequencedTaskRunner::GetCurrentDefault()->PostDelayedTask(
        FROM_HERE,
        base::BindOnce(&WindowController::PresentMenu,
                       weak_factory_.GetWeakPtr(), "files", std::string()),
        base::Milliseconds(200));
    return;
  } else if (name == "files") {
    auto downloads = GetDownloads();
    std::string latest;
    for (const auto& file : downloads) {
      if (items.size() >= 8)
        break;
      if (latest.empty() && file->can_open)
        latest = file->id;
      std::string label = base::CollapseWhitespaceASCII(file->name, true);
      if (label.empty())
        label = "Download";
      if (label.size() > 72) {
        base::TruncateUTF8ToByteSize(label, 71, &label);
        label += "…";
      }
      row("open " + file->id, label + Note(*file), file->can_open);
    }
    divider();
    if (!latest.empty())
      row("show " + latest, "Show Latest in Finder");
    row("all", "Show All Downloads");
  }
  if (items.empty())
    return;
  ShowMenu(std::move(items),
           base::BindOnce(
               [](base::WeakPtr<WindowController> self, std::string id,
                  const std::optional<std::string>& action) {
                 if (self && action && !action->empty())
                   self->Choose(*action, id);
               },
               weak_factory_.GetWeakPtr(), std::move(id)));
}

void WindowController::Edit(std::string id, std::string text) {
  if (workspace_.state_.Rename(id, std::move(text)))
    workspace_.Commit();
}

void WindowController::Choose(std::string action, std::string id) {
  auto& state = workspace_.state_;
  auto* contents = TabContents(id);
  const auto* space = state.Find(id);
  if (action == "new-tab")
    Command(IDC_NEW_TAB);
  else if (action == "new-folder")
    Command(IDC_YOZORA_NEW_FOLDER);
  else if (action == "new-space")
    Command(IDC_YOZORA_NEW_SPACE);
  else if (action == "rename")
    editing_ = id;
  else if (action == "theme" && state.Owns(id)) {
    workspace_.Select(id);
    Command(IDC_YOZORA_EDIT_THEME);
  } else if (action == "delete-space" && space && state.Owns(id)) {
    auto other = std::ranges::find_if(state.spaces(), [&](const auto& s) {
      return state.Owns(s.id) && s.id != id;
    });
    if (other == state.spaces().end())
      return;
    Confirm("Delete “" + space->name + "”?",
            "Its tabs and folders will move to “" + other->name + "”.",
            base::BindOnce(
                [](base::WeakPtr<WindowController> self, std::string id,
                   std::string into, bool ok) {
                  if (self && ok)
                    self->workspace_.DeleteSpace(id, into);
                },
                weak_factory_.GetWeakPtr(), id, other->id));
    return;
  } else if (action.starts_with("profile ") && space &&
             !workspace_.IsPrivate()) {
    std::string key = action.substr(8);
    if (ProfileId(key) == space->profile)
      return;
    Confirm("Give “" + space->name + "” to another profile?",
            "Pinned pages will move with the space. Open tabs stay in their "
            "original profile.",
            base::BindOnce(
                [](base::WeakPtr<WindowController> self, std::string id,
                   std::string key, bool ok) {
                  if (!self || !ok)
                    return;
                  const auto* space = self->workspace_.state().Find(id);
                  if (!space)
                    return;
                  auto move = base::BindOnce(
                      [](base::WeakPtr<WindowController> self, std::string id,
                         const std::string& key) {
                        if (!self)
                          return;
                        if (key.empty() || ProfilePathOf(key).empty()) {
                          self->Toast("The browser could not make a profile");
                          return;
                        }
                        self->workspace_.GiveSpace(id, ProfileId(key));
                      },
                      self, id);
                  if (key.empty())
                    CreateBrowserProfile(space->name, std::move(move));
                  else
                    std::move(move).Run(key);
                },
                weak_factory_.GetWeakPtr(), id, key));
    return;
  } else if (action == "ungroup") {
    if (state.Ungroup(id))
      workspace_.Commit();
  } else if (action == "collapse") {
    if (state.Collapse(id))
      workspace_.Commit();
  } else if (action == "site-info" && id == selected_)
    ShowSiteInfo();
  else if ((action.starts_with("block ") || action.starts_with("unblock ")) &&
           contents && !workspace_.IsPrivate()) {
    auto site = action.substr(action.find(' ') + 1);
    if (!site.empty() && site == BlockerSiteOf(contents))
      SetBlockerOn(contents, site, action.starts_with("block "),
                   base::DoNothing());
  } else if (action.starts_with("open "))
    OpenDownload(action.substr(5));
  else if (action.starts_with("show "))
    ShowDownloadInFolder(action.substr(5));
  else if (action == "all")
    chrome::ExecuteCommand(browser_, IDC_SHOW_DOWNLOADS);
  else if (action == "make-default" && !workspace_.IsPrivate()) {
    base::MakeRefCounted<shell_integration::DefaultBrowserWorker>()
        ->StartSetAsDefault(base::DoNothing());
  } else if (action == "add-page" || action == "capture") {
    BeginBoardAction(id, action == "capture");
  } else if (action == "close") {
    Close(id);
    return;
  } else if (action == "split")
    SplitTabs(selected_, id, base::DoNothing());
  else if (action == "unsplit")
    UnsplitTab(id);
  else if (action == "pin" || action == "favorite" ||
           action.starts_with("move ")) {
    if (workspace_.IsPrivate())
      return;
    bool pin = !state.SpaceForShortcut(id).empty();
    auto target = workspace_.current();
    if (action.starts_with("move ")) {
      target = action.substr(5);
      Drop(id, Location(pin ? "pinned" : "tabs", target, pin ? -1 : 0));
    } else if ((action == "pin" && pin) ||
               (action == "favorite" && state.IsFavorite(id))) {
      Drop(id, Location("tabs", target, 0));
    } else
      Drop(id, Location(action == "pin" ? "pinned" : "favorites", target));
  } else if (action == "reload") {
    if (contents)
      contents->GetController().Reload(content::ReloadType::NORMAL, true);
    else
      Select(id);
  } else if (action == "mute" && contents)
    SetTabMuted(id, !contents->IsAudioMuted());
  else if (action == "unload" && contents &&
           contents != browser_->GetTabStripModel()->GetActiveWebContents()) {
    auto* unit =
        resource_coordinator::TabLifecycleUnitExternal::FromWebContents(
            contents);
    if (unit)
      unit->DiscardTab(::mojom::LifecycleUnitDiscardReason::EXTERNAL);
  } else if (action == "home" && contents &&
             (state.IsFavorite(id) || state.Owns(state.SpaceForShortcut(id)))) {
    const auto* tabs = state.data().FindDict("tabs");
    const auto* saved = tabs ? tabs->FindDict(id) : nullptr;
    const auto* home = saved ? saved->FindDict("home") : nullptr;
    if (home) {
      GURL url(StringOr(*home, "url"));
      if (url.is_valid() && url.SchemeIsHTTPOrHTTPS()) {
        Select(id);
        Navigate(url);
      }
    }
  } else if (action == "copy" || action == "duplicate") {
    const auto frame = Snapshot();
    auto it = frame.tabs.find(id);
    if (it == frame.tabs.end())
      return;
    auto url = it->second.url;
    if (action == "copy") {
      if (url.starts_with("chrome://"))
        url.replace(0, 6, "yozora");
      CopyText(url);
      Toast("Copied URL");
    } else {
      GURL destination(url);
      if (destination.is_valid() && !destination.SchemeIs("javascript"))
        workspace_.Open(destination);
    }
  } else if (action == "close-others" || action == "close-below") {
    const auto frame = Snapshot();
    auto here = std::ranges::find(frame.spaces, frame.current, &FrameSpace::id);
    if (here == frame.spaces.end() || !std::ranges::contains(here->tabs, id))
      return;
    auto weak = weak_factory_.GetWeakPtr();
    bool close = action == "close-others";
    for (const auto& other : here->tabs) {
      if (other == id) {
        close = true;
        continue;
      }
      if (close)
        Close(other);
      if (!weak)
        return;
    }
  }
  Schedule();
}

void WindowController::Drop(const std::string& id, const std::string& target) {
  auto into = base::JSONReader::ReadDict(target, base::JSON_PARSE_RFC);
  if (!into || id.empty())
    return;
  auto list = StringOr(*into, "list");
  auto folder = StringOr(*into, "folderId");
  auto space =
      list == "favorites" ? workspace_.current() : StringOr(*into, "spaceId");
  const auto current = workspace_.current();
  auto& state = workspace_.state_;
  if ((list != "tabs" && list != "favorites" && list != "pinned") ||
      !state.Owns(space) || (workspace_.IsPrivate() && list != "tabs") ||
      (!folder.empty() && list != "pinned"))
    return;
  const auto index = static_cast<size_t>(std::max(
      0, into->FindInt("index").value_or(std::numeric_limits<int>::max())));
  if (id.starts_with("f_")) {
    if (list == "pinned" && state.MoveFolder(id, space, folder, index)) {
      for (auto& [contents, info] : workspace_.tabs_) {
        if (info.space != space && state.SpaceForShortcut(info.id) == space) {
          info.space = space;
          workspace_.Remember(contents, info);
        }
      }
      workspace_.Commit();
      if (space != current && state.SpaceForShortcut(selected_) == space)
        workspace_.Select(current);
    }
    return;
  }
  const auto frame = Snapshot();
  auto tab = frame.tabs.find(id);
  if (tab == frame.tabs.end())
    return;
  auto* contents = TabContents(id);
  auto* model = browser_->GetTabStripModel();
  if (list == "tabs") {
    if (!contents) {
      Select(id);
      contents = TabContents(id);
      if (!contents)
        return;
    }
    state.RemoveShortcut(id);
  } else if (!state.SaveShortcut(id, GURL(tab->second.url), tab->second.title,
                                 space, list == "favorites", folder, index))
    return;
  if (contents) {
    auto info = workspace_.tabs_.find(contents);
    if (info == workspace_.tabs_.end())
      return;
    info->second.space = space;
    workspace_.Remember(contents, info->second);
    if (!tab->second.split.empty())
      UnsplitTab(id);
    if (list == "tabs") {
      const auto target_space =
          std::ranges::find(frame.spaces, space, &FrameSpace::id);
      if (target_space != frame.spaces.end()) {
        auto order = target_space->tabs;
        std::erase(order, id);
        const size_t at = std::min(index, order.size());
        if (workspace_.IsPrivate()) {
          // Private tabs use Chromium order. Leave native groups intact.
          int from = workspace_.FindTab(id);
          if (!order.empty() && from >= 0 &&
              !model->GetTabAtIndex(from)->GetGroup() &&
              !model->IsTabPinned(from)) {
            int destination = workspace_.FindTab(
                at == order.size() ? order.back() : order[at]);
            if (destination >= 0 &&
                !model->GetTabAtIndex(destination)->GetGroup() &&
                !model->GetSplitForTab(destination) &&
                !model->IsTabPinned(destination)) {
              int dest = destination + (at == order.size() ? 1 : 0);
              if (from < dest)
                --dest;
              if (dest != from)
                model->MoveWebContentsAt(from, dest, false);
            }
          }
        } else {
          // Keep this order independent of Chromium's single tab strip.
          order.insert(order.begin() + at, id);
          for (size_t i = 0; i < order.size(); ++i) {
            auto* page = TabContents(order[i]);
            auto it = workspace_.tabs_.find(page);
            if (it != workspace_.tabs_.end() && it->second.at != i) {
              it->second.at = static_cast<double>(i);
              workspace_.Remember(page, it->second);
            }
          }
        }
      }
    }
  }
  workspace_.Commit();
  if (space != current && contents && model->GetActiveWebContents() == contents)
    workspace_.Select(current);
}
}  // namespace yozora
