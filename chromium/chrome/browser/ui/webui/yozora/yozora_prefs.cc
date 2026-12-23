// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"

#include <string>

#include "components/pref_registry/pref_registry_syncable.h"
#include "components/prefs/pref_registry_simple.h"

namespace yozora::prefs {

void RegisterProfilePrefs(user_prefs::PrefRegistrySyncable* registry) {
  registry->RegisterStringPref(kShellState, std::string());
}

void RegisterLocalStatePrefs(PrefRegistrySimple* registry) {
  registry->RegisterStringPref(kShellState, std::string());
  registry->RegisterStringPref(kAppIcon, std::string());
  registry->RegisterBooleanPref(kAutomaticUpdates, true);
  registry->RegisterBooleanPref(kSpatialAudio, false);
}

}  // namespace yozora::prefs
