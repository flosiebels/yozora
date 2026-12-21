// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#import "chrome/browser/ui/webui/yozora/yozora_updater.h"

#import <AppKit/AppKit.h>

#include "base/apple/bundle_locations.h"
#include "base/command_line.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/common/chrome_switches.h"
#include "components/prefs/pref_service.h"

// What is used of Sparkle. It is declared here and not taken from Sparkle's
// headers because Sparkle is loaded while the browser runs, and only into
// the browser's main process: nothing of it is linked. The names and types
// are those of SPUUpdater.h and SPUStandardUpdaterController.h.
@interface SPUUpdater : NSObject
@property(nonatomic) BOOL automaticallyChecksForUpdates;
@property(nonatomic, readonly) BOOL canCheckForUpdates;
- (void)checkForUpdatesInBackground;
@end

@interface SPUStandardUpdaterController : NSObject
- (instancetype)initWithStartingUpdater:(BOOL)startUpdater
                        updaterDelegate:(id)updaterDelegate
                     userDriverDelegate:(id)userDriverDelegate;
- (void)startUpdater;
@property(nonatomic, readonly) SPUUpdater* updater;
- (void)checkForUpdates:(id)sender;
@end

@interface YozoraUpdater ()
- (void)startAutomatic:(BOOL)automatic;
- (void)setAutomatic:(BOOL)automatic;
- (BOOL)runs;
@end

@implementation YozoraUpdater {
  // Sparkle's updater with its own windows. Nil in a build without a feed.
  SPUStandardUpdaterController* __strong _sparkle;
}

+ (YozoraUpdater*)shared {
  static YozoraUpdater* shared = [[YozoraUpdater alloc] init];
  return shared;
}

- (void)startAutomatic:(BOOL)automatic {
  if (_sparkle) {
    return;
  }
  NSBundle* app = base::apple::OuterBundle();
  if (![app objectForInfoDictionaryKey:@"SUFeedURL"]) {
    return;
  }
  NSString* path = [app.privateFrameworksPath
      stringByAppendingPathComponent:@"Sparkle.framework"];
  if (![[NSBundle bundleWithPath:path] load]) {
    return;
  }
  Class sparkle = NSClassFromString(@"SPUStandardUpdaterController");
  _sparkle = [[sparkle alloc] initWithStartingUpdater:NO
                                      updaterDelegate:nil
                                   userDriverDelegate:nil];
  _sparkle.updater.automaticallyChecksForUpdates = automatic;
  [_sparkle startUpdater];
  // Sparkle by itself looks an hour after it last looked, which need not be
  // now: a browser that is started again within the hour would not ask.
  if (automatic) {
    [_sparkle.updater checkForUpdatesInBackground];
  }
}

- (void)setAutomatic:(BOOL)automatic {
  _sparkle.updater.automaticallyChecksForUpdates = automatic;
}

- (BOOL)runs {
  return _sparkle != nil;
}

- (void)checkForUpdates:(id)sender {
  [_sparkle checkForUpdates:sender];
}

- (BOOL)validateMenuItem:(NSMenuItem*)item {
  return _sparkle && _sparkle.updater.canCheckForUpdates;
}

@end

namespace yozora {

void StartUpdater() {
  // A test profile has its own Chromium preferences but Sparkle uses the
  // application's shared defaults. Keep offline checks of the signed bundle
  // from changing those defaults or starting a background update.
  if (base::CommandLine::ForCurrentProcess()->HasSwitch(
          switches::kDisableBackgroundNetworking)) {
    return;
  }
  [[YozoraUpdater shared]
      startAutomatic:g_browser_process->local_state()->GetBoolean(
                         prefs::kAutomaticUpdates)];
}

void SetUpdatesAutomatic(bool automatic) {
  [[YozoraUpdater shared] setAutomatic:automatic];
}

bool UpdaterRuns() {
  return [[YozoraUpdater shared] runs];
}

}  // namespace yozora
