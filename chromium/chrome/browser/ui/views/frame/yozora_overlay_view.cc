// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_overlay_view.h"

#include "chrome/common/webui_url_constants.h"
#include "content/public/browser/web_contents.h"
#include "third_party/blink/public/mojom/page/draggable_region.mojom.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/gfx/draggable_region.h"
#include "url/gurl.h"

YozoraOverlayView::YozoraOverlayView(BrowserView* browser_view)
    : YozoraPageView(browser_view) {
  // The web page shows through wherever the overlay draws nothing.
  GetWebContents()->SetPageBaseBackgroundColor(SK_ColorTRANSPARENT);
  GetWebContents()->SetSupportsDraggableRegions(true);
  Load(GURL(chrome::kChromeUIYozoraOverlayURL));
}

YozoraOverlayView::~YozoraOverlayView() = default;

void YozoraOverlayView::DraggableRegionsChanged(
    const std::vector<blink::mojom::DraggableRegionPtr>& regions,
    content::WebContents* contents) {
  draggable_region_ = gfx::DraggableRegionsToSkRegion(regions);
  if (draggable_region_changed_) {
    draggable_region_changed_.Run();
  }
}

BEGIN_METADATA(YozoraOverlayView)
END_METADATA
