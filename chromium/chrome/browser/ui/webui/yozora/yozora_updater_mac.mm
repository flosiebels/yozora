// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#import "chrome/browser/ui/webui/yozora/yozora_updater.h"

#import <AppKit/AppKit.h>

#include <utility>

#include "base/apple/bundle_locations.h"
#include "base/command_line.h"
#include "base/strings/string_util.h"
#include "base/strings/sys_string_conversions.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/common/chrome_switches.h"
#include "components/prefs/pref_service.h"

using UpdateStage = yozora::BrowserUpdate::Stage;

// What is used of Sparkle. It is declared here and not taken from Sparkle's
// headers because Sparkle is loaded while the browser runs, and only into
// the browser's main process: nothing of it is linked. The names and types
// are those of Sparkle's updater, controller and appcast item.
@interface SUAppcastItem : NSObject
@property(nonatomic, readonly) NSString* displayVersionString;
@property(nonatomic, readonly) uint64_t contentLength;
@end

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
- (yozora::BrowserUpdate)availableUpdate;
- (base::CallbackListSubscription)observeUpdates:
    (base::RepeatingClosure)callback;
@end

@implementation YozoraUpdater {
  // Sparkle's updater with its own windows. Nil in a build without a feed.
  SPUStandardUpdaterController* __strong _sparkle;
  yozora::BrowserUpdate _update;
  BOOL _scheduledOnQuit;
  base::RepeatingClosureList _changes;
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
                                      updaterDelegate:self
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

- (yozora::BrowserUpdate)availableUpdate {
  auto update = _update;
  update.can_show = !update.version.empty() &&
                    update.stage != UpdateStage::kInstalling &&
                    _sparkle.updater.canCheckForUpdates;
  return update;
}

- (base::CallbackListSubscription)observeUpdates:
    (base::RepeatingClosure)callback {
  return _changes.Add(std::move(callback));
}

// SPUUpdaterDelegate. Sparkle reports both automatic and manual checks here.
- (void)updater:(SPUUpdater*)updater didFindValidUpdate:(SUAppcastItem*)item {
  std::string version;
  base::TruncateUTF8ToByteSize(
      base::SysNSStringToUTF8(item.displayVersionString), 64, &version);
  // Reviewing a staged update reports the same release a second time.
  // Keep the ready state until the user makes a choice in Sparkle.
  if (_update.stage != UpdateStage::kReady || _update.version != version) {
    _update = {.version = std::move(version)};
  }
  _changes.Notify();
}

// For silent downloads Sparkle reports the archive size and stage changes,
// but no bytes received. The sidebar animates between these callbacks.
- (void)updater:(SPUUpdater*)updater
    willDownloadUpdate:(SUAppcastItem*)item
           withRequest:(NSMutableURLRequest*)request {
  _update.stage = UpdateStage::kDownloading;
  _update.download_size.clear();
  const uint64_t size = item.contentLength;
  if (size > 0 && size <= INT64_MAX) {
    _update.download_size = base::SysNSStringToUTF8([NSByteCountFormatter
        stringFromByteCount:static_cast<int64_t>(size)
                 countStyle:NSByteCountFormatterCountStyleFile]);
  }
  _changes.Notify();
}

// Sparkle can also resume from an archive it downloaded earlier.
- (void)updater:(SPUUpdater*)updater willExtractUpdate:(SUAppcastItem*)item {
  _update.stage = UpdateStage::kUnpacking;
  _update.download_size.clear();
  _changes.Notify();
}

- (void)updater:(SPUUpdater*)updater didExtractUpdate:(SUAppcastItem*)item {
  _update.stage = UpdateStage::kPreparing;
  _changes.Notify();
}

- (void)updater:(SPUUpdater*)updater willInstallUpdate:(SUAppcastItem*)item {
  _update.stage = UpdateStage::kInstalling;
  _changes.Notify();
}

- (BOOL)updater:(SPUUpdater*)updater
       willInstallUpdateOnQuit:(SUAppcastItem*)item
    immediateInstallationBlock:(void (^)(void))install {
  _scheduledOnQuit = YES;
  // Leave the scheduler and installation in Sparkle's hands.
  return NO;
}

- (void)updater:(SPUUpdater*)updater
    didFinishUpdateCycleForUpdateCheck:(NSInteger)check
                                 error:(NSError*)error {
  const bool scheduled = std::exchange(_scheduledOnQuit, NO);
  if (_update.version.empty()) {
    return;
  }
  // Only a successful silent download outlives its check. At this point
  // Sparkle can present it again. A skipped or dismissed offer goes away.
  if (scheduled && !error) {
    _update.stage = UpdateStage::kReady;
  } else {
    _update = {};
  }
  _changes.Notify();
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

BrowserUpdate AvailableUpdate() {
  return [[YozoraUpdater shared] availableUpdate];
}

base::CallbackListSubscription ObserveUpdates(base::RepeatingClosure callback) {
  return [[YozoraUpdater shared] observeUpdates:std::move(callback)];
}

void ShowAvailableUpdate() {
  if (AvailableUpdate().can_show) {
    [[YozoraUpdater shared] checkForUpdates:nil];
  }
}

}  // namespace yozora
