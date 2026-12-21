// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/workspace.h"

#include <utility>
#include "base/functional/bind.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_window.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "ui/base/base_window.h"

namespace yozora {

void Workspace::SwitchProfile(const Space& space, std::optional<GURL> url) {
  if (IsPrivate()) {
    return;
  }
  auto path =
      ProfilePathOf(space.profile == "default" ? "Default" : space.profile);
  if (path.empty() || path == browser_->GetProfile()->GetPath()) {
    return;
  }
  profiles::SwitchToProfile(
      path, /*always_create=*/false,
      base::BindOnce(
          [](std::string id, std::optional<GURL> url,
             BrowserWindowInterface* browser) {
            if (auto* destination = Workspace::From(browser);
                destination && destination->state().Owns(id)) {
              destination->Select(id, std::move(url));
              if (browser->GetWindow()) {
                browser->GetWindow()->Activate();
              }
            }
          },
          space.id, std::move(url)));
}

}  // namespace yozora
