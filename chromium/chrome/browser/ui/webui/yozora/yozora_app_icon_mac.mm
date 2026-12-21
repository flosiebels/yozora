// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_app_icon.h"

#import <AppKit/AppKit.h>

#include <iterator>
#include <string_view>

#include "base/apple/scoped_cftyperef.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/grit/yozora_shell_resources.h"
#include "components/prefs/pref_service.h"
#include "ui/base/resource/resource_bundle.h"
#include "ui/gfx/image/image.h"

namespace yozora {

namespace {

// The icons, in the order they stand in the one picture that holds them
// all, side by side (yozora/icon/make.sh in Yozora's repository puts them
// there in this order). The first is the one the app is built with.
constexpr std::string_view kIcons[] = {
    "sunset", "vermilion", "ember", "aurora", "violet", "ink",
};

// Where an icon stands in that row, or -1 for a name that is no icon's.
int Find(std::string_view name) {
  for (size_t at = 0; at < std::size(kIcons); ++at) {
    if (kIcons[at] == name) {
      return static_cast<int>(at);
    }
  }
  return -1;
}

// The picture of the icon at `at`, cut out of the row.
NSImage* PictureAt(int at) {
  NSImage* const row = ui::ResourceBundle::GetSharedInstance()
                           .GetNativeImageNamed(IDR_YOZORA_SHELL_ICONS_PNG)
                           .ToNSImage();
  CGImageRef const all = [row CGImageForProposedRect:nullptr
                                             context:nil
                                               hints:nil];
  if (!all) {
    return nil;
  }
  // Each icon is a square as high as the row.
  const size_t side = CGImageGetHeight(all);
  if (CGImageGetWidth(all) < side * (at + 1)) {
    return nil;
  }
  base::apple::ScopedCFTypeRef<CGImageRef> one(CGImageCreateWithImageInRect(
      all, CGRectMake(side * at, 0, side, side)));
  if (!one) {
    return nil;
  }
  return [[NSImage alloc] initWithCGImage:one.get() size:NSZeroSize];
}

}  // namespace

std::string AppIcon() {
  PrefService* const state = g_browser_process->local_state();
  const int chosen = state ? Find(state->GetString(prefs::kAppIcon)) : -1;
  return std::string(kIcons[chosen < 0 ? 0 : chosen]);
}

bool SetAppIcon(const std::string& name) {
  PrefService* const state = g_browser_process->local_state();
  if (!state || Find(name) < 0) {
    return false;
  }
  state->SetString(prefs::kAppIcon, name);
  ShowAppIcon();
  return true;
}

void ShowAppIcon() {
  const int chosen = Find(AppIcon());
  // The first is the app's own: with no picture set, the Dock shows that.
  NSApp.applicationIconImage = chosen > 0 ? PictureAt(chosen) : nil;
}

}  // namespace yozora
