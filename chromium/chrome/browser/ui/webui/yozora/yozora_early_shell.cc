// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_early_shell.h"

#include <memory>
#include <string>
#include <utility>

#include "base/command_line.h"
#include "base/functional/bind.h"
#include "base/functional/callback.h"
#include "base/no_destructor.h"
#include "base/process/kill.h"
#include "base/run_loop.h"
#include "base/scoped_observation.h"
#include "base/time/time.h"
#include "base/timer/timer.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_observer.h"
#include "chrome/common/chrome_switches.h"
#include "chrome/common/webui_url_constants.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/site_instance.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/common/referrer.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/base/page_transition_types.h"
#include "url/gurl.h"

namespace yozora {

namespace {

std::unique_ptr<content::WebContents> LoadShell(Profile* profile,
                                                bool in_waiting) {
  const GURL url(chrome::kChromeUIYozoraShellURL);
  auto page = content::WebContents::Create(content::WebContents::CreateParams(
      profile, content::SiteInstance::CreateForURL(profile, url)));
  // The page marks the parts of itself that move the window (app-region).
  page->SetSupportsDraggableRegions(true);
  // The window's ground shows through wherever the shell draws nothing, and
  // through what it draws thinly: the shell tints it, it does not cover it.
  page->SetPageBaseBackgroundColor(SK_ColorTRANSPARENT);
  if (in_waiting) {
    ShellInWaiting::CreateForWebContents(page.get());
  }
  page->GetController().LoadURL(url, content::Referrer(),
                                ui::PAGE_TRANSITION_AUTO_TOPLEVEL,
                                /*extra_headers=*/std::string());
  return page;
}

// Holds the page until its window is made.
class EarlyShell final : public ProfileObserver,
                         public content::WebContentsObserver {
 public:
  void Load(Profile* profile) {
    page_ = LoadShell(profile, /*in_waiting=*/true);
    Observe(page_.get());
    profile_.Observe(profile);
    untaken_.Start(FROM_HERE, base::Seconds(10),
                   base::BindOnce(&EarlyShell::Drop, base::Unretained(this)));
  }

  void SendAhead(Profile* profile) {
    if (!profile_.IsObservingSource(profile) || sent_ || sending_) {
      return;
    }
    base::RunLoop loop(base::RunLoop::Type::kNestableTasksAllowed);
    base::OneShotTimer limit;
    limit.Start(FROM_HERE, base::Milliseconds(50), loop.QuitClosure());
    sending_ = loop.QuitClosure();
    loop.Run();
    sending_.Reset();
  }

  std::unique_ptr<content::WebContents> Take(Profile* profile) {
    if (!profile_.IsObservingSource(profile) || page_->IsCrashed()) {
      return nullptr;
    }
    std::unique_ptr<content::WebContents> page = std::move(page_);
    Drop();
    return page;
  }

 private:
  void Drop() {
    untaken_.Stop();
    profile_.Reset();
    Observe(nullptr);
    page_.reset();
    StopSending();
  }

  void StopSending() {
    if (sending_) {
      std::move(sending_).Run();
    }
  }

  // ProfileObserver:
  void OnProfileWillBeDestroyed(Profile* profile) override { Drop(); }

  // content::WebContentsObserver:
  void ReadyToCommitNavigation(content::NavigationHandle* handle) override {
    // It is sent off in this same task.
    sent_ = true;
    StopSending();
  }
  void PrimaryMainFrameRenderProcessGone(
      base::TerminationStatus status) override {
    StopSending();
  }

  // There exactly as long as `profile_` is observed.
  std::unique_ptr<content::WebContents> page_;
  // Whether the page is on its way to the process that draws it, and what ends
  // the wait for that.
  bool sent_ = false;
  base::OnceClosure sending_;
  base::ScopedObservation<Profile, ProfileObserver> profile_{this};
  base::OneShotTimer untaken_;
};

EarlyShell& Early() {
  static base::NoDestructor<EarlyShell> early;
  return *early;
}

}  // namespace

void LoadShellEarly(Profile* profile) {
  // Not where the browser is started for something else than a window of this
  // profile.
  const base::CommandLine& command_line =
      *base::CommandLine::ForCurrentProcess();
  if (!profile || !profile->IsRegularProfile() ||
      command_line.HasSwitch(switches::kNoStartupWindow) ||
      command_line.HasSwitch(switches::kIncognito) ||
      command_line.HasSwitch(switches::kApp) ||
      command_line.HasSwitch(switches::kAppId)) {
    return;
  }
  Early().Load(profile);
}

void SendShellAhead(Profile* profile) {
  Early().SendAhead(profile);
}

std::unique_ptr<content::WebContents> TakeShell(Profile* profile) {
  std::unique_ptr<content::WebContents> early = Early().Take(profile);
  return early ? std::move(early) : LoadShell(profile, /*in_waiting=*/false);
}

ShellInWaiting::ShellInWaiting(content::WebContents* page)
    : WebContentsUserData(*page) {}

ShellInWaiting::~ShellInWaiting() = default;

WEB_CONTENTS_USER_DATA_KEY_IMPL(ShellInWaiting);

}  // namespace yozora
