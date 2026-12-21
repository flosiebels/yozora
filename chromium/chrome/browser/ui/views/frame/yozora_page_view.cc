// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_page_view.h"

#include "base/strings/string_number_conversions.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/views/frame/browser_view.h"
#include "chrome/browser/ui/webui/webui_embedding_context.h"
#include "content/public/browser/web_contents.h"
#include "net/base/url_util.h"
#include "ui/base/metadata/metadata_impl_macros.h"

YozoraPageView::YozoraPageView(BrowserView* browser_view)
    : views::WebView(browser_view->GetProfile()), browser_view_(browser_view) {
  // The page asks which window it is in as soon as it loads, so it is told
  // before it does.
  webui::SetBrowserWindowInterface(GetWebContents(), browser_view->browser());
}

YozoraPageView::~YozoraPageView() = default;

void YozoraPageView::Load(const GURL& url) {
  // The pages of one window talk to each other, and only to each other: each
  // is told which window it is in, by a number that no other window has.
  LoadInitialURL(net::AppendQueryParameter(
      url, "window",
      base::NumberToString(
          browser_view_->browser()->GetSessionID().id())));
}

bool YozoraPageView::HandleKeyboardEvent(
    content::WebContents* source,
    const input::NativeWebKeyboardEvent& event) {
  return unhandled_keyboard_event_handler_.HandleKeyboardEvent(
      event, GetFocusManager());
}

bool YozoraPageView::HandleContextMenu(
    content::RenderFrameHost& render_frame_host,
    const content::ContextMenuParams& params) {
  // Yozora's interface has menus of its own, which it asks the browser to
  // show. A web page's menu (Back, Reload, View Source) has no place in it.
  return true;
}

content::WebContents* YozoraPageView::OpenURLFromTab(
    content::WebContents* source,
    const content::OpenURLParams& params,
    base::OnceCallback<void(content::NavigationHandle&)>
        navigation_handle_callback) {
  return nullptr;
}

bool YozoraPageView::ShouldAllowRendererInitiatedCrossProcessNavigation(
    bool is_outermost_main_frame_navigation) {
  return false;
}

bool YozoraPageView::IsWebContentsCreationOverridden(
    content::RenderFrameHost* opener,
    content::SiteInstance* source_site_instance,
    content::mojom::WindowContainerType window_container_type,
    const GURL& opener_url,
    const std::string& frame_name,
    const GURL& target_url) {
  // Overridden, and with nothing: no window is made.
  return true;
}

bool YozoraPageView::CanDragEnter(content::WebContents* source,
                                  const content::DropData& data,
                                  blink::DragOperationsMask operations_allowed) {
  return false;
}

BEGIN_METADATA(YozoraPageView)
END_METADATA
