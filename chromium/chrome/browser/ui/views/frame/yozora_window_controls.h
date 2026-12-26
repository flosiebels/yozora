// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_WINDOW_CONTROLS_H_
#define CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_WINDOW_CONTROLS_H_

#include <string>
#include <vector>

#include "base/functional/callback_forward.h"
#include "base/time/time.h"
#include "ui/gfx/geometry/point.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/native_ui_types.h"

namespace yozora {

// Shows or hides the buttons a window has of its own: close, minimise, zoom.
// They are the system's, and lie over whatever the window draws in its upper
// leading corner. In a Yozora window that is the sidebar or the first row above
// the page. With neither it would be the web page, and the buttons are hidden
// instead. `offset` moves them from the window's corner, for a sidebar that
// floats or is on the right, and to center them in the first row.
//
// In full screen, macOS moves the buttons to a strip below the menu bar, which
// is hidden until the pointer touches the top of the screen. This shows other
// buttons in their place and makes the strip invisible. While `visible` is
// false, the strip appears as in other apps.
void SetWindowControls(gfx::NativeWindow window,
                       bool visible,
                       gfx::Point offset);

// Draws the buttons `from` points away from their place, to the trailing
// side, and moves them to `to`, as the floating sidebar they lie on moves:
// with the stylesheet's spring, or else its `ease`. The sidebar began
// `elapsed` ago, which the buttons catch up with. They then wait there for
// a moment to be hidden, and are back in their place if they are not.
void SlideWindowControls(gfx::NativeWindow window,
                         int from,
                         int to,
                         base::TimeDelta duration,
                         base::TimeDelta elapsed,
                         bool spring);

// Runs `moved` with the height by which the menu bar covers the top of the
// window in full screen, each time it changes. It is 0 on a display with a
// notch, where the window begins below the menu bar, and while the buttons are
// not visible.
void WatchMenuBar(gfx::NativeWindow window,
                  base::RepeatingCallback<void(int)> moved);

// Sets where a drag on a page moves the window while a click still goes to
// the page. In coordinates of the window's content, from its top left.
// `bar_areas` are on the floating sidebar: a double-click there also zooms
// the window, like on a title bar.
void SetPageDragAreas(gfx::NativeWindow window,
                      const std::vector<gfx::Rect>& page_areas,
                      const std::vector<gfx::Rect>& bar_areas);

// The colour the user has chosen in the system's settings for what is
// picked out or pressed, as "#rrggbb". Yozora's interface uses it for the
// same.
std::string AccentColor();

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_WINDOW_CONTROLS_H_
