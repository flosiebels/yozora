// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/workspace.h"

#include <set>
#include <utility>
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/no_destructor.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_window.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "ui/base/base_window.h"

namespace yozora {
namespace {
std::set<std::string>& ReceivingProfiles() {
  static base::NoDestructor<std::set<std::string>> profiles;
  return *profiles;
}
}  // namespace

// An empty profile receiving its first space needs no second "Personal"
// space. Only defer its initial write while the target window is opening.
bool Workspace::ReceivingSpace(const std::string& profile) {
  return ReceivingProfiles().contains(profile);
}

void Workspace::PrepareProfile(
    std::string profile,
    bool receiving,
    base::OnceCallback<void(BrowserWindowInterface*)> ready) {
  const auto path = ProfilePathOf(profile == "default" ? "Default" : profile);
  if (path.empty() ||
      (receiving && !ReceivingProfiles().insert(profile).second)) {
    std::move(ready).Run(nullptr);
    return;
  }
  base::ScopedClosureRunner guard;
  if (receiving)
    guard.ReplaceClosure(base::BindOnce(
        [](std::string profile) { ReceivingProfiles().erase(profile); },
        profile));
  profiles::SwitchToProfile(
      path, /*always_create=*/false,
      base::BindOnce(
          [](base::ScopedClosureRunner guard,
             base::OnceCallback<void(BrowserWindowInterface*)> ready,
             BrowserWindowInterface* browser) {
            std::move(ready).Run(browser);
          },
          std::move(guard), std::move(ready)));
}

void Workspace::SwitchProfile(const Space& space, std::optional<GURL> url) {
  if (IsPrivate()) {
    return;
  }
  auto path =
      ProfilePathOf(space.profile == "default" ? "Default" : space.profile);
  if (path.empty()) {
    ReportError(
        Say("The profile of that space is gone. Give it another in the space’s "
            "menu."));
    return;
  }
  if (path == browser_->GetProfile()->GetPath())
    return;
  profiles::SwitchToProfile(
      path, /*always_create=*/false,
      base::BindOnce(
          [](base::WeakPtr<Workspace> from, std::string id,
             std::optional<GURL> url, BrowserWindowInterface* browser) {
            if (auto* destination = Workspace::From(browser);
                destination && destination->state().Owns(id)) {
              destination->Select(id, std::move(url));
              if (browser->GetWindow()) {
                browser->GetWindow()->Activate();
              }
            } else if (from) {
              from->ReportError(
                  Say("No window could be opened for that space’s profile"));
            }
          },
          GetWeakPtr(), space.id, std::move(url)));
}

}  // namespace yozora
