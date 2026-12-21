// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_BLOCKER_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_BLOCKER_H_

#include <string>

#include "base/functional/callback_forward.h"

namespace content {
class BrowserContext;
class WebContents;
}  // namespace content

namespace yozora {

// The content blocker that comes with the browser is uBlock Origin, an
// extension like any other, with its own list of sites it leaves alone
// ("trusted sites") and its own window for changing it. A Yozora window
// shows whether a page is being filtered and lets that be switched from its
// address field, so the browser has to ask the extension, and tell it.
//
// uBlock Origin has no interface for other programs. What it shows on its
// button is the browser's to read, and it writes there whether it is at
// work on a tab's page; and the browser can run a script in the extension's
// own background page, where its switch is. Both are tied to how this
// version of uBlock Origin is written, and are looked at again whenever the
// version the build fetches changes (ublock_version in yozora/build.sh);
// yozora/check.mjs tries the switch.

// Whether the blocker is at work on a tab's page, going by what it wrote as
// the title of its button for that tab: it ends the title with "(off)" for
// a page of a site it leaves alone.
bool BlockerIsOnFor(const std::string& button_title);

// The site the blocker is switched for, for the page `tab` shows: the name
// the page's address is registered under ("example.com" for a page of
// "www.example.com", "someone.github.io" for a page there), so that a
// site's "www" and its other parts go together and one site's switch does
// not reach another's pages. A machine named by number, or by a name of the
// local network, is its own site.
//
// Empty where nothing can be switched: a page that is not of the web; an
// address whose whole name is an ending that others register under ("com",
// "co.uk"), since leaving that alone would leave every site under it alone;
// and any page of a private window, because the blocker keeps its list of
// sites on disk and a private window leaves nothing there.
std::string BlockerSiteOf(content::WebContents* tab);

// Has the blocker filter `site`, or leave it alone, as its own switch does:
// for that site, from now on. `site` has to be the site of the page `tab`
// shows at this moment (see BlockerSiteOf): the user chose it for a page
// they were looking at, and a page that has gone elsewhere since is not
// that page. When the blocker has done it, the page is loaded again, to be
// shown as it then is. `done` is run with whether it was done.
// Whether the blocker fetches newer lists of what to block by itself, about
// once a day, from the servers of those lists: its own setting. `done` is
// run with whether the blocker could be asked (it is not running in the
// first moments after a start), and with the answer.
void GetBlockerUpdates(content::BrowserContext* context,
                       base::OnceCallback<void(bool known, bool on)> done);

// Switches that setting, as the blocker's own settings page does. `done` is
// run with whether it was done.
void SetBlockerUpdates(content::BrowserContext* context,
                       bool on,
                       base::OnceCallback<void(bool)> done);

void SetBlockerOn(content::WebContents* tab,
                  const std::string& site,
                  bool on,
                  base::OnceCallback<void(bool)> done);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_BLOCKER_H_
