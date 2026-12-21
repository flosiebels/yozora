// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LINKS_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LINKS_H_

class GURL;

namespace yozora {

// Returns true if an active regular window took this external link.
bool TakeOutsideLink(const GURL& url);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LINKS_H_
