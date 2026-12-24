// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_window_controls.h"

#import <Cocoa/Cocoa.h>
#import <QuartzCore/QuartzCore.h>

#include <cmath>

#include "base/apple/foundation_util.h"
#include "base/strings/stringprintf.h"
#import "components/remote_cocoa/app_shim/browser_native_widget_window_mac.h"

namespace yozora {

namespace {

NSString* const kSlideKey = @"yozoraSlide";

// How long the buttons stay where a slide took them. The sidebar is taken
// away, or its page says that it is coming in, well within this.
constexpr CFTimeInterval kSlideHold = 1.0;

// What a page draws is on the screen this much later than what the system
// animates by itself, as measured on a 120 Hz display.
constexpr base::TimeDelta kPageDelay = base::Milliseconds(12);

// --yz-spring in common.css, which the floating sidebar comes in with.
constexpr double kSpring[] = {0,     0.058, 0.189, 0.344, 0.497, 0.632, 0.743,
                              0.83,  0.895, 0.941, 0.971, 0.991, 1.002, 1.008,
                              1.011, 1.011, 1.01,  1.008, 1.006, 1.005, 1};

}  // namespace

void SetWindowControls(gfx::NativeWindow window,
                       bool visible,
                       gfx::Point offset) {
  NSWindow* const ns_window = window.GetNativeNSWindow();
  for (NSWindowButton button :
       {NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton}) {
    NSButton* const control = [ns_window standardWindowButton:button];
    [control.layer removeAnimationForKey:kSlideKey];
    control.hidden = !visible;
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

void SlideWindowControls(gfx::NativeWindow window,
                         int from,
                         int to,
                         base::TimeDelta duration,
                         base::TimeDelta elapsed,
                         bool spring) {
  NSWindow* const ns_window = window.GetNativeNSWindow();
  // In full screen they are the menu bar's, not the sidebar's.
  if (ns_window.styleMask & NSWindowStyleMaskFullScreen) {
    return;
  }
  CAKeyframeAnimation* const slide =
      [CAKeyframeAnimation animationWithKeyPath:@"transform.translation.x"];
  if (spring) {
    NSMutableArray<NSNumber*>* const values = [NSMutableArray array];
    for (const double progress : kSpring) {
      [values addObject:@(from + (to - from) * progress)];
    }
    slide.values = values;
  } else {
    slide.values = @[ @(from), @(to) ];
    // The same curve as `ease` in a stylesheet.
    slide.timingFunction =
        [CAMediaTimingFunction functionWithControlPoints:0.25:0.1:0.25:1];
  }
  slide.duration = duration.InSecondsF();
  slide.fillMode = kCAFillModeBoth;
  CAAnimationGroup* const group = [CAAnimationGroup animation];
  group.animations = @[ slide ];
  group.duration = slide.duration + kSlideHold;
  group.fillMode = kCAFillModeBackwards;
  for (NSWindowButton button :
       {NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton}) {
    NSButton* const control = [ns_window standardWindowButton:button];
    control.wantsLayer = YES;
    group.beginTime = [control.layer convertTime:CACurrentMediaTime()
                                       fromLayer:nil] +
                      (kPageDelay - elapsed).InSecondsF();
    [control.layer addAnimation:group forKey:kSlideKey];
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
