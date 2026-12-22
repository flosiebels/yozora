// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_UPDATER_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_UPDATER_H_

#include "base/callback_list.h"
#include "chrome/browser/ui/yozora/browser_update.h"

// Keeping the browser up to date. The work is done by Sparkle, a framework
// that yozora/package.sh puts into the app: it asks the feed the app names
// whether there is a newer version, fetches it, checks that it was signed
// with Yozora's key, and puts it in the app's place when the browser quits.
// A build that was not packaged names no feed, and nothing here does
// anything in it.

namespace yozora {

// Looks for a newer version now and then every hour, unless the user has
// switched that off. Called once, when the browser has started.
void StartUpdater();

// The switch in the settings was turned.
void SetUpdatesAutomatic(bool automatic);

// Whether this build keeps itself up to date: it names a feed, and Sparkle
// is there and was started.
bool UpdaterRuns();

// Reading or observing the current offer never starts a check.
BrowserUpdate AvailableUpdate();
base::CallbackListSubscription ObserveUpdates(base::RepeatingClosure callback);

// What a click on the card asks for. Each does something only at the stage
// it belongs to: a card can change under the pointer. The first looks for an
// update again, the second downloads the one that was found.
void CheckForUpdate();
void InstallAvailableUpdate();

// Installs the update that is ready and starts the browser again. Does
// nothing if none is. The browser can still be kept open: see
// BrowserUpdate::Stage::kReady, which it then goes back to.
void RestartToUpdate();

}  // namespace yozora

#ifdef __OBJC__

#import <Foundation/Foundation.h>

// What "Check for Updates..." in the app's menu is sent to.
@interface YozoraUpdater : NSObject
+ (YozoraUpdater*)shared;
- (void)checkForUpdates:(id)sender;
@end

#endif  // __OBJC__

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_UPDATER_H_
