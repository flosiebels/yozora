// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_window_controls.h"

#import <Cocoa/Cocoa.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/runtime.h>

#include <algorithm>
#include <cmath>
#include <utility>

#include "base/apple/foundation_util.h"
#include "base/functional/callback.h"
#include "base/strings/stringprintf.h"
#import "components/remote_cocoa/app_shim/browser_native_widget_window_mac.h"

namespace {

constexpr NSWindowButton kButtons[] = {
    NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton};

// The center of the first button, from the left and the top of the window, with
// no offset.
constexpr CGFloat kFirstButton = 22;

// The distance between two buttons, if it cannot be measured.
constexpr CGFloat kButtonStep = 23;

// The room around the buttons in YozoraFullscreenControls.
constexpr CGFloat kAroundButtons = 4;

}  // namespace

// Private API of the window's buttons, since macOS 27.
@interface NSButton (YozoraWindowButton)
- (void)setRevealAmount:(double)amount;
// Draws the button again after _mouseInGroup: of its superview has changed.
- (void)mouseEnteredOrExited;
@end

// The window's buttons in full screen: see yozora::SetWindowControls().
@interface YozoraFullscreenControls : NSView
+ (instancetype)controlsOfWindow:(NSWindow*)window;
- (void)setShown:(BOOL)shown offset:(NSPoint)offset;
- (void)setMenuBarMoved:(base::RepeatingCallback<void(int)>)moved;
// The buttons in the window: these or the system's.
@property(nonatomic, readonly) NSArray<NSButton*>* current;
@end

@implementation YozoraFullscreenControls {
  NSWindow* __weak _browserWindow;
  NSArray<NSButton*>* __strong _buttons;
  // The window of the strip, while it is observed.
  NSWindow* __weak _strip;
  NSMutableArray* __strong _stripObservers;
  base::RepeatingCallback<void(int)> _menuBarMoved;
  // From the start of the change to full screen until the end of the change
  // back.
  BOOL _active;
  BOOL _shown;
  BOOL _pointerInside;
  NSPoint _offset;
  CGFloat _covered;
  // The distance between two buttons, measured outside full screen: in full
  // screen, macOS places its own buttons differently.
  CGFloat _step;
}

+ (instancetype)controlsOfWindow:(NSWindow*)window {
  static const char kKey = 0;
  YozoraFullscreenControls* controls = objc_getAssociatedObject(window, &kKey);
  if (!controls && window) {
    controls = [[YozoraFullscreenControls alloc] initWithBrowserWindow:window];
    objc_setAssociatedObject(window, &kKey, controls,
                             OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  }
  return controls;
}

- (instancetype)initWithBrowserWindow:(NSWindow*)window {
  if ((self = [super initWithFrame:NSZeroRect])) {
    _browserWindow = window;
    _stripObservers = [NSMutableArray array];
    _shown = YES;
    _step = kButtonStep;
    NSNotificationCenter* const center = NSNotificationCenter.defaultCenter;
    [center addObserver:self
               selector:@selector(willEnterFullScreen:)
                   name:NSWindowWillEnterFullScreenNotification
                 object:window];
    [center addObserver:self
               selector:@selector(didEnterFullScreen:)
                   name:NSWindowDidEnterFullScreenNotification
                 object:window];
    [center addObserver:self
               selector:@selector(willExitFullScreen:)
                   name:NSWindowWillExitFullScreenNotification
                 object:window];
    [center addObserver:self
               selector:@selector(didExitFullScreen:)
                   name:NSWindowDidExitFullScreenNotification
                 object:window];
    // Posted after each event.
    [center addObserver:self
               selector:@selector(windowDidUpdate:)
                   name:NSWindowDidUpdateNotification
                 object:window];
  }
  return self;
}

- (void)dealloc {
  [NSNotificationCenter.defaultCenter removeObserver:self];
  for (id observer in _stripObservers) {
    [NSNotificationCenter.defaultCenter removeObserver:observer];
  }
}

- (BOOL)isFlipped {
  return YES;
}

- (BOOL)inFullScreen {
  return (_browserWindow.styleMask & NSWindowStyleMaskFullScreen) != 0;
}

- (NSArray<NSButton*>*)systemButtons {
  NSMutableArray<NSButton*>* const buttons = [NSMutableArray array];
  for (NSWindowButton type : kButtons) {
    if (NSButton* const button = [_browserWindow standardWindowButton:type]) {
      [buttons addObject:button];
    }
  }
  return buttons;
}

- (NSArray<NSButton*>*)current {
  return _active ? _buttons : [self systemButtons];
}

- (void)setShown:(BOOL)shown offset:(NSPoint)offset {
  _shown = shown;
  _offset = offset;
  [self update];
}

- (void)setMenuBarMoved:(base::RepeatingCallback<void(int)>)moved {
  _menuBarMoved = std::move(moved);
}

- (void)measure {
  NSArray<NSButton*>* const system = [self systemButtons];
  if (_active || [self inFullScreen] || system.count < 3) {
    return;
  }
  const CGFloat step =
      std::abs(NSMinX(system[1].frame) - NSMinX(system[0].frame));
  // Smaller than this, the buttons have not been placed yet.
  if (step > NSWidth(system[0].frame) + 2) {
    _step = step;
  }
}

- (void)willEnterFullScreen:(NSNotification*)notification {
  [self measure];
  _active = YES;
  [self update];
  // AppKit does not post a notification if the window fails to enter full
  // screen.
  YozoraFullscreenControls* __weak weakSelf = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC),
                 dispatch_get_main_queue(), ^{
                   YozoraFullscreenControls* const controls = weakSelf;
                   if (controls && ![controls inFullScreen]) {
                     [controls didExitFullScreen:nil];
                   }
                 });
}

- (void)didEnterFullScreen:(NSNotification*)notification {
  _active = YES;
  [self update];
}

- (void)windowDidUpdate:(NSNotification*)notification {
  if (!_active) {
    return;
  }
  // macOS makes the strip opaque again after the window has entered full
  // screen, and does not tell when.
  [self stripMoved];
  // A pointer that leaves the buttons during the change to full screen is not
  // reported by the tracking area.
  const NSPoint pointer =
      [self convertPoint:_browserWindow.mouseLocationOutsideOfEventStream
                fromView:nil];
  [self setPointerInside:!self.hidden && NSPointInRect(pointer, self.bounds)];
}

- (void)willExitFullScreen:(NSNotification*)notification {
  // The strip's buttons return to the window.
  [self stopObservingStrip];
  [self setCovered:0];
}

- (void)didExitFullScreen:(NSNotification*)notification {
  _active = NO;
  [self stopObservingStrip];
  [self setCovered:0];
  [self update];
}

- (void)createButtons {
  NSMutableArray<NSButton*>* const buttons = [NSMutableArray array];
  for (NSWindowButton type : kButtons) {
    NSButton* const button =
        [NSWindow standardWindowButton:type
                          forStyleMask:_browserWindow.styleMask &
                                       ~NSWindowStyleMaskFullScreen];
    button.target = _browserWindow;
    if (type == NSWindowCloseButton) {
      button.action = @selector(performClose:);
    } else if (type == NSWindowZoomButton) {
      button.action = @selector(toggleFullScreen:);
    } else {
      // As in every window in full screen.
      button.enabled = NO;
    }
    if ([button respondsToSelector:@selector(setRevealAmount:)]) {
      [button setRevealAmount:1.0];
    }
    [self addSubview:button];
    [buttons addObject:button];
  }
  _buttons = buttons;
}

- (void)update {
  if (!_active) {
    [self removeFromSuperview];
    for (NSButton* button in [self systemButtons]) {
      button.hidden = !_shown;
    }
    return;
  }
  if (!_buttons) {
    [self createButtons];
  }
  self.hidden = !_shown;
  NSView* const content = _browserWindow.contentView;
  NSView* const frame = content.superview;
  if (self.superview != frame) {
    [frame addSubview:self positioned:NSWindowAbove relativeTo:content];
  }
  [self place];
  if ([self inFullScreen]) {
    // Without this, the strip has no buttons where these are not shown.
    for (NSButton* button in [self systemButtons]) {
      button.hidden = NO;
    }
    [self observeStrip];
    [self stripMoved];
  }
}

- (void)place {
  if (_buttons.count < 3) {
    return;
  }
  const NSSize size = _buttons[0].frame.size;
  for (NSUInteger i = 0; i < _buttons.count; ++i) {
    [_buttons[i]
        setFrameOrigin:NSMakePoint(kAroundButtons + i * _step, kAroundButtons)];
  }
  const NSSize all = NSMakeSize(2 * _step + size.width + 2 * kAroundButtons,
                                size.height + 2 * kAroundButtons);
  const CGFloat left =
      kFirstButton + _offset.x - size.width / 2 - kAroundButtons;
  const CGFloat top =
      kFirstButton + _offset.y + _covered - size.height / 2 - kAroundButtons;
  NSView* const frame = self.superview;
  const BOOL flipped = frame.flipped;
  self.autoresizingMask =
      NSViewMaxXMargin | (flipped ? NSViewMaxYMargin : NSViewMinYMargin);
  self.frame = NSMakeRect(
      left, flipped ? top : NSHeight(frame.bounds) - top - all.height,
      all.width, all.height);
}

#pragma mark - The strip

- (NSView*)stripContainer {
  NSView* view = [_browserWindow standardWindowButton:NSWindowCloseButton];
  while (view &&
         ![view isKindOfClass:NSClassFromString(@"NSTitlebarContainerView")]) {
    view = view.superview;
  }
  return view;
}

- (void)observeStrip {
  NSView* const container = [self stripContainer];
  NSWindow* const strip = container.window;
  if (!strip || strip == _browserWindow || strip == _strip) {
    return;
  }
  [self stopObservingStrip];
  _strip = strip;
  container.postsFrameChangedNotifications = YES;
  YozoraFullscreenControls* __weak weakSelf = self;
  void (^const moved)(NSNotification*) = ^(NSNotification*) {
    [weakSelf stripMoved];
  };
  NSNotificationCenter* const center = NSNotificationCenter.defaultCenter;
  for (NSNotificationName name in @[
         NSWindowDidMoveNotification, NSWindowDidResizeNotification,
         NSWindowDidUpdateNotification
       ]) {
    [_stripObservers addObject:[center addObserverForName:name
                                                   object:strip
                                                    queue:nil
                                               usingBlock:moved]];
  }
  [_stripObservers
      addObject:[center addObserverForName:NSViewFrameDidChangeNotification
                                    object:container
                                     queue:nil
                                usingBlock:moved]];
}

- (void)stopObservingStrip {
  for (id observer in _stripObservers) {
    [NSNotificationCenter.defaultCenter removeObserver:observer];
  }
  [_stripObservers removeAllObjects];
  _strip.alphaValue = 1;
  _strip.ignoresMouseEvents = NO;
  _strip = nil;
}

// The strip is attached to the lower edge of the menu bar and moves with it.
- (void)stripMoved {
  NSWindow* const strip = _strip;
  if (!strip) {
    return;
  }
  const CGFloat alpha = _shown ? 0 : 1;
  if (strip.alphaValue != alpha) {
    strip.alphaValue = alpha;
  }
  if (strip.ignoresMouseEvents != _shown) {
    strip.ignoresMouseEvents = _shown;
  }
  CGFloat covered = 0;
  if (_shown) {
    NSView* const container = [self stripContainer];
    const NSRect on_screen =
        [strip convertRectToScreen:[container convertRect:container.bounds
                                                   toView:nil]];
    covered = NSMaxY(_browserWindow.frame) - NSMaxY(on_screen);
  }
  [self setCovered:std::clamp<CGFloat>(covered, 0, 60)];
}

- (void)setCovered:(CGFloat)covered {
  covered = std::round(covered);
  if (_covered == covered) {
    return;
  }
  _covered = covered;
  [self place];
  if (_menuBarMoved) {
    _menuBarMoved.Run(static_cast<int>(covered));
  }
}

#pragma mark - Symbols on the buttons under the pointer

- (void)updateTrackingAreas {
  [super updateTrackingAreas];
  for (NSTrackingArea* area in self.trackingAreas) {
    [self removeTrackingArea:area];
  }
  [self addTrackingArea:[[NSTrackingArea alloc]
                            initWithRect:NSZeroRect
                                 options:NSTrackingMouseEnteredAndExited |
                                         NSTrackingActiveAlways |
                                         NSTrackingInVisibleRect
                                   owner:self
                                userInfo:nil]];
}

- (void)mouseEntered:(NSEvent*)event {
  [self setPointerInside:YES];
}

- (void)mouseExited:(NSEvent*)event {
  [self setPointerInside:NO];
}

- (void)setPointerInside:(BOOL)inside {
  if (_pointerInside == inside) {
    return;
  }
  _pointerInside = inside;
  for (NSButton* button in _buttons) {
    if ([button respondsToSelector:@selector(mouseEnteredOrExited)]) {
      [button mouseEnteredOrExited];
    }
    button.needsDisplay = YES;
  }
}

// The buttons call this private method of their superview.
- (BOOL)_mouseInGroup:(NSButton*)button {
  return _pointerInside;
}

@end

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
  YozoraFullscreenControls* const controls =
      [YozoraFullscreenControls controlsOfWindow:ns_window];
  for (NSButton* control in controls.current) {
    [control.layer removeAnimationForKey:kSlideKey];
  }
  [controls setShown:visible offset:NSMakePoint(offset.x(), offset.y())];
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
  for (NSButton* control in
       [YozoraFullscreenControls controlsOfWindow:ns_window]
           .current) {
    control.wantsLayer = YES;
    group.beginTime = [control.layer convertTime:CACurrentMediaTime()
                                       fromLayer:nil] +
                      (kPageDelay - elapsed).InSecondsF();
    [control.layer addAnimation:group forKey:kSlideKey];
  }
}

void WatchMenuBar(gfx::NativeWindow window,
                  base::RepeatingCallback<void(int)> moved) {
  [[YozoraFullscreenControls controlsOfWindow:window.GetNativeNSWindow()]
      setMenuBarMoved:std::move(moved)];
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
