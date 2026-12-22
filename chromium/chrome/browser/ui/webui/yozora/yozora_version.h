// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_VERSION_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_VERSION_H_

#include <string>

// A build has two versions, and says both. Chromium's is that of the source
// the browser is built from, and is compiled into it: it is what websites
// are told, and what says which security fixes the build has. Yozora's own,
// as "0.1.0", is given to the app when it is packaged (yozora/package.sh),
// and is what a newer release is newer than. A build that was not packaged
// has only Chromium's.

namespace yozora {

// Yozora's own version. Empty in a build that was not packaged.
std::string PackagedVersion();

// What is shown where the browser says its version: both, as
// "0.1.0 (Chromium 156.0.8078.79)". In a build that was not packaged,
// Chromium's alone, as Chromium shows it.
std::string VersionForDisplay();

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_VERSION_H_
