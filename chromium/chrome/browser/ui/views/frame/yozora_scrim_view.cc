// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_scrim_view.h"

#include "chrome/common/webui_url_constants.h"
#include "content/public/browser/web_contents.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "url/gurl.h"

YozoraScrimView::YozoraScrimView(BrowserView* browser_view)
    : YozoraPageView(browser_view) {
  // The web page shows through, dimmed as far as the scrim page dims it.
  GetWebContents()->SetPageBaseBackgroundColor(SK_ColorTRANSPARENT);
  Load(GURL(chrome::kChromeUIYozoraScrimURL));
}

YozoraScrimView::~YozoraScrimView() = default;

BEGIN_METADATA(YozoraScrimView)
END_METADATA
