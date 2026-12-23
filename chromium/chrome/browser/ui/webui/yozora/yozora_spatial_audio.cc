// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_spatial_audio.h"

#include <functional>

#include "base/mac/mac_util.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "components/prefs/pref_service.h"
#include "media/base/media_switches.h"

namespace yozora {

namespace {
bool g_on_at_start = false;
}  // namespace

bool SpatialAudioAvailable() {
  return base::mac::MacOSMajorVersion() >= 27;
}

void AddSpatialAudioFeature(
    const PrefService& local_state,
    std::vector<base::FeatureList::FeatureOverrideInfo>& features) {
  g_on_at_start = local_state.GetBoolean(prefs::kSpatialAudio);
  if (g_on_at_start && SpatialAudioAvailable()) {
    features.emplace_back(std::cref(media::kMacAVFoundationPlayback),
                          base::FeatureList::OVERRIDE_ENABLE_FEATURE);
  }
}

bool SpatialAudioAtStart() {
  return g_on_at_start;
}

}  // namespace yozora
