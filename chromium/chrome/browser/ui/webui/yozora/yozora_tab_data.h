// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_TAB_DATA_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_TAB_DATA_H_

#include <map>
#include <string>

namespace content {
class WebContents;
}

namespace yozora {

// What Yozora keeps about a tab that the browser knows nothing of: the space
// it is in, for one. It is text the shell writes and reads back; the browser
// keeps it with the tab, so that it is still there after a restart, and when
// a closed tab is opened again.

// The name it goes by among the extra things a session keeps about a tab.
inline constexpr char kTabDataKey[] = "yozora_tab";

// What is kept about the tab in `contents`; empty when nothing is.
const std::string& GetTabData(content::WebContents* contents);

// Keeps `data` about the tab in `contents`, for as long as the tab lives.
// Whoever calls this sees to it that the session hears of it too.
void SetTabData(content::WebContents* contents, const std::string& data);

// Adds what is kept about the tab in `contents`, if anything, to the extra
// things written down about a tab that is being closed.
void PopulateTabExtraData(content::WebContents* contents,
                          std::map<std::string, std::string>* extra_data);

// Gives a tab that is being brought back what was kept about it.
void RestoreTabDataFromExtraData(
    content::WebContents* contents,
    const std::map<std::string, std::string>& extra_data);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_TAB_DATA_H_
