// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_FIND_TEXT_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_FIND_TEXT_H_

#include <string>

namespace yozora {

// A Mac has one text that is being looked for, shared by every program: what
// was last searched for in any of them, or picked out with Use Selection for
// Find (Command-E). A find bar starts with it, and says what it searches for.

// That text; empty if there is none.
std::string SharedFindText();

// Makes `text` that text.
void SetSharedFindText(const std::string& text);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_FIND_TEXT_H_
