// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LANGUAGE_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LANGUAGE_H_

#include <string>
#include <vector>

namespace yozora {

// The language of the menus. macOS picks it when the app starts, from the
// languages of the Mac or, if there are any, from those set for this app
// alone, which System Settings shows as well. A change counts from the next
// start.

// The language the browser will have when it starts next.
std::string Language();

// Every language there is to choose from, each once.
const std::vector<std::string>& Languages();

// The languages to ask websites for along with one for the menus, in the form
// of an Accept-Language preference.
std::string WebsiteLanguages(const std::string& locale);

// Chooses a language. Returns false, and changes nothing, for one that the
// browser does not come with.
bool SetLanguage(const std::string& locale);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LANGUAGE_H_
