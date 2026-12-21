// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_APP_ICON_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_APP_ICON_H_

#include <string>

namespace yozora {

// Yozora has several icons to choose from: the same painted disc in other
// colours. The one the app is built with is the first; the others come with
// the browser as pictures, among the files of its own pages, where the
// settings page shows them. Which is chosen is kept with the browser's own
// settings: it is the app's, the same for every profile.
//
// The chosen icon is shown in the Dock while the browser runs. The app's
// file keeps the icon it was built with, so that is what the Dock and the
// Finder show while the browser is not running: changing the file would
// break the seal of its signature.

// The name of the chosen icon; the first one's until another is chosen.
std::string AppIcon();

// Chooses the icon called `name` and shows it. Returns false, and changes
// nothing, for a name that is not one of the icons'.
bool SetAppIcon(const std::string& name);

// Shows the chosen icon in the Dock. Called once the browser has started.
void ShowAppIcon();

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_APP_ICON_H_
