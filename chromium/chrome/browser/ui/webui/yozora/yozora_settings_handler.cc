// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_settings_handler.h"

#include <utility>

#include "base/build_time.h"
#include "base/functional/bind.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/webui/webui_embedding_context.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/browser/ui/webui/yozora/yozora_app_icon.h"
#include "chrome/browser/ui/webui/yozora/yozora_blocker.h"
#include "chrome/browser/ui/webui/yozora/yozora_language.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/browser/ui/webui/yozora/yozora_spatial_audio.h"
#include "chrome/browser/ui/webui/yozora/yozora_updater.h"
#include "chrome/browser/ui/yozora/window_layout.h"
#include "chrome/browser/ui/yozora/workspace.h"
#include "components/language/core/browser/pref_names.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/web_contents.h"
#include "mojo/public/cpp/bindings/callback_helpers.h"

namespace yozora {

SettingsHandler::SettingsHandler(
    content::WebContents* contents,
    mojo::PendingReceiver<mojom::SettingsHandler> receiver)
    : contents_(contents),
      profile_(Profile::FromBrowserContext(contents->GetBrowserContext())),
      receiver_(this, std::move(receiver)) {
  workspace_changes_.Init(g_browser_process->local_state());
  workspace_changes_.Add(
      prefs::kShellState,
      base::BindRepeating(&SettingsHandler::OnWorkspaceChanged,
                          base::Unretained(this)));
}

SettingsHandler::~SettingsHandler() = default;

// static
bool SettingsHandler::HasExperiments(Profile* profile) {
  // Any one experiment is enough for the page. So far this is the only one.
  const bool any = SpatialAudioAvailable();
  return any && !profile->IsOffTheRecord();
}

Workspace* SettingsHandler::GetWorkspace() const {
  // A tab can change windows between reading and applying a setting.
  auto* browser = webui::GetBrowserWindowInterface(contents_);
  if (!browser || browser->GetProfile() != profile_ ||
      profile_->IsOffTheRecord() || WindowController::IsLittleWindow(browser)) {
    return nullptr;
  }
  return Workspace::From(browser);
}

void SettingsHandler::GetSettings(GetSettingsCallback callback) {
  auto settings = mojom::SettingsState::New();
  settings->incognito = profile_->IsOffTheRecord();
  settings->app_icon = AppIcon();
  settings->updates = UpdaterRuns();
  settings->automatic_updates =
      g_browser_process->local_state()->GetBoolean(prefs::kAutomaticUpdates);
  settings->has_spatial_audio = SpatialAudioAvailable();
  settings->spatial_audio =
      g_browser_process->local_state()->GetBoolean(prefs::kSpatialAudio);
  settings->spatial_audio_at_start = SpatialAudioAtStart();
  settings->language = Language();
  settings->languages = Languages();
  settings->language_at_start = g_browser_process->GetApplicationLocale();
#if defined(OFFICIAL_BUILD)
  settings->built = base::GetBuildTime().InMillisecondsFSinceUnixEpoch();
#endif
  if (auto* workspace = GetWorkspace()) {
    const auto& state = workspace->state();
    settings->can_edit_workspace = true;
    settings->theme = workspace->Theme();
    settings->space_id = workspace->current();
    settings->tab_layout = NameOf(state.Layout());
    settings->sidebar_right = state.SidebarRight();
    settings->archive_hours = state.ArchiveHours();
    settings->little_windows =
        state.data()
            .FindBoolByDottedPath("settings.littleWindows")
            .value_or(false);
    for (const auto& space : state.spaces()) {
      settings->spaces.push_back(
          mojom::SpaceInfo::New(space.id, space.name, space.icon));
    }
    if (const auto* routes =
            state.data().FindListByDottedPath("settings.linkRoutes")) {
      for (const auto& route : *routes) {
        if (const auto* rule = route.GetIfDict()) {
          settings->routes.push_back(mojom::Route::New(
              StringOr(*rule, "pattern"), StringOr(*rule, "spaceId")));
        }
      }
    }
    if (const auto* archive = state.data().FindList("archived")) {
      for (const auto& entry : *archive) {
        if (entry.is_dict() &&
            StringOr(entry.GetDict(), "profileId") == state.profile()) {
          ++settings->archived_count;
        }
      }
    }
  }
  std::move(callback).Run(std::move(settings));
}

void SettingsHandler::WaitForChange(WaitForChangeCallback callback) {
  // Mojo requires a response to every call, so respond to a pending one before
  // replacing its callback.
  OnWorkspaceChanged();
  waiting_ = std::move(callback);
}

void SettingsHandler::OnWorkspaceChanged() {
  if (waiting_) {
    std::move(waiting_).Run();
  }
}

void SettingsHandler::SetTheme(const std::string& name,
                               SetThemeCallback callback) {
  auto* workspace = GetWorkspace();
  std::move(callback).Run(workspace && workspace->SetTheme(name));
}

void SettingsHandler::SetLittleWindows(bool on,
                                       SetLittleWindowsCallback callback) {
  auto* workspace = GetWorkspace();
  std::move(callback).Run(workspace && workspace->SetLittleWindows(on));
}

void SettingsHandler::SetTabLayout(const std::string& name,
                                   SetTabLayoutCallback callback) {
  auto* workspace = GetWorkspace();
  const auto layout = TabLayoutNamed(name);
  std::move(callback).Run(workspace && layout && workspace->SetLayout(*layout));
}

void SettingsHandler::SetSidebarRight(bool right,
                                      SetSidebarRightCallback callback) {
  auto* workspace = GetWorkspace();
  std::move(callback).Run(workspace && workspace->SetSidebarRight(right));
}

void SettingsHandler::SetArchiveHours(int32_t hours,
                                      SetArchiveHoursCallback callback) {
  auto* workspace = GetWorkspace();
  std::move(callback).Run(workspace && workspace->SetArchiveHours(hours));
}

void SettingsHandler::SetRoute(const std::string& pattern,
                               const std::string& space_id,
                               SetRouteCallback callback) {
  auto* workspace = GetWorkspace();
  std::move(callback).Run(workspace && workspace->SetRoute(pattern, space_id));
}

void SettingsHandler::SetAppIcon(const std::string& name,
                                 SetAppIconCallback callback) {
  std::move(callback).Run(!profile_->IsOffTheRecord() &&
                          yozora::SetAppIcon(name));
}

void SettingsHandler::SetAutomaticUpdates(
    bool on,
    SetAutomaticUpdatesCallback callback) {
  const bool allowed = !profile_->IsOffTheRecord() && UpdaterRuns();
  if (allowed) {
    g_browser_process->local_state()->SetBoolean(prefs::kAutomaticUpdates, on);
    SetUpdatesAutomatic(on);
  }
  std::move(callback).Run(allowed);
}

void SettingsHandler::SetSpatialAudio(bool on,
                                      SetSpatialAudioCallback callback) {
  const bool allowed = !profile_->IsOffTheRecord() && SpatialAudioAvailable();
  if (allowed) {
    g_browser_process->local_state()->SetBoolean(prefs::kSpatialAudio, on);
  }
  std::move(callback).Run(allowed);
}

void SettingsHandler::SetLanguage(const std::string& locale,
                                  SetLanguageCallback callback) {
  const bool done =
      !profile_->IsOffTheRecord() && yozora::SetLanguage(locale);
  if (done) {
    profile_->GetPrefs()->SetString(language::prefs::kSelectedLanguages,
                                    WebsiteLanguages(locale));
  }
  std::move(callback).Run(done);
}

void SettingsHandler::GetBlockerUpdates(GetBlockerUpdatesCallback callback) {
  if (profile_->IsOffTheRecord()) {
    std::move(callback).Run(false, false);
    return;
  }
  yozora::GetBlockerUpdates(
      profile_, mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                            false, false));
}

void SettingsHandler::SetBlockerUpdates(bool on,
                                        SetBlockerUpdatesCallback callback) {
  if (profile_->IsOffTheRecord()) {
    std::move(callback).Run(false);
    return;
  }
  yozora::SetBlockerUpdates(
      profile_, on,
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback), false));
}

}  // namespace yozora
