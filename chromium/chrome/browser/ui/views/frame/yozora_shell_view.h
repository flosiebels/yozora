// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_SHELL_VIEW_H_
#define CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_SHELL_VIEW_H_

#include <memory>
#include <optional>
#include <string>

#include <vector>
#include "base/time/time.h"

#include "base/functional/callback.h"

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "chrome/browser/ui/views/frame/yozora_page_view.h"
#include "chrome/browser/ui/webui/yozora/window_types.mojom.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell_host.h"
#include "third_party/blink/public/mojom/page/draggable_region.mojom-forward.h"
#include "third_party/skia/include/core/SkRegion.h"
#include "ui/base/metadata/metadata_header_macros.h"
#include "ui/gfx/geometry/rect.h"

namespace views {
class MenuRunner;
}  // namespace views

class BrowserView;
class BrowserWindowInterface;
class ExtensionsToolbarViewModel;
class YozoraOverlayView;
class YozoraScrimView;
namespace yozora {
class WindowController;
}
class YozoraPeekView;

// Yozora's shell, as a view of the browser window: chrome://yozora-shell,
// lying under everything else in the window and as large as it.
//
// The page draws all of the window that is not a web page (its colour, the
// sidebar, the frame the page sits in) and works the window's tabs through
// the tab strip's interface. This view puts it on screen and keeps what the
// page says about the window, for the window's layout to use: where the web
// page goes, where the overlay is shown over it, and which parts of the
// shell move the window when dragged.
class YozoraShellView : public YozoraPageView, public yozora::ShellHost {
  METADATA_HEADER(YozoraShellView, YozoraPageView)

 public:
  // Where the web page goes if the shell never says: beside a sidebar of
  // the width it starts with, inset from the window's edge.
  static constexpr int kDefaultSidebarWidth = 230;
  static constexpr int kDefaultGap = 8;
  static constexpr float kDefaultCornerRadius = 10.0f;

  explicit YozoraShellView(BrowserView* browser_view);
  YozoraShellView(const YozoraShellView&) = delete;
  YozoraShellView& operator=(const YozoraShellView&) = delete;
  ~YozoraShellView() override;

  // The view the overlay is shown in. Not owned; it is a sibling of this one
  // in the browser view, and outlives nothing this needs it for.
  void AttachSurfaces(YozoraOverlayView* overlay, YozoraScrimView* scrim);
  void OnBoundsChanged(const gfx::Rect& previous_bounds) override;
  // The view a peek is shown in; as the overlay's, a sibling of this one.
  void set_peek_view(YozoraPeekView* peek) { peek_view_ = peek; }

  // Where the web page goes, in this view's coordinates, in a window of
  // `window_bounds`; never outside them.
  gfx::Rect GetContentBounds(const gfx::Rect& window_bounds) const;
  float content_corner_radius() const { return content_corner_radius_; }
  // Whether there is a web page to put there: the shell may have none to
  // show, and then draws the place empty. Not before the shell has said
  // where and has drawn what is around it, or has loaded without saying: a
  // window being opened shows no page in a place that may not be the page's,
  // and none before the rest of the window.
  bool content_shown() const {
    return content_bounds_ ? content_shown_ && drawn_ : loaded_;
  }

  // Where the overlay is shown, in this view's coordinates; nothing when it
  // is not.
  const std::optional<gfx::Rect>& overlay_bounds() const {
    return overlay_bounds_;
  }

  // Where a hidden sidebar comes in over the web page, in this view's
  // coordinates; empty when none is hidden.
  const gfx::Rect& hidden_sidebar() const { return hidden_sidebar_; }

  // Where a peek is shown, in this view's coordinates; nothing when there
  // is none.
  const std::optional<gfx::Rect>& peek_bounds() const { return peek_bounds_; }
  // Stops showing a peek of `contents`, if that is what is being shown: the
  // page is about to be the tab in front's, which the browser shows.
  void ReleasePeek(content::WebContents* contents);

  // Whether `point`, in this view's coordinates, is on a part of the shell
  // that moves the window when dragged.
  bool IsDraggable(const gfx::Point& point) const;

  // Whether the shell shows what the browser has to say about the page in
  // front, so that the browser's own bar for it is not shown.
  bool ShowsNotices();

  // How much of the top of the window the menu bar covers in full screen. The
  // shell and the page are moved down by this much and keep their size.
  int menu_bar_height() const { return menu_bar_height_; }

  // Whether the window has a horizontal tab layout. It has no sidebar then, so
  // link addresses are shown in Chromium's status bubble.
  bool HasBars();

  // yozora::ShellHost:
  void SetContentBounds(const gfx::Rect& bounds,
                        float corner_radius,
                        bool shown) override;
  void SetOverlay(const std::optional<gfx::Rect>& bounds) override;
  void SetHiddenSidebar(const gfx::Rect& bounds) override;
  void FocusOverlay() override;
  void FocusPage() override;
  bool OverlayHasFocus() const override;
  void SetPeek(content::WebContents* contents,
               const gfx::Rect& bounds,
               float corner_radius) override;
  bool IsPeeking() const override;
  std::string GetAccentColor() const override;
  void SetWindowControls(bool visible, int inset, int trailing) override;
  void SlideWindowControls(int from,
                           int to,
                           base::TimeDelta duration,
                           base::TimeDelta elapsed,
                           bool spring) override;
  void SetPressDragAreas(const std::vector<gfx::Rect>& areas) override;
  std::vector<yozora::mojom::ExtensionButtonPtr> GetExtensionButtons() override;
  void PressExtensionButton(const std::string& id,
                            const std::optional<gfx::Rect>& button) override;
  void ShowExtensionButtonMenu(const std::string& id) override;
  void ShowSiteInfo(content::WebContents* contents,
                    const gfx::Rect& button) override;
  void ShowBlockedPopups(content::WebContents* contents,
                         const gfx::Rect& button) override;
  void LayoutChanged() override;
  void ShowMenu(std::vector<yozora::mojom::MenuItemPtr> items,
                base::OnceCallback<void(const std::optional<std::string>&)>
                    chosen) override;

  // views::View:
  void AddedToWidget() override;

  // content::WebContentsObserver, by way of views::WebView:
  void DocumentOnLoadCompletedInPrimaryMainFrame() override;

  // content::WebContentsDelegate, by way of views::WebView:
  void DraggableRegionsChanged(
      const std::vector<blink::mojom::DraggableRegionPtr>& regions,
      content::WebContents* contents) override;

  // The view of the shell that draws `browser`'s window; null in a window
  // no shell draws.
  static YozoraShellView* For(BrowserWindowInterface* browser);

  // Which extension's panel is open in this window, or with an empty `id`
  // that none is: the browser's toolbar says so, which the window does not
  // show but which has the say over these panels, however one is opened
  // and however it goes. The shell is told of a change.
  void SetOpenExtension(const std::string& id);
  // The panel of the extension `id` is being made. Answers whether it hangs
  // from a button the shell drew: so when it is made by the press of that
  // button.
  bool ExtensionPanelOpened(const std::string& id);
  // Where the panel of the extension `id` hangs from, on the screen as the
  // window is now: that button, or else the upper leading corner of the
  // page, where the browser's other bubbles hang in a window without a
  // toolbar.
  gfx::Rect ExtensionPanelAnchor(const std::string& id);
  // The panel of the extension `id` is being put away because its window
  // was used. Told before the toolbar says that no panel is open.
  void ExtensionPanelPutAwayByUse(const std::string& id);
  // The anchor, in screen coordinates, of the bubble that is being created: the
  // button that was pressed. Null if the bubble opens in the page's corner.
  std::optional<gfx::Rect> BubbleButton() const;

 private:
  // What the browser's toolbar goes by for the buttons of extensions. The
  // toolbar is not shown in a Yozora window, but it is there, and so is
  // this; null in a window that has none.
  ExtensionsToolbarViewModel* ExtensionButtons();

  // Tells the window where a drag on a page moves the window: the drag
  // regions the shell has under the web page, the places the shell named
  // on itself (see SetPressDragAreas), and the drag regions of the overlay.
  void UpdatePageDragAreas();

  std::unique_ptr<yozora::WindowController> controller_;
  raw_ptr<YozoraOverlayView> overlay_view_ = nullptr;
  raw_ptr<YozoraPeekView> peek_view_ = nullptr;
  std::optional<gfx::Rect> peek_bounds_;

  // As the shell last gave them; nothing until it has.
  std::optional<gfx::Rect> content_bounds_;
  float content_corner_radius_ = kDefaultCornerRadius;
  bool content_shown_ = true;
  // The shell's page has loaded.
  bool loaded_ = false;
  // What the shell had drawn when it first said there is a page to show has
  // reached the screen, or was asked to and is now awaited.
  bool drawn_ = false;
  bool awaiting_drawn_ = false;
  std::optional<gfx::Rect> overlay_bounds_;
  gfx::Rect hidden_sidebar_;
  bool window_controls_visible_ = true;
  int window_controls_inset_ = 0;
  int window_controls_trailing_ = 0;
  int menu_bar_height_ = 0;
  SkRegion draggable_region_;
  std::vector<gfx::Rect> press_drag_areas_;

  void OnMenuBarMoved(int covered);

  // The shell's drawing has reached the screen: see `drawn_`.
  void OnDrawn(bool success);

  // Tells the shell which extension's panel is open now, and why none is.
  void TellOpenExtension(yozora::mojom::ExtensionPanelGone gone);

  // The extension whose button the shell said was pressed last, and when:
  // the second press of a double click is known by it.
  std::string last_pressed_extension_;
  base::TimeTicks last_pressed_at_;
  // While a press is being done (PressExtensionButton): the extension whose
  // button it is, and where in this view the shell drew that button. A
  // panel made meanwhile is the one that press opens, and hangs from there.
  std::string pressing_extension_;
  gfx::Rect pressing_button_;
  // And that one is being done: the shell is told what came of it once, at
  // its end, and not of every step on the way (one panel put away, the
  // next one opened).
  bool in_press_ = false;
  // The extension whose panel hangs from a button the shell drew, and where
  // in this view that button is. Kept in the view's own coordinates: the
  // panel follows the window when it is moved.
  std::string panel_extension_;
  gfx::Rect panel_button_;
  // The bounds, in this view, of the button whose bubble is being created. Only
  // set during that call, and empty if the bubble opens in the page's corner.
  gfx::Rect bubble_button_;
  // The extension whose panel was put away last because the window was
  // used, and when. Pressing the button of an open panel is such a use: the
  // panel has gone before the press is heard of here, so a press that
  // comes right after is that press, and does not open the panel again.
  std::string closed_extension_;
  base::TimeTicks closed_extension_at_;
  // The extension whose panel is going because the window was used, until
  // the toolbar says that it has gone.
  std::string put_away_by_use_;
  // The extension whose panel is open, if one is: as the toolbar has it,
  // which is from when the panel is asked for. The shell is told: it marks
  // that button, and keeps a sidebar that would slide away.
  std::string open_extension_;

  // The menu being shown for the shell, if one is.
  class Menu;
  std::unique_ptr<Menu> menu_;
  // The menu of an extension's button, while it is shown. Its lines are the
  // browser's own.
  std::unique_ptr<views::MenuRunner> extension_menu_;

  base::WeakPtrFactory<YozoraShellView> weak_factory_{this};
};

#endif  // CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_SHELL_VIEW_H_
