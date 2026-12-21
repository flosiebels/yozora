// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PROFILES_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PROFILES_H_

#include <string>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/callback_forward.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell.mojom.h"

class Profile;

namespace yozora {

// The browser's profiles, as the shell is told of them. A space of Yozora's
// can belong to one: its tabs are then opened in a window of that profile,
// with that profile's logins, history, saved passwords and extensions.

// What the shell knows `profile` by: the name of its folder among the
// browser's data ("Default", "Profile 1"), which stays the same for as long
// as the profile exists. For a private window, that of the profile it was
// opened from.
std::string ProfileKey(Profile* profile);

// The folder of the profile the shell knows as `key`. Empty if there is no
// such profile, or it is not one a person uses.
base::FilePath ProfilePathOf(const std::string& key);

// The profiles a person can use, by name.
std::vector<mojom::BrowserProfilePtr> BrowserProfiles();

// Makes a profile called `name` (a name is chosen if that is empty) and
// answers with its key: empty if the browser would not make one.
void CreateBrowserProfile(const std::string& name,
                          base::OnceCallback<void(const std::string&)> done);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PROFILES_H_
