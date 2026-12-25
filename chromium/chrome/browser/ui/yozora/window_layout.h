// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_WINDOW_LAYOUT_H_
#define CHROME_BROWSER_UI_YOZORA_WINDOW_LAYOUT_H_

#include <optional>
#include <vector>

#include "ui/gfx/geometry/rect.h"

namespace yozora {

enum class WindowKind { kNormal, kLittle, kPrivate };

struct WindowMetrics {
  int width = 0;
  int height = 0;
  int sidebar = 230;
  bool sidebar_right = false;
  WindowKind kind = WindowKind::kNormal;
  bool compact = false;
  bool floating = false;
  bool fullscreen = false;
  bool page_fullscreen = false;
  bool page_visible = true;
  std::optional<double> split;
  bool second_active = false;
  bool peek = false;
  bool modal = false;
  bool find = false;
  bool toast = false;
  bool news = false;
  int notices = 0;
};

// DIPs shared by the AppKit window, page WebContents and the Blink compositor.
// An empty overlay really is empty. A transparent view still eats mouse input.
struct WindowLayout {
  static constexpr int kMinSidebar = 169;
  static constexpr int kMaxSidebar = 500;
  static constexpr int kGap = 8;
  static constexpr int kRadius = 10;
  static constexpr int kSidebarInset = 6;
  static constexpr int kTopBand = 28;
  static constexpr int kPrivateStrip = 34;
  static constexpr int kBar = 40;

  explicit WindowLayout(const WindowMetrics& metrics);
  ~WindowLayout();
  int radius = kRadius;
  int top_bar = 0;
  // Which side the sidebar is on, docked or floating.
  bool right = false;
  gfx::Rect window;
  gfx::Rect dock;
  gfx::Rect content;
  std::vector<gfx::Rect> panes;
  gfx::Rect floating;
  // Where a hidden sidebar floats when it is shown, which it need not be.
  gfx::Rect hidden;
  gfx::Rect peek;
  gfx::Rect find;
  gfx::Rect toasts;
  gfx::Rect notices;
  // The floating Library notice, for when the sidebar is hidden.
  gfx::Rect news;
  gfx::Rect overlay;
  gfx::Rect field;
};

}  // namespace yozora
#endif  // CHROME_BROWSER_UI_YOZORA_WINDOW_LAYOUT_H_
