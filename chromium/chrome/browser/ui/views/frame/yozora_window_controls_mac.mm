// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_window_controls.h"

#import <Cocoa/Cocoa.h>

#include <cmath>

#include "base/apple/foundation_util.h"
#include "base/strings/stringprintf.h"
#import "components/remote_cocoa/app_shim/browser_native_widget_window_mac.h"

namespace yozora {

void SetWindowControls(gfx::NativeWindow window,
                       bool visible,
                       gfx::Point offset) {
  NSWindow* const ns_window = window.GetNativeNSWindow();
  for (NSWindowButton button :
       {NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton}) {
    [ns_window standardWindowButton:button].hidden = !visible;
  }
  // Where they are is the window frame's to work out; it is told by how much
  // to move them. A Yozora window has them 15 points in from the corner,
  // both ways, which is a little further in than the browser has
  // them in a window without a row of tabs.
  constexpr CGFloat kYozoraX = 2.0;
  constexpr CGFloat kYozoraY = 1.5;
  if (auto* const browser_window =
          base::apple::ObjCCast<BrowserNativeWidgetWindow>(ns_window)) {
    browser_window.yozoraWindowButtonOffset =
        NSMakePoint(offset.x() + kYozoraX, offset.y() + kYozoraY);
  }
}

namespace {

NSArray<NSValue*>* RectValues(const std::vector<gfx::Rect>& areas) {
  NSMutableArray<NSValue*>* const rects =
      [NSMutableArray arrayWithCapacity:areas.size()];
  for (const gfx::Rect& area : areas) {
    [rects addObject:[NSValue valueWithRect:NSMakeRect(area.x(), area.y(),
                                                       area.width(),
                                                       area.height())]];
  }
  return rects;
}

}  // namespace

void SetPageDragAreas(gfx::NativeWindow window,
                      const std::vector<gfx::Rect>& page_areas,
                      const std::vector<gfx::Rect>& bar_areas) {
  auto* const browser_window = base::apple::ObjCCast<BrowserNativeWidgetWindow>(
      window.GetNativeNSWindow());
  if (!browser_window) {
    return;
  }
  browser_window.yozoraPageDragAreas = RectValues(page_areas);
  browser_window.yozoraBarDragAreas = RectValues(bar_areas);
}

std::string AccentColor() {
  NSColor* const color = [NSColor.controlAccentColor
      colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
  if (!color) {
    return std::string();
  }
  return base::StringPrintf("#%02x%02x%02x",
                            static_cast<int>(lround(color.redComponent * 255)),
                            static_cast<int>(lround(color.greenComponent * 255)),
                            static_cast<int>(lround(color.blueComponent * 255)));
}

}  // namespace yozora
