// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_PAGE_VIEW_H_
#define CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_PAGE_VIEW_H_

#include <memory>
#include <string>

#include "base/functional/callback_forward.h"
#include "base/memory/raw_ptr.h"
#include "ui/base/metadata/metadata_header_macros.h"
#include "ui/views/controls/webview/unhandled_keyboard_event_handler.h"
#include "ui/views/controls/webview/webview.h"
#include "url/gurl.h"

class BrowserView;

// A page of Yozora's own interface, as a view of the browser window. What
// the shell and the overlay have in common: each is one page of
// chrome://yozora-shell, told which window it is in, and held to being that
// page and nothing else.
class YozoraPageView : public views::WebView {
  METADATA_HEADER(YozoraPageView, views::WebView)

 public:
  YozoraPageView(const YozoraPageView&) = delete;
  YozoraPageView& operator=(const YozoraPageView&) = delete;
  ~YozoraPageView() override;

  // Begins to load the page, unless that has been done.
  void Load();

  // content::WebContentsDelegate, by way of views::WebView:
  bool HandleKeyboardEvent(content::WebContents* source,
                           const input::NativeWebKeyboardEvent& event) override;
  bool HandleContextMenu(content::RenderFrameHost& render_frame_host,
                         const content::ContextMenuParams& params) override;
  // The page is itself and nothing else: it does not go to another address,
  // open a window, or take what is dropped on it as somewhere to go.
  content::WebContents* OpenURLFromTab(
      content::WebContents* source,
      const content::OpenURLParams& params,
      base::OnceCallback<void(content::NavigationHandle&)>
          navigation_handle_callback) override;
  bool ShouldAllowRendererInitiatedCrossProcessNavigation(
      bool is_outermost_main_frame_navigation) override;
  bool IsWebContentsCreationOverridden(
      content::RenderFrameHost* opener,
      content::SiteInstance* source_site_instance,
      content::mojom::WindowContainerType window_container_type,
      const GURL& opener_url,
      const std::string& frame_name,
      const GURL& target_url) override;
  bool CanDragEnter(content::WebContents* source,
                    const content::DropData& data,
                    blink::DragOperationsMask operations_allowed) override;

 protected:
  // Shows `page`, which is loading: the shell's (see yozora::TakeShell).
  YozoraPageView(BrowserView* browser_view,
                 std::unique_ptr<content::WebContents> page);
  // Shows the page at `url`, once it is loaded. For the pages beside the
  // shell, which are given its process.
  YozoraPageView(BrowserView* browser_view, const GURL& url);

  BrowserView* browser_view() { return browser_view_; }

 private:
  raw_ptr<BrowserView> browser_view_;
  // The page that is still to be loaded, if it is.
  GURL url_;

  // Keys the page has no use for are the window's: the browser's shortcuts
  // work with the keyboard in Yozora's interface as they do with it in a web
  // page.
  views::UnhandledKeyboardEventHandler unhandled_keyboard_event_handler_;
};

#endif  // CHROME_BROWSER_UI_VIEWS_FRAME_YOZORA_PAGE_VIEW_H_
