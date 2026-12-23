// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/window_controller.h"

#include <algorithm>
#include <memory>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "base/strings/string_number_conversions.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/base_window.h"

namespace yozora {

// Capture only ordinary windows of the original profile. Favorites are
// profile-wide and little windows only name the space they came from.
struct WindowController::SpaceChange {
  struct Window {
    base::WeakPtr<Workspace> workspace;
    bool active;
    std::vector<base::WeakPtr<content::WebContents>> pages;
    size_t ordinary = 0;
  };
  Space space;
  std::optional<std::string> destination;
  std::vector<Window> approved;
  std::string original;
  std::string show;

  std::vector<Window> Windows() const {
    std::vector<Window> result;
    ForEachCurrentBrowserWindowInterfaceOrderedByActivation(
        [&](BrowserWindowInterface* browser) {
          auto* work = Workspace::From(browser);
          if (!work || work->IsPrivate() || IsLittleWindow(browser) ||
              work->state().profile() != space.profile)
            return true;
          auto& window = result.emplace_back(
              work->GetWeakPtr(), work->current() == space.id,
              std::vector<base::WeakPtr<content::WebContents>>{});
          for (const auto& [page, tab] : work->tabs_) {
            if (tab.space != space.id || work->state().IsFavorite(tab.id) ||
                work->EmptyPage(page))
              continue;
            window.pages.push_back(page->GetWeakPtr());
            if (work->state().SpaceForShortcut(tab.id).empty())
              ++window.ordinary;
          }
          return true;
        });
    return result;
  }

  bool Includes(const Window& now) const {
    for (const auto& old : approved) {
      if (old.workspace.get() != now.workspace.get())
        continue;
      return std::ranges::all_of(now.pages, [&](const auto& page) {
        return std::ranges::any_of(old.pages, [&](const auto& previous) {
          return page && previous.get() == page.get();
        });
      });
    }
    return now.pages.empty();
  }
};

void WindowController::RequestSpaceChange(
    std::string id,
    std::optional<std::string> destination) {
  const auto& state = workspace_.state();
  const auto* space = state.Find(id);
  if (!space || workspace_.IsPrivate() || IsLittleWindow(browser_) ||
      (destination ? *destination == space->profile
                   : state.spaces().size() <= 1))
    return;
  auto stored = state.Serialize();
  if (!stored)
    return;
  auto change = std::make_unique<SpaceChange>();
  change->original = std::move(*stored);
  change->space = *space;
  change->destination = destination;
  change->approved = change->Windows();
  size_t ordinary = 0, open = 0;
  for (const auto& window : change->approved) {
    if (window.workspace.get() == &workspace_)
      ordinary = window.ordinary;
    open += window.pages.size();
  }
  auto decision = base::BindOnce(&WindowController::PrepareSpaceChange,
                                 weak_factory_.GetWeakPtr(), std::move(change));
  if (!destination) {
    Confirm(
        Say("Delete “{space}”?", {{"space", space->name}}),
        ordinary
            ? SayCount("Its {count} tab will be closed, and any that other "
                       "windows have open in it. This cannot be undone.",
                       "Its {count} tabs will be closed, and any that other "
                       "windows have open in it. This cannot be undone.",
                       ordinary)
            : Say("Any tabs that other windows have open in it will be closed. "
                  "This cannot be undone."),
        std::move(decision));
    return;
  }
  if (!state.Owns(id) || open) {
    Confirm(
        Say("Give “{space}” to another profile?", {{"space", space->name}}),
        !state.Owns(id)
            ? Say("The tabs that are open in it will be closed: a page has the "
                  "logins of the profile it was opened in, and cannot change "
                  "profiles. What is pinned stays.")
            : SayCount("Its {count} open tab will be closed: a page has the "
                       "logins of the profile it was opened in, and cannot "
                       "change profiles. What is pinned stays.",
                       "Its {count} open tabs will be closed: a page has the "
                       "logins of the profile it was opened in, and cannot "
                       "change profiles. What is pinned stays.",
                       open),
        std::move(decision));
    return;
  }
  std::move(decision).Run(true);
}

void WindowController::PrepareSpaceChange(std::unique_ptr<SpaceChange> change,
                                          bool accepted) {
  if (!accepted)
    return;
  if (change->original != workspace_.state().Serialize()) {
    Toast(Say("The space changed. Please try again."));
    return;
  }
  if (change->destination && change->destination->empty()) {
    const auto name = change->space.name;
    CreateBrowserProfile(
        name,
        base::BindOnce(
            [](base::WeakPtr<WindowController> self,
               std::unique_ptr<SpaceChange> change, const std::string& key) {
              if (!self)
                return;
              if (key.empty()) {
                self->Toast(Say("The browser could not make a profile"));
                return;
              }
              change->destination = key == "Default" ? "default" : key;
              self->PrepareSpaceChange(std::move(change), true);
            },
            weak_factory_.GetWeakPtr(), std::move(change)));
    return;
  }
  const auto& state = workspace_.state();
  const auto& id = change->space.id;
  const auto& owner = change->destination;
  if (owner && ProfilePathOf(*owner == "default" ? "Default" : *owner).empty())
    return;
  const bool active = workspace_.current() == id;
  const auto* next = state.Neighbour(id, false);
  if (active && (owner || !state.Neighbour(id, true))) {
    // When this is the last space of a profile there must be a window
    // ready to take over before we close anything in this one.
    if (!owner && !next)
      return;
    change->show = owner ? id : next->id;
    const auto profile = owner ? *owner : next->profile;
    const bool receiving = owner.has_value();
    Workspace::PrepareProfile(
        profile, receiving,
        base::BindOnce(&WindowController::ApplySpaceChange,
                       weak_factory_.GetWeakPtr(), std::move(change)));
    return;
  }
  ApplySpaceChange(std::move(change), nullptr);
}

void WindowController::ApplySpaceChange(std::unique_ptr<SpaceChange> change,
                                        BrowserWindowInterface* target) {
  const auto& state = workspace_.state();
  auto* receiving = Workspace::From(target);
  if (!change->show.empty() &&
      (!receiving || IsLittleWindow(target) || receiving->IsPrivate() ||
       (change->destination
            ? receiving->state().profile() != *change->destination
            : !receiving->state().Owns(change->show)))) {
    Toast(Say("The browser could not open that profile"));
    return;
  }
  auto windows = change->Windows();
  if (state.Serialize() != change->original ||
      !std::ranges::all_of(
          windows, [&](const auto& w) { return change->Includes(w); })) {
    Toast(Say("The space changed. Please try again."));
    return;
  }
  auto updated = state.AfterSpaceChange(change->space.id, change->destination);
  if (!updated)
    return;
  const auto* other = state.Neighbour(change->space.id, true);
  const std::string neighbour = other ? other->id : "";
  auto* local = g_browser_process->local_state();
  local->SetString(prefs::kShellState, *updated);
  if (local->GetString(prefs::kShellState) != *updated)
    return;
  if (receiving && receiving->state().Owns(change->show)) {
    receiving->Select(change->show);
    if (target->GetWindow())
      target->GetWindow()->Activate();
  }
  // The initiating window can itself be closed by the last departure.
  for (const auto& window : windows) {
    if (window.workspace)
      window.workspace->FinishDeparture(window.active, neighbour, window.pages);
  }
}

}  // namespace yozora
