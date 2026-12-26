// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_HOST_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_HOST_H_

#include <optional>
#include <string>
#include <vector>

#include "base/functional/callback_forward.h"
#include "base/time/time.h"
#include "chrome/browser/ui/webui/yozora/window_types.mojom-forward.h"

#include "ui/gfx/geometry/rect.h"

namespace content {
class WebContents;
}  // namespace content

namespace yozora {

// What shows the shell page in a window, as the page's side of things sees
// it. The page is served by code that knows nothing of views; this is how it
// reaches the one view that matters to it.
class ShellHost {
 public:
  // The host of the shell page in `web_contents`, or null if there is none:
  // the page was opened somewhere it does not belong, a tab for one.
  static ShellHost* FromWebContents(content::WebContents* web_contents);

  // Where the web page goes in the window, how round its corners are, and
  // whether there is a page to put there at all.
  virtual void SetContentBounds(const gfx::Rect& bounds,
                                float corner_radius,
                                bool shown) = 0;

  // Where the overlay is shown over the web page, if anywhere.
  virtual void SetOverlay(const std::optional<gfx::Rect>& bounds) = 0;

  // Where a hidden sidebar comes in over the web page; empty if none is
  // hidden. What the browser itself hangs over the page keeps clear of it.
  virtual void SetHiddenSidebar(const gfx::Rect& bounds) = 0;

  // Gives the keyboard to the overlay, or to the web page in front. The page
  // of a window behind another gets it later, and leaves its window there.
  virtual void FocusOverlay() = 0;
  virtual void FocusPage() = 0;
  // Whether the overlay has it.
  virtual bool OverlayHasFocus() const = 0;

  // Shows the page of `contents`, a tab of the window that is not the one
  // in front, over the page of the one that is: in `bounds` of the window,
  // in the shell's coordinates, with corners of `corner_radius`. With no
  // contents, shows none.
  virtual void SetPeek(content::WebContents* contents,
                       const gfx::Rect& bounds,
                       float corner_radius) = 0;
  // Whether a page is being shown that way.
  virtual bool IsPeeking() const = 0;

  // The system's accent colour, as "#rrggbb"; empty if it has none to give.
  virtual std::string GetAccentColor() const = 0;

  // Shows or hides the window's own buttons (close, minimise, zoom), and
  // moves them `inset` further in from the window's corner, or out if it is
  // negative. On a sidebar at the right, `trailing` is how far from the
  // window's right edge it starts, and they keep to that as the window is
  // resized. Otherwise 0.
  virtual void SetWindowControls(bool visible, int inset, int trailing) = 0;
  // Moves them with the floating sidebar: yozora::SlideWindowControls.
  virtual void SlideWindowControls(int from,
                                   int to,
                                   base::TimeDelta duration,
                                   base::TimeDelta elapsed,
                                   bool spring) = 0;

  // Where on the shell a drag moves the window while a press that drags
  // nowhere still goes to the shell.
  virtual void SetPressDragAreas(const std::vector<gfx::Rect>& areas) = 0;

  // The buttons the browser's toolbar has for extensions, as they are for
  // the tab in front (see mojom::ExtensionButton).
  virtual std::vector<mojom::ExtensionButtonPtr> GetExtensionButtons() = 0;
  // Does what pressing the button of the extension `id` there does.
  // `button` is where the shell drew that button, in its page's own
  // coordinates: see mojom::WindowController::PressExtensionButton.
  virtual void PressExtensionButton(const std::string& id,
                                    const std::optional<gfx::Rect>& button) = 0;
  // Shows the menu of the button of the extension `id` where the pointer is.
  virtual void ShowExtensionButtonMenu(const std::string& id) = 0;
  // Show Chromium's bubbles for the site information and the blocked pop-ups of
  // `contents`. They are anchored to `button`, in the shell's own coordinates,
  // or open in the page's corner if `button` is empty.
  virtual void ShowSiteInfo(content::WebContents* contents,
                            const gfx::Rect& button) = 0;
  virtual void ShowBlockedPopups(content::WebContents* contents,
                                 const gfx::Rect& button) = 0;

  // What the window's layout goes by has changed: it is laid out again.
  virtual void LayoutChanged() = 0;

  // Shows a menu where the pointer is. `chosen` is run with the id of the
  // line that was chosen, or with nothing.
  virtual void ShowMenu(
      std::vector<mojom::MenuItemPtr> items,
      base::OnceCallback<void(const std::optional<std::string>&)> chosen) = 0;

 protected:
  virtual ~ShellHost() = default;

  // A host calls these for the page it shows, and again with null before it
  // goes.
  static void Set(content::WebContents* web_contents, ShellHost* host);
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_HOST_H_
