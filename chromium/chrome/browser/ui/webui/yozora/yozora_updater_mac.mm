// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#import "chrome/browser/ui/webui/yozora/yozora_updater.h"

#import <AppKit/AppKit.h>

#include <utility>

#include "base/apple/bundle_locations.h"
#include "base/command_line.h"
#include "base/logging.h"
#include "base/strings/string_util.h"
#include "base/strings/sys_string_conversions.h"
#include "base/timer/timer.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/lifetime/application_lifetime_desktop.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/browser/ui/webui/yozora/yozora_version.h"
#include "chrome/common/chrome_switches.h"
#include "components/prefs/pref_service.h"

using UpdateStage = yozora::BrowserUpdate::Stage;

// What is used of Sparkle. It is declared here and not taken from Sparkle's
// headers because Sparkle is loaded while the browser runs, and only into
// the browser's main process: nothing of it is linked. The names, types and
// numbers are those of Sparkle's updater, appcast item and errors.
@interface SUAppcastItem : NSObject
@property(nonatomic, readonly) NSString* displayVersionString;
@property(nonatomic, readonly) uint64_t contentLength;
@property(nonatomic, readonly) BOOL informationOnlyUpdate;
@end

@interface SPUUserUpdateState : NSObject
@property(nonatomic, readonly) NSInteger stage;
@end

@interface SUUpdatePermissionResponse : NSObject
- (instancetype)initWithAutomaticUpdateChecks:(BOOL)automaticUpdateChecks
                            sendSystemProfile:(BOOL)sendSystemProfile;
@end

@interface SPUUpdater : NSObject
- (instancetype)initWithHostBundle:(NSBundle*)hostBundle
                 applicationBundle:(NSBundle*)applicationBundle
                        userDriver:(id)userDriver
                          delegate:(id)delegate;
- (BOOL)startUpdater:(NSError**)error;
@property(nonatomic) BOOL automaticallyChecksForUpdates;
@property(nonatomic) BOOL automaticallyDownloadsUpdates;
@property(nonatomic, readonly) BOOL sessionInProgress;
- (void)checkForUpdatesInBackground;
- (void)checkForUpdateInformation;
@end

namespace {

constexpr NSInteger kChooseInstall = 1;
constexpr NSInteger kChooseDismiss = 2;
constexpr NSInteger kAlreadyInstalling = 2;
constexpr NSInteger kCheckInformation = 2;
constexpr NSInteger kNoUpdateError = 1001;
constexpr NSInteger kCanceledError = 4007;
constexpr NSInteger kAuthorizeLaterError = 4008;

// How long the card says how a check went before it leaves.
constexpr base::TimeDelta kCurrentStays = base::Seconds(6);
constexpr base::TimeDelta kFailedStays = base::Seconds(30);

}  // namespace

@interface YozoraUpdater ()
- (void)startAutomatic:(BOOL)automatic;
- (void)setAutomatic:(BOOL)automatic;
- (BOOL)runs;
- (yozora::BrowserUpdate)availableUpdate;
- (void)check;
- (void)installAvailable;
- (void)restartToInstall;
- (void)closingAllBrowsers:(BOOL)closing;
- (base::CallbackListSubscription)observeUpdates:
    (base::RepeatingClosure)callback;
@end

// Sparkle opens no window of its own: the card in the sidebar is all there
// is to see of an update. For that this is Sparkle's "user driver" as well as
// its delegate, and checks are always Sparkle's silent ones. After any other
// check its installer shows a window while it replaces the browser.
@implementation YozoraUpdater {
  // Nil in a build without a feed.
  SPUUpdater* __strong _sparkle;
  yozora::BrowserUpdate _update;
  BOOL _automatic;
  // Someone is waiting to hear how the check under way ends.
  BOOL _asked;
  // The check under way may download, though updates are not automatic.
  BOOL _wanted;
  // Sparkle's question whether to install what it found. It asks only when it
  // cannot go on silently, as when the app belongs to another user.
  void (^_reply)(NSInteger);
  // Installs the update that is ready and starts the browser again. Set for
  // as long as there is one; Sparkle allows it to be asked more than once.
  void (^_install)(void);
  base::OneShotTimer _expiry;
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
  _automatic = automatic;
  _sparkle = [[NSClassFromString(@"SPUUpdater") alloc]
      initWithHostBundle:app
       applicationBundle:app
              userDriver:self
                delegate:self];
  // Sparkle downloads silently only while it also looks by itself. The
  // switch in the settings is kept in updater:mayPerformUpdateCheck:error:.
  _sparkle.automaticallyChecksForUpdates = YES;
  _sparkle.automaticallyDownloadsUpdates = YES;
  NSError* error = nil;
  if (![_sparkle startUpdater:&error]) {
    LOG(ERROR) << "Updates are off: "
               << base::SysNSStringToUTF8(error.localizedDescription);
    _sparkle = nil;
    return;
  }
  _closing = chrome::AddClosingAllBrowsersCallback(
      base::BindRepeating(^(bool closing) {
        [[YozoraUpdater shared] closingAllBrowsers:closing];
      }));
  // Sparkle by itself looks an hour after it last looked, which need not be
  // now: a browser that is started again within the hour would not ask.
  if (automatic) {
    [_sparkle checkForUpdatesInBackground];
  }
}

- (void)setAutomatic:(BOOL)automatic {
  _automatic = automatic;
}

- (BOOL)runs {
  return _sparkle != nil;
}

- (yozora::BrowserUpdate)availableUpdate {
  auto update = _update;
  update.can_act =
      update.stage == UpdateStage::kFailed ||
      (update.stage == UpdateStage::kReady && _install) ||
      (update.stage == UpdateStage::kAvailable &&
       (_reply || !_sparkle.sessionInProgress));
  return update;
}

- (void)show:(UpdateStage)stage {
  _expiry.Stop();
  _update.stage = stage;
  _changes.Notify();
}

- (void)clear {
  _update = {};
  [self show:UpdateStage::kNone];
}

- (void)clearAfter:(base::TimeDelta)delay {
  _expiry.Start(FROM_HERE, delay, base::BindOnce(^{
                  [[YozoraUpdater shared] clear];
                }));
}

- (void)check {
  if (!_sparkle || (_update.stage != UpdateStage::kNone &&
                    _update.stage != UpdateStage::kCurrent &&
                    _update.stage != UpdateStage::kFailed)) {
    return;
  }
  _asked = YES;
  _update = {};
  [self show:UpdateStage::kChecking];
  // A check that Sparkle began by itself will do.
  if (_sparkle.sessionInProgress) {
    return;
  }
  if (_automatic) {
    [_sparkle checkForUpdatesInBackground];
  } else {
    [_sparkle checkForUpdateInformation];
  }
}

- (void)installAvailable {
  if (_update.stage != UpdateStage::kAvailable) {
    return;
  }
  if (_reply) {
    _asked = YES;
    [self show:UpdateStage::kDownloading];
    std::exchange(_reply, nil)(kChooseInstall);
  } else if (!_sparkle.sessionInProgress) {
    _asked = _wanted = YES;
    [self show:UpdateStage::kDownloading];
    [_sparkle checkForUpdatesInBackground];
  }
}

// Sparkle asks the browser to quit, which may still be refused: by a page
// that wants to stay, or for a download that is not finished.
- (void)restartToInstall {
  if (!_install || _update.stage != UpdateStage::kReady) {
    return;
  }
  _asked = YES;
  [self show:UpdateStage::kInstalling];
  _install();
}

- (void)closingAllBrowsers:(BOOL)closing {
  if (!closing && _install && _update.stage == UpdateStage::kInstalling) {
    [self show:UpdateStage::kReady];
  }
}

- (base::CallbackListSubscription)observeUpdates:
    (base::RepeatingClosure)callback {
  return _changes.Add(std::move(callback));
}

// SPUUpdaterDelegate. Sparkle reports what it does here, whoever asked for it.
- (BOOL)updater:(SPUUpdater*)updater
    mayPerformUpdateCheck:(NSInteger)check
                    error:(NSError**)error {
  if (_automatic || _wanted || check == kCheckInformation) {
    return YES;
  }
  if (error) {
    // Sparkle logs any other error.
    *error = [NSError errorWithDomain:@"SUSparkleErrorDomain"
                                 code:kCanceledError
                             userInfo:nil];
  }
  return NO;
}

- (void)updater:(SPUUpdater*)updater didFindValidUpdate:(SUAppcastItem*)item {
  // Someone who asked for the download has seen it begin.
  const bool downloading = _update.stage == UpdateStage::kDownloading;
  _update = {};
  base::TruncateUTF8ToByteSize(
      base::SysNSStringToUTF8(item.displayVersionString), 64,
      &_update.version);
  [self show:downloading ? UpdateStage::kDownloading : UpdateStage::kAvailable];
}

// For silent downloads Sparkle reports the archive size and stage changes,
// but no bytes received. The sidebar animates between these callbacks.
- (void)updater:(SPUUpdater*)updater
    willDownloadUpdate:(SUAppcastItem*)item
           withRequest:(NSMutableURLRequest*)request {
  _update.download_size.clear();
  const uint64_t size = item.contentLength;
  if (size > 0 && size <= INT64_MAX) {
    _update.download_size = base::SysNSStringToUTF8([NSByteCountFormatter
        stringFromByteCount:static_cast<int64_t>(size)
                 countStyle:NSByteCountFormatterCountStyleFile]);
  }
  [self show:UpdateStage::kDownloading];
}

// Sparkle can also resume from an archive it downloaded earlier.
- (void)updater:(SPUUpdater*)updater willExtractUpdate:(SUAppcastItem*)item {
  _update.download_size.clear();
  [self show:UpdateStage::kUnpacking];
}

- (void)updater:(SPUUpdater*)updater didExtractUpdate:(SUAppcastItem*)item {
  [self show:UpdateStage::kPreparing];
}

- (void)updater:(SPUUpdater*)updater willInstallUpdate:(SUAppcastItem*)item {
  [self show:UpdateStage::kInstalling];
}

- (BOOL)updater:(SPUUpdater*)updater
       willInstallUpdateOnQuit:(SUAppcastItem*)item
    immediateInstallationBlock:(void (^)(void))install {
  // Saying yes keeps this check open, and `install` works only while it is.
  // Sparkle looks for nothing newer until the browser has been started
  // again, and still installs the update if the browser is simply quit.
  _install = [install copy];
  [self show:UpdateStage::kReady];
  return YES;
}

- (void)updater:(SPUUpdater*)updater
    didFinishUpdateCycleForUpdateCheck:(NSInteger)check
                                 error:(NSError*)error {
  // An update that is ready keeps its check open.
  _install = nil;
  _reply = nil;
  _wanted = NO;
  const BOOL asked = std::exchange(_asked, NO);
  if (!error && check == kCheckInformation && !_update.version.empty()) {
    // Only looked for. It can be installed now that the check is over.
    [self show:UpdateStage::kAvailable];
  } else if (!asked || !error || error.code == kCanceledError ||
             error.code == kAuthorizeLaterError) {
    // Sparkle tries again by itself, or was told not to.
    [self clear];
  } else if (error.code == kNoUpdateError) {
    _update = {.version = yozora::PackagedVersion()};
    [self show:UpdateStage::kCurrent];
    [self clearAfter:kCurrentStays];
  } else {
    NSString* problem = error.localizedDescription ?: @"";
    if (NSString* advice = error.localizedRecoverySuggestion) {
      problem = [NSString stringWithFormat:@"%@ %@", problem, advice];
    }
    base::TruncateUTF8ToByteSize(base::SysNSStringToUTF8(problem), 512,
                                 &_update.problem);
    [self show:UpdateStage::kFailed];
    [self clearAfter:kFailedStays];
  }
}

// SPUUserDriver. The delegate methods above have already told the card most
// of what Sparkle wants shown here.
- (void)showUpdatePermissionRequest:(id)request reply:(void (^)(id))reply {
  reply([[NSClassFromString(@"SUUpdatePermissionResponse") alloc]
      initWithAutomaticUpdateChecks:YES
                  sendSystemProfile:NO]);
}

- (void)showUserInitiatedUpdateCheckWithCancellation:(void (^)(void))cancel {
}

- (void)showUpdateFoundWithAppcastItem:(SUAppcastItem*)item
                                 state:(SPUUserUpdateState*)state
                                 reply:(void (^)(NSInteger))reply {
  if (item.informationOnlyUpdate) {
    // Yozora's feed has none: there would be nothing to install.
    reply(kChooseDismiss);
  } else if (state.stage == kAlreadyInstalling) {
    _install = ^{
      reply(kChooseInstall);
    };
    [self show:UpdateStage::kReady];
  } else {
    _reply = [reply copy];
    [self show:UpdateStage::kAvailable];
  }
}

- (void)showUpdateReleaseNotesWithDownloadData:(id)data {
}

- (void)showUpdateReleaseNotesFailedToDownloadWithError:(NSError*)error {
}

- (void)showUpdateNotFoundWithError:(NSError*)error
                    acknowledgement:(void (^)(void))acknowledge {
  acknowledge();
}

- (void)showUpdaterError:(NSError*)error
         acknowledgement:(void (^)(void))acknowledge {
  acknowledge();
}

- (void)showDownloadInitiatedWithCancellation:(void (^)(void))cancel {
}

- (void)showDownloadDidReceiveExpectedContentLength:(uint64_t)length {
}

- (void)showDownloadDidReceiveDataOfLength:(uint64_t)length {
}

- (void)showDownloadDidStartExtractingUpdate {
}

- (void)showExtractionReceivedProgress:(double)progress {
}

- (void)showReadyToInstallAndRelaunch:(void (^)(NSInteger))reply {
  _install = ^{
    reply(kChooseInstall);
  };
  [self show:UpdateStage::kReady];
}

- (void)showInstallingUpdateWithApplicationTerminated:(BOOL)terminated
                          retryTerminatingApplication:(void (^)(void))retry {
  _install = [retry copy];
}

- (void)showUpdateInstalledAndRelaunched:(BOOL)relaunched
                         acknowledgement:(void (^)(void))acknowledge {
  acknowledge();
}

- (void)dismissUpdateInstallation {
}

// The menu's "Check for Updates...". The card answers, so it has to be seen.
- (void)checkForUpdates:(id)sender {
  [self check];
  if (!yozora::WindowController::RevealUpdate()) {
    // As a click on the Dock icon does when there is no window.
    [NSApp.delegate applicationShouldHandleReopen:NSApp hasVisibleWindows:NO];
  }
}

- (BOOL)validateMenuItem:(NSMenuItem*)item {
  return _sparkle && _update.stage != UpdateStage::kInstalling;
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

void CheckForUpdate() {
  [[YozoraUpdater shared] check];
}

void InstallAvailableUpdate() {
  [[YozoraUpdater shared] installAvailable];
}

void RestartToUpdate() {
  [[YozoraUpdater shared] restartToInstall];
}

}  // namespace yozora
