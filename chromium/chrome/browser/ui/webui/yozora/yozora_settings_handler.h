// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SETTINGS_HANDLER_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SETTINGS_HANDLER_H_

#include <cstdint>
#include <string>

#include "base/memory/raw_ptr.h"
#include "chrome/browser/ui/webui/yozora/yozora_page.mojom.h"
#include "components/prefs/pref_change_registrar.h"
#include "mojo/public/cpp/bindings/receiver.h"

class Profile;
namespace content {
class WebContents;
}

namespace yozora {
class Workspace;

// Only Yozora's additional settings. Chromium preferences are still handled
// by settingsPrivate, including its policy and extension controls.
class SettingsHandler final : public mojom::SettingsHandler {
 public:
  SettingsHandler(content::WebContents* contents,
                  mojo::PendingReceiver<mojom::SettingsHandler> receiver);
  ~SettingsHandler() override;

  // Whether Settings has an Experimental page in this profile: only while there
  // is something on it that this Mac can do.
  static bool HasExperiments(Profile* profile);

  void GetSettings(GetSettingsCallback callback) override;
  void WaitForChange(WaitForChangeCallback callback) override;
  void SetTheme(const std::string& name, SetThemeCallback callback) override;
  void SetLittleWindows(bool on, SetLittleWindowsCallback callback) override;
  void SetTabLayout(const std::string& name,
                    SetTabLayoutCallback callback) override;
  void SetSidebarRight(bool right, SetSidebarRightCallback callback) override;
  void SetArchiveHours(int32_t hours,
                       SetArchiveHoursCallback callback) override;
  void SetRoute(const std::string& pattern,
                const std::string& space_id,
                SetRouteCallback callback) override;
  void SetAppIcon(const std::string& name,
                  SetAppIconCallback callback) override;
  void SetAutomaticUpdates(bool on,
                           SetAutomaticUpdatesCallback callback) override;
  void SetSpatialAudio(bool on, SetSpatialAudioCallback callback) override;
  void SetLanguage(const std::string& locale,
                   SetLanguageCallback callback) override;
  void GetBlockerUpdates(GetBlockerUpdatesCallback callback) override;
  void SetBlockerUpdates(bool on, SetBlockerUpdatesCallback callback) override;

 private:
  Workspace* GetWorkspace() const;
  void OnWorkspaceChanged();
  const raw_ptr<content::WebContents> contents_;
  const raw_ptr<Profile> profile_;
  PrefChangeRegistrar workspace_changes_;
  // Declared before `receiver_`, so that the receiver is destroyed first. Mojo
  // does not allow a pending callback to be dropped while it is connected.
  WaitForChangeCallback waiting_;
  mojo::Receiver<mojom::SettingsHandler> receiver_;
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SETTINGS_HANDLER_H_
