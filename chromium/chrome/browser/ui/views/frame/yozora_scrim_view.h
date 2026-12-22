// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_SCRIM_VIEW_H_
#define CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_SCRIM_VIEW_H_

#include "chrome/browser/ui/views/frame/yozora_page_view.h"
#include "ui/base/metadata/metadata_header_macros.h"

class BrowserView;

// Yozora's scrim: what lies between the page of the tab in front and a page
// shown over it in a peek. It dims the page beneath, puts the peek away when
// the dimmed part is pressed, and carries the peek's buttons beside it.
//
// It is a page of its own because of where it has to be: above the web page
// and below the peeked one, which the shell (under everything) and the
// overlay (over everything) are not. It covers the place of the web page
// while there is a peek, and is a single point when there is none.
class YozoraScrimView : public YozoraPageView {
  METADATA_HEADER(YozoraScrimView, YozoraPageView)

 public:
  explicit YozoraScrimView(BrowserView* browser_view);
  YozoraScrimView(const YozoraScrimView&) = delete;
  YozoraScrimView& operator=(const YozoraScrimView&) = delete;
  ~YozoraScrimView() override;
};

#endif  // CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_SCRIM_VIEW_H_
