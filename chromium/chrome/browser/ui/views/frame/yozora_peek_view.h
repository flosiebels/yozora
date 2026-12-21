// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_PEEK_VIEW_H_
#define CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_PEEK_VIEW_H_

#include "ui/base/metadata/metadata_header_macros.h"
#include "ui/views/controls/webview/webview.h"

namespace content {
class BrowserContext;
class WebContents;
}  // namespace content

// A page shown over the page of the tab in front, without leaving that tab:
// a peek. The page is a tab of the window like any other, only not the one
// in front, so it has everything a tab has; the browser shows the page of
// the tab in front, and this shows one more. Yozora's shell says which tab,
// and where; with no tab to show it is not there.
class YozoraPeekView : public views::WebView {
  METADATA_HEADER(YozoraPeekView, views::WebView)

 public:
  explicit YozoraPeekView(content::BrowserContext* browser_context);
  YozoraPeekView(const YozoraPeekView&) = delete;
  YozoraPeekView& operator=(const YozoraPeekView&) = delete;
  ~YozoraPeekView() override;

  // Shows the page of `contents` with corners of `corner_radius`, or, with
  // none, nothing. The contents are the tab's, not this view's.
  void Show(content::WebContents* contents, float corner_radius);

  // The page being shown, if one is.
  content::WebContents* shown() const { return web_contents(); }
};

#endif  // CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_PEEK_VIEW_H_
