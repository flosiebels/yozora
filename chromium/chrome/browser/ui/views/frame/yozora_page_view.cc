// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_page_view.h"

#include <memory>
#include <utility>

#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/views/frame/browser_view.h"
#include "chrome/browser/ui/views/frame/yozora_shell_view.h"
#include "chrome/browser/ui/webui/webui_embedding_context.h"
#include "content/public/browser/site_instance.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/metadata/metadata_impl_macros.h"

namespace {

// The pages of a window are one program in several places, so they are given
// one process: it is started once and not three times, and holds one copy of
// what they have in common. Another window's have a process of their own.
std::unique_ptr<content::WebContents> BesideShell(BrowserView* browser_view) {
  return content::WebContents::Create(content::WebContents::CreateParams(
      browser_view->GetProfile(),
      browser_view->yozora_shell_view()->web_contents()->GetSiteInstance()));
}

}  // namespace

YozoraPageView::YozoraPageView(BrowserView* browser_view,
                               std::unique_ptr<content::WebContents> page)
    : views::WebView(browser_view->GetProfile()), browser_view_(browser_view) {
  SetOwnedWebContents(std::move(page));
  webui::SetBrowserWindowInterface(GetWebContents(), browser_view->browser());
}

YozoraPageView::YozoraPageView(BrowserView* browser_view, const GURL& url)
    : YozoraPageView(browser_view, BesideShell(browser_view)) {
  url_ = url;
}

YozoraPageView::~YozoraPageView() = default;

void YozoraPageView::Load() {
  if (!url_.is_empty()) {
    LoadInitialURL(std::exchange(url_, GURL()));
  }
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

bool YozoraPageView::CanDragEnter(
    content::WebContents* source,
    const content::DropData& data,
    blink::DragOperationsMask operations_allowed) {
  return false;
}

BEGIN_METADATA(YozoraPageView)
END_METADATA
