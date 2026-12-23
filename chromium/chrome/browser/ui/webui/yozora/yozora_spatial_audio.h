// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SPATIAL_AUDIO_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SPATIAL_AUDIO_H_

#include <vector>

#include "base/feature_list.h"

class PrefService;

// Spatial Audio for what pages play, on AirPods that can do it. Chromium has
// it behind a feature that is off, MacAVFoundationPlayback. Features are fixed
// for as long as the browser runs, so the setting counts from the next start.
namespace yozora {

// Whether this Mac's system can do it. The feature does nothing before
// macOS 27.
bool SpatialAudioAvailable();

// Adds the feature to `features`, those this run is to start with, if the
// setting is on. Called once, before the browser's features are fixed.
void AddSpatialAudioFeature(
    const PrefService& local_state,
    std::vector<base::FeatureList::FeatureOverrideInfo>& features);

// Whether the setting was on when the browser started.
bool SpatialAudioAtStart();

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SPATIAL_AUDIO_H_
