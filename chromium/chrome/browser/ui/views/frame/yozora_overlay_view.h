// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_OVERLAY_VIEW_H_
#define CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_OVERLAY_VIEW_H_

#include <utility>
#include <vector>

#include "base/functional/callback.h"
#include "chrome/browser/ui/views/frame/yozora_page_view.h"
#include "third_party/blink/public/mojom/page/draggable_region.mojom-forward.h"
#include "third_party/skia/include/core/SkRegion.h"
#include "ui/base/metadata/metadata_header_macros.h"

class BrowserView;

// Yozora's overlay: what its interface shows over the web page. The bar
// addresses are typed into, a notice, the sidebar when it floats in.
//
// A view over a web page takes every press within its bounds, so this one is
// only ever as large as what it is showing, and a single point when it shows
// nothing: the shell says where (see YozoraShellView), and the window's
// layout puts it there. It is see-through wherever the overlay page draws
// nothing.
class YozoraOverlayView : public YozoraPageView {
  METADATA_HEADER(YozoraOverlayView, YozoraPageView)

 public:
  explicit YozoraOverlayView(BrowserView* browser_view);
  YozoraOverlayView(const YozoraOverlayView&) = delete;
  YozoraOverlayView& operator=(const YozoraOverlayView&) = delete;
  ~YozoraOverlayView() override;

  // What the overlay's page marks with app-region: drag (the top of the
  // floating sidebar), in this view's coordinates. Not used as a real title
  // bar: there the page would get mouse-leave and the sidebar would close.
  // See YozoraShellView::UpdatePageDragAreas.
  const SkRegion& draggable_region() const { return draggable_region_; }
  void set_draggable_region_changed(base::RepeatingClosure changed) {
    draggable_region_changed_ = std::move(changed);
  }

  // content::WebContentsDelegate, by way of views::WebView:
  void DraggableRegionsChanged(
      const std::vector<blink::mojom::DraggableRegionPtr>& regions,
      content::WebContents* contents) override;

 private:
  SkRegion draggable_region_;
  base::RepeatingClosure draggable_region_changed_;
};

#endif  // CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_OVERLAY_VIEW_H_
