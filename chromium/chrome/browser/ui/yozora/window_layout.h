// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_WINDOW_LAYOUT_H_
#define CHROME_BROWSER_UI_YOZORA_WINDOW_LAYOUT_H_

#include <optional>
#include <string_view>
#include <vector>

#include "ui/gfx/geometry/rect.h"

namespace yozora {

enum class WindowKind { kNormal, kLittle, kPrivate };

// The tab layout of a normal window. All but kVertical are horizontal: they
// have rows above the page instead of a sidebar.
//   kVertical  tabs in the sidebar
//   kCompact   address field and tabs in one row
//   kDynamic   address field, and below it a row of open tabs that is hidden
//              while the only open tab is selected
//   kClassic   tabs, and below them the address field
enum class TabLayout { kVertical, kCompact, kDynamic, kClassic };
inline constexpr TabLayout kTabLayouts[] = {
    TabLayout::kVertical, TabLayout::kCompact, TabLayout::kDynamic,
    TabLayout::kClassic};

// Convert a layout to and from its name in saved settings, in menu item ids and
// on the Settings page.
std::string_view NameOf(TabLayout layout);
std::optional<TabLayout> TabLayoutNamed(std::string_view name);

struct WindowMetrics {
  int width = 0;
  int height = 0;
  int sidebar = 230;
  bool sidebar_right = false;
  WindowKind kind = WindowKind::kNormal;
  // Has no effect in private and little windows, which have their own layouts.
  TabLayout tabs = TabLayout::kVertical;
  // Whether kDynamic shows its row of open tabs.
  bool tab_row = false;
  // Whether the sidebar is hidden. Not related to TabLayout::kCompact.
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

  // Whether the window has a horizontal tab layout.
  bool HasBars() const {
    return kind == WindowKind::kNormal && tabs != TabLayout::kVertical;
  }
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
  static constexpr int kTabStrip = 34;
  static constexpr int kBar = 40;
  // The left padding of the first row, which clears the window's own buttons.
  static constexpr int kPastWindowControls = 84;
  // The inset of these buttons relative to their position in the sidebar, which
  // centers them in the first row.
  static constexpr int kWindowControlsInBar = -2;

  explicit WindowLayout(const WindowMetrics& metrics);
  ~WindowLayout();
  int radius = kRadius;
  int top_bar = 0;
  // Whether the window has a horizontal tab layout.
  bool bars = false;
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
  // The floating Library notice, for when the sidebar is hidden or missing.
  gfx::Rect news;
  gfx::Rect overlay;
  gfx::Rect field;
};

}  // namespace yozora
#endif  // CHROME_BROWSER_UI_YOZORA_WINDOW_LAYOUT_H_
