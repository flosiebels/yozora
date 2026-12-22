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
#include "chrome/browser/lifetime/application_lifetime_desktop.h"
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
- (void)restartToInstall;
- (void)closingAllBrowsers:(BOOL)closing;
- (base::CallbackListSubscription)observeUpdates:
    (base::RepeatingClosure)callback;
@end

@implementation YozoraUpdater {
  // Sparkle's updater with its own windows. Nil in a build without a feed.
  SPUStandardUpdaterController* __strong _sparkle;
  yozora::BrowserUpdate _update;
  // Installs the update that is ready and starts the browser again. Set for
  // as long as there is one; Sparkle allows it to be asked more than once.
  void (^_install)(void);
  base::CallbackListSubscription _closing;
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
  _closing = chrome::AddClosingAllBrowsersCallback(
      base::BindRepeating(^(bool closing) {
        [[YozoraUpdater shared] closingAllBrowsers:closing];
      }));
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
                    (_install || _sparkle.updater.canCheckForUpdates);
  return update;
}

// Sparkle asks the browser to quit, which may still be refused: by a page
// that wants to stay, or for a download that is not finished.
- (void)restartToInstall {
  if (!_install || _update.stage != UpdateStage::kReady) {
    return;
  }
  _update.stage = UpdateStage::kInstalling;
  _changes.Notify();
  _install();
}

- (void)closingAllBrowsers:(BOOL)closing {
  if (!closing && _install && _update.stage == UpdateStage::kInstalling) {
    _update.stage = UpdateStage::kReady;
    _changes.Notify();
  }
}

- (base::CallbackListSubscription)observeUpdates:
    (base::RepeatingClosure)callback {
  return _changes.Add(std::move(callback));
}

// SPUUpdaterDelegate. Sparkle reports both automatic and manual checks here.
- (void)updater:(SPUUpdater*)updater didFindValidUpdate:(SUAppcastItem*)item {
  _update = {};
  base::TruncateUTF8ToByteSize(
      base::SysNSStringToUTF8(item.displayVersionString), 64,
      &_update.version);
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
  // Saying yes keeps this check open, and `install` works only while it is.
  // Sparkle looks for nothing newer until the browser has been started
  // again, and still installs the update if the browser is simply quit.
  _install = [install copy];
  _update.stage = UpdateStage::kReady;
  _changes.Notify();
  return YES;
}

- (void)updater:(SPUUpdater*)updater
    didFinishUpdateCycleForUpdateCheck:(NSInteger)check
                                 error:(NSError*)error {
  // An update that is ready keeps its check open. One whose check ends was
  // skipped or dismissed, or could not be installed.
  _install = nil;
  if (_update.version.empty()) {
    return;
  }
  _update = {};
  _changes.Notify();
}

- (void)checkForUpdates:(id)sender {
  if (!_install) {
    [_sparkle checkForUpdates:sender];
    return;
  }
  // Sparkle has nothing to show while an update waits to be installed.
  NSAlert* alert = [[NSAlert alloc] init];
  alert.messageText =
      [NSString stringWithFormat:@"Yozora %@ is ready",
                                 base::SysUTF8ToNSString(_update.version)];
  alert.informativeText =
      @"Restart now to install it. It also installs when you quit.";
  [alert addButtonWithTitle:@"Restart"];
  // macOS gives Escape only to a button that says Cancel.
  [alert addButtonWithTitle:@"Later"].keyEquivalent = @"\e";
  if ([alert runModal] == NSAlertFirstButtonReturn) {
    [self restartToInstall];
  }
}

- (BOOL)validateMenuItem:(NSMenuItem*)item {
  return _install ? _update.stage == UpdateStage::kReady
                  : _sparkle && _sparkle.updater.canCheckForUpdates;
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

void RestartToUpdate() {
  [[YozoraUpdater shared] restartToInstall];
}

}  // namespace yozora
