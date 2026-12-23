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
#include "chrome/browser/ui/yozora/wording.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/web_contents.h"

namespace yozora {
namespace {
// The name of a download, with what became of it.
std::string Described(const mojom::Download& file, const std::string& name) {
  switch (file.state) {
    case mojom::Download::State::kFailed:
      return Say("{file} (failed)", {{"file", name}});
    case mojom::Download::State::kCancelled:
      return Say("{file} (cancelled)", {{"file", name}});
    case mojom::Download::State::kInProgress:
      if (file.total_bytes <= 0)
        return Say("{file} (downloading)", {{"file", name}});
      return name + " (" +
             Percent(static_cast<int>(std::min(
                 99.0, 100.0 * file.received_bytes / file.total_bytes))) +
             ")";
    case mojom::Download::State::kComplete:
      return file.can_open ? name
                           : Say("{file} (moved or deleted)", {{"file", name}});
  }
}
std::string Label(std::string text) {
  base::ReplaceSubstringsAfterOffset(&text, 0, "&", "&&");
  return text;
}
std::string BlockLabel(const std::string& site, bool in_private) {
  if (!site.empty()) {
    return Say("Block Ads and Trackers on {site}", {{"site", site}});
  }
  return in_private
             ? Say("Block Ads and Trackers (not switched in a private window)")
             : Say("Block Ads and Trackers");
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
    row("new-tab", Say("New Tab"));
    row("new-folder", Say("New Folder"));
    divider();
    row("new-space", Say("New Space"));
  } else if (name == "space-menu" && sidebar) {
    const auto* space = state.Find(id);
    if (!space)
      return;
    row("rename", Say("Rename…"));
    row("icon", Say("Change Icon…"));
    divider();
    row("", Say("Profile"), false);
    for (const auto& profile : BrowserProfiles())
      row("profile " + profile->key, profile->name, true,
          ProfileId(profile->key) == space->profile);
    row("profile ", Say("New Profile “{name}”", {{"name", space->name}}));
    divider();
    row("new-space", Say("New Space"));
    divider();
    row("delete-space", Say("Delete Space"), state.spaces().size() > 1);
  } else if (name == "folder-menu" && sidebar) {
    if (!state.Owns(state.SpaceForShortcut(id)))
      return;
    row("rename", Say("Rename…"));
    divider();
    row("ungroup", Say("Ungroup"));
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
      row("pin", pinned ? Say("Unpin Tab") : Say("Pin Tab"));
    if (sidebar)
      row("favorite",
          favorite ? Say("Remove from Favorites") : Say("Add to Favorites"));
    if (kept)
      row("rename", Say("Rename…"));
    if (!favorite && sidebar)
      for (const auto& other : state.spaces()) {
        if (state.Owns(other.id) && other.id != frame.current)
          row("move " + other.id,
              Say("Move to {space}",
                  {{"space", other.icon + " " + other.name}}));
      }
    if (!kept && tab.split.empty() && id != frame.selected &&
        std::ranges::contains(list, frame.selected) &&
        frame.tabs.at(frame.selected).split.empty())
      row("split", Say("Open in Split View"));
    if (!tab.split.empty())
      row("unsplit", Say("Separate Split View"));
    divider();
    row("reload", Say("Reload"));
    row("duplicate", Say("Duplicate"));
    row("mute", tab.muted ? Say("Unmute") : Say("Mute"));
    if (tab.awake && id != frame.selected)
      row("unload", Say("Unload Tab"));
    divider();
    row("copy", Say("Copy Link"));
    divider();
    row("close", kept ? Say("Close and Reset") : Say("Close Tab"));
    if (at != list.end()) {
      row("close-others", Say("Close Other Tabs"), list.size() > 1);
      row("close-below",
          sidebar ? Say("Close Tabs Below") : Say("Close Tabs to the Right"),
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
      row("", Say("Block Ads and Trackers (uBlock Origin is switched off)"),
          false);
    } else {
      auto site = workspace_.IsPrivate() ? std::string() : BlockerSiteOf(tab);
      const bool blocking = BlockerIsOnFor((*button)->title);
      auto shown = site.size() > 60 ? site.substr(0, 59) + "…" : site;
      row((blocking ? "unblock " : "block ") + site,
          BlockLabel(shown, workspace_.IsPrivate()), !site.empty(), blocking);
    }
    divider();
    row("site-info", Say("Connection and Permissions…"));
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
      auto label =
          base::CollapseWhitespace(base::UTF8ToUTF16(file->name), false);
      if (label.empty())
        label = base::UTF8ToUTF16(Say("Download"));
      if (label.size() > 120) {
        label.resize(119);
        if (label.back() >= 0xD800 && label.back() <= 0xDBFF)
          label.pop_back();
        label += u"…";
      }
      row("open " + file->id, Described(*file, base::UTF16ToUTF8(label)),
          file->can_open);
    }
    divider();
    if (!latest.empty())
      row("show " + latest, Say("Show Latest in Finder"));
    row("all", Say("Show All Downloads"));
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
  else if (action == "icon" && space) {
    command_.clear();
    choosing_icon_ = IconTarget{id, workspace_.current()};
  } else if (action == "delete-space" && space) {
    RequestSpaceChange(id, std::nullopt);
    return;
  } else if (action.starts_with("profile ") && space) {
    RequestSpaceChange(id, ProfileId(action.substr(8)));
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
                   base::BindOnce(
                       [](base::WeakPtr<WindowController> self,
                          const std::string& id, bool done) {
                         if (self && !done && self->selected_ == id)
                           self->Toast(Say(
                               "Blocking could not be switched for this page"));
                       },
                       weak_factory_.GetWeakPtr(), id));
  } else if (action.starts_with("open "))
    OpenDownload(action.substr(5));
  else if (action.starts_with("show "))
    ShowDownloadInFolder(action.substr(5));
  else if (action == "all")
    chrome::ExecuteCommand(browser_, IDC_SHOW_DOWNLOADS);
  else if (action == "make-default") {
    if (workspace_.IsPrivate())
      Toast(Say("Open an ordinary window to make Yozora the default browser"));
    else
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
    ToggleMute(id);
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
      Toast(Say("Copied URL"));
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
    if (close)
      Select(id);
    if (!weak)
      return;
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
                                 space, list == "favorites", folder, index,
                                 tab->second.icon))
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
          workspace_.RememberOrder(order);
        }
      }
    }
  }
  workspace_.Commit();
  if (space != current && contents && model->GetActiveWebContents() == contents)
    workspace_.Select(current);
}
}  // namespace yozora
