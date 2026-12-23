// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PREFS_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PREFS_H_

class PrefRegistrySimple;

namespace user_prefs {
class PrefRegistrySyncable;
}

namespace yozora::prefs {

// What the shell keeps between runs, exactly as it wrote it: the user's
// spaces and the theme, for one. The browser stores it and hands
// it back; what is in it is the shell's business.
// What the shell keeps between runs: the spaces and the sidebar. Kept with
// the browser's own settings, not with a profile's, because every window
// shows the same sidebar whichever profile it belongs to. An earlier Yozora
// kept it with the profile, under the same name; from there it is taken
// over once.
inline constexpr char kShellState[] = "yozora.shell_state";

// The name of the icon chosen for the app: see yozora_app_icon.h. Empty
// until one is chosen.
inline constexpr char kAppIcon[] = "yozora.app_icon";

// Whether the browser looks for newer versions of itself without being
// asked: see yozora_updater.h. On until it is switched off.
inline constexpr char kAutomaticUpdates[] = "yozora.automatic_updates";

// Whether pages may play in Spatial Audio: see yozora_spatial_audio.h. Off
// until it is switched on.
inline constexpr char kSpatialAudio[] = "yozora.spatial_audio";

void RegisterProfilePrefs(user_prefs::PrefRegistrySyncable* registry);
void RegisterLocalStatePrefs(PrefRegistrySimple* registry);

}  // namespace yozora::prefs

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PREFS_H_
