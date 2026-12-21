// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LINKS_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LINKS_H_

class GURL;

namespace yozora {

// Hands a link that was opened from another program to the shell of the
// ordinary window last in use, for it to open where it belongs: in the space
// its site was given, or in a little window. A link that comes before that
// shell is ready (the browser was started by it, or its window is still
// opening) is kept for the shell to ask for, and opened by the browser as a
// tab if none has asked after a quarter of a minute. Returns whether the
// link was taken or kept; if not, the browser opens it as it would.
//
// By itself, so that the code the system hands links to can ask without
// knowing anything else of the shell.
bool TakeOutsideLink(const GURL& url);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LINKS_H_
