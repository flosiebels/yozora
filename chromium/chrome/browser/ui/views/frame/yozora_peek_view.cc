// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_peek_view.h"

#include "content/public/browser/web_contents.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/gfx/geometry/rounded_corners_f.h"
#include "ui/views/controls/native/native_view_host.h"

YozoraPeekView::YozoraPeekView(content::BrowserContext* browser_context)
    : views::WebView(browser_context) {
  SetVisible(false);
}

YozoraPeekView::~YozoraPeekView() = default;

void YozoraPeekView::Show(content::WebContents* contents, float corner_radius) {
  if (contents != web_contents()) {
    SetWebContents(contents);
  }
  SetVisible(contents != nullptr);
  if (contents) {
    holder()->SetNativeViewCornerRadii(gfx::RoundedCornersF(corner_radius));
  }
}

BEGIN_METADATA(YozoraPeekView)
END_METADATA
