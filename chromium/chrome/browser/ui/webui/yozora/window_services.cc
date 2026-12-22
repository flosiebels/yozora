// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/window_controller.h"

#include <algorithm>
#include <array>
#include <cstddef>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/auto_reset.h"
#include "base/barrier_callback.h"
#include "base/build_time.h"
#include "base/containers/flat_map.h"
#include "base/containers/flat_set.h"
#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/no_destructor.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/bind_post_task.h"
#include "base/task/sequenced_task_runner.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/autocomplete/chrome_autocomplete_provider_client.h"
#include "chrome/browser/autocomplete/chrome_autocomplete_scheme_classifier.h"
#include "chrome/browser/bookmarks/bookmark_model_factory.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/download/download_item_model.h"
#include "chrome/browser/history/top_sites_factory.h"
#include "chrome/browser/lifetime/application_lifetime.h"
#include "chrome/browser/media/webrtc/media_capture_devices_dispatcher.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/browser/profiles/profile_window.h"
#include "chrome/browser/resource_coordinator/lifecycle_unit_state.mojom.h"
#include "chrome/browser/resource_coordinator/tab_lifecycle_unit_external.h"
#include "chrome/browser/search_engines/template_url_service_factory.h"
#include "chrome/browser/sessions/session_service.h"
#include "chrome/browser/sessions/session_service_factory.h"
#include "chrome/browser/shell_integration.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/browser_window/public/create_browser_window.h"
#include "chrome/browser/ui/bubble_anchor_util.h"
#include "chrome/browser/ui/exclusive_access/exclusive_access_manager.h"
#include "chrome/browser/ui/exclusive_access/fullscreen_controller.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/page_info/page_info_dialog.h"
#include "chrome/browser/ui/simple_message_box.h"
#include "chrome/browser/ui/tabs/split_tab_metrics.h"
#include "chrome/browser/ui/tabs/tab_muted_utils.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/webui/yozora/yozora_early_shell.h"
#include "chrome/browser/ui/webui/yozora/yozora_find_text.h"
#include "chrome/browser/ui/webui/yozora/yozora_links.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell_host.h"
#include "chrome/browser/ui/webui/yozora/yozora_updater.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/common/chrome_isolated_world_ids.h"
#include "chrome/common/pref_names.h"
#include "chrome/grit/yozora_shell_resources.h"
#include "components/bookmarks/browser/bookmark_model.h"
#include "components/bookmarks/browser/bookmark_node.h"
#include "components/content_settings/browser/page_specific_content_settings.h"
#include "components/content_settings/core/common/content_settings_types.h"
#include "components/download/public/common/download_item.h"
#include "components/find_in_page/find_notification_details.h"
#include "components/find_in_page/find_types.h"
#include "components/history/core/browser/history_types.h"
#include "components/history/core/browser/top_sites.h"
#include "components/infobars/content/content_infobar_manager.h"
#include "components/infobars/core/confirm_infobar_delegate.h"
#include "components/infobars/core/infobar.h"
#include "components/infobars/core/infobar_delegate.h"
#include "components/omnibox/browser/autocomplete_controller.h"
#include "components/omnibox/browser/autocomplete_controller_config.h"
#include "components/omnibox/browser/autocomplete_enums.h"
#include "components/omnibox/browser/autocomplete_input.h"
#include "components/omnibox/browser/autocomplete_match.h"
#include "components/omnibox/browser/autocomplete_match_type.h"
#include "components/omnibox/browser/autocomplete_provider.h"
#include "components/omnibox/browser/autocomplete_result.h"
#include "components/prefs/pref_service.h"
#include "components/search_engines/template_url.h"
#include "components/sessions/content/session_tab_helper.h"
#include "components/sessions/core/session_id.h"
#include "components/split_tabs/split_tab_id.h"
#include "components/split_tabs/split_tab_visual_data.h"
#include "components/tabs/public/split_tab_data.h"
#include "components/tabs/public/tab_interface.h"
#include "components/version_info/version_info.h"
#include "components/viz/common/frame_sinks/copy_output_result.h"
#include "components/zoom/zoom_controller.h"
#include "content/public/browser/browser_thread.h"
#include "content/public/browser/download_manager.h"
#include "content/public/browser/host_zoom_map.h"
#include "content/public/browser/media_session.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/referrer.h"
#include "extensions/browser/extension_action.h"
#include "mojo/public/cpp/bindings/callback_helpers.h"
#include "third_party/blink/public/mojom/frame/user_activation_notification_type.mojom.h"
#include "third_party/metrics_proto/omnibox_event.pb.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "ui/base/base_window.h"
#include "ui/base/clipboard/clipboard_buffer.h"
#include "ui/base/clipboard/scoped_clipboard_writer.h"
#include "ui/base/mojom/window_open_disposition.mojom.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/resource/resource_bundle.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/size.h"
#include "url/gurl.h"
#include "url/url_constants.h"

namespace yozora {

namespace {

// The most text suggestions are looked up for, in bytes.
constexpr size_t kMaxSuggestionText = 512;

// How long a search engine has to answer with its suggestions.
constexpr base::TimeDelta kSearchSuggestionsTimeout = base::Milliseconds(1500);

// Stands for what is searched for in a search address, while the browser
// makes the address: letters only, so that it comes out as it went in.
constexpr std::string_view kSearchWords = "yozorasearchwords";

// Whether the shell has just been told to quit (see WindowController::Quit):
// the question of whether to is then not put a second time.
bool g_quit_answered = false;

// The shell of each window that has one running, to hand commands to.
base::flat_map<BrowserWindowInterface*, WindowController*>& Handlers() {
  static base::NoDestructor<
      base::flat_map<BrowserWindowInterface*, WindowController*>>
      handlers;
  return *handlers;
}

// The little windows there are, each with the space it was opened from and
// whether it was opened without a page: see OpenLittleWindow. By the
// window's number, which no later window has.
struct LittleWindow {
  std::string origin_space;
  bool empty = false;
  // Takes the window off the list when it has closed. Not when its shell
  // goes: a shell page that is loaded again is still the shell of a little
  // window.
  base::CallbackListSubscription closed;
};
base::flat_map<SessionID, LittleWindow>& LittleWindows() {
  static base::NoDestructor<base::flat_map<SessionID, LittleWindow>> little;
  return *little;
}

bool IsLittle(BrowserWindowInterface* browser) {
  return LittleWindows().contains(browser->GetSessionID());
}

// The ordinary window of `profile` that was last in use: one with a sidebar,
// where tabs are kept. None if it has none open.
BrowserWindowInterface* OrdinaryWindowOf(Profile* profile) {
  BrowserWindowInterface* ordinary = nullptr;
  ForEachCurrentBrowserWindowInterfaceOrderedByActivation(
      [&](BrowserWindowInterface* browser) {
        if (browser->GetType() == BrowserWindowInterface::TYPE_NORMAL &&
            browser->GetProfile() == profile && !IsLittle(browser)) {
          ordinary = browser;
          return false;
        }
        return true;
      });
  return ordinary;
}

// Has `then` run with an ordinary window of `profile`: the one last in use,
// or, if it has none open, one that the browser opens for it the way it
// opens a profile's window from its own menu. `then` is run once that
// window is there, and with no window if none could be opened.
void WithOrdinaryWindow(
    Profile* profile,
    base::OnceCallback<void(BrowserWindowInterface*)> then) {
  if (BrowserWindowInterface* const open = OrdinaryWindowOf(profile)) {
    std::move(then).Run(open);
    return;
  }
  profiles::SwitchToProfile(profile->GetPath(), /*always_create=*/true,
                            std::move(then));
}

constexpr gfx::Size kLittleSize(960, 680);

// An address the shell may have a window open: one a person could have
// typed, and never a script.
bool IsToOpen(const std::optional<GURL>& url) {
  return url && url->is_valid() && !url->SchemeIs(url::kJavaScriptScheme);
}

// The update card was asked for while no window could show it.
bool g_reveal_update = false;

bool HasSidebar(BrowserWindowInterface* browser) {
  return browser->GetType() == BrowserWindowInterface::TYPE_NORMAL &&
         !browser->GetProfile()->IsOffTheRecord() && !IsLittle(browser);
}

}  // namespace

WindowController::WindowController(BrowserWindowInterface* browser,
                                   content::WebContents* frame,
                                   content::WebContents* overlay,
                                   content::WebContents* scrim)
    : shell_contents_(frame),
      browser_(browser),
      workspace_(*browser),
      overlay_(overlay->GetWeakPtr()),
      scrim_(scrim->GetWeakPtr()) {
  Handlers()[browser_] = this;
  if (ShellInWaiting* const early = ShellInWaiting::FromWebContents(frame)) {
    if (early->handler) {
      receivers_.Add(this, std::move(early->handler), Surface::kFrame);
    }
    frame->RemoveUserData(ShellInWaiting::UserDataKey());
  }
  if (HasSidebar(browser_)) {
    revealed_for_update_ = floating_ = std::exchange(g_reveal_update, false);
  }
  workspace_.on_error_ =
      base::BindRepeating(&WindowController::Toast, weak_factory_.GetWeakPtr());
  workspace_changed_ = workspace_.Observe(
      base::BindRepeating(&WindowController::Schedule, base::Unretained(this)));
  update_changed_ = ObserveUpdates(
      base::BindRepeating(&WindowController::Schedule, base::Unretained(this)));
  became_active_ = browser_->RegisterDidBecomeActive(base::BindRepeating(
      &WindowController::OnWindowStateChanged, base::Unretained(this)));
  became_inactive_ = browser_->RegisterDidBecomeInactive(base::BindRepeating(
      &WindowController::OnWindowStateChanged, base::Unretained(this)));
  if (ExclusiveAccessManager* const exclusive =
          ExclusiveAccessManager::From(browser_)) {
    fullscreen_changed_ =
        exclusive->fullscreen_controller()->RegisterOnFullscreenStateChanged(
            base::BindRepeating(&WindowController::OnWindowStateChanged,
                                base::Unretained(this), browser_));
  }
  zoom_changed_ =
      content::HostZoomMap::GetDefaultForBrowserContext(browser_->GetProfile())
          ->AddZoomLevelChangedCallback(base::BindRepeating(
              [](WindowController* self,
                 const content::HostZoomMap::ZoomLevelChange& change) {
                self->Schedule();
              },
              base::Unretained(this)));
  capture_ = MediaCaptureDevicesDispatcher::GetInstance()
                 ->GetMediaStreamCaptureIndicator();
  capture_->AddObserver(this);
  if (extensions::ExtensionActionDispatcher* const actions =
          extensions::ExtensionActionDispatcher::Get(browser_->GetProfile())) {
    blocker_button_.Observe(actions);
  }
  if (extensions::ExtensionRegistry* const registry =
          extensions::ExtensionRegistry::Get(browser_->GetProfile())) {
    extensions_.Observe(registry);
  }
  if (ToolbarActionsModel* const toolbar_actions =
          ToolbarActionsModel::Get(browser_->GetProfile())) {
    pinned_buttons_.Observe(toolbar_actions);
  }
  if (bookmarks::BookmarkModel* const bookmark_model =
          BookmarkModelFactory::GetForBrowserContext(browser_->GetProfile())) {
    bookmark_model_.Observe(bookmark_model);
  }
  if (TemplateURLService* const search_engines =
          TemplateURLServiceFactory::GetForProfile(browser_->GetProfile())) {
    search_engines_.Observe(search_engines);
  }
}
WindowController::~WindowController() {
  const auto found = Handlers().find(browser_);
  if (found != Handlers().end() && found->second == this) {
    Handlers().erase(found);
  }
  if (search_) {
    search_->RemoveObserver(this);
  }
  capture_->RemoveObserver(this);
}

// Registration is by browser-owned WebContents identity. A copied URL or
// window number in an ordinary tab grants no frame authority.
bool WindowController::IsSurface(content::WebContents* c) {
  for (const auto& [browser, window] : Handlers()) {
    if (window->shell_contents_ == c || window->overlay_.get() == c ||
        window->scrim_.get() == c)
      return true;
  }
  return ShellInWaiting::FromWebContents(c);
}

void WindowController::Bind(
    content::WebContents* c,
    mojo::PendingReceiver<mojom::SurfaceHandler> receiver) {
  for (const auto& [browser, window] : Handlers()) {
    std::optional<Surface> surface;
    if (window->shell_contents_ == c)
      surface = Surface::kFrame;
    else if (window->overlay_.get() == c)
      surface = Surface::kOverlay;
    else if (window->scrim_.get() == c)
      surface = Surface::kScrim;
    if (surface) {
      window->receivers_.Add(window, std::move(receiver), *surface);
      return;
    }
  }
  if (ShellInWaiting* const early = ShellInWaiting::FromWebContents(c)) {
    early->handler = std::move(receiver);
  }
}

bool WindowController::IsLittleWindow(BrowserWindowInterface* browser) {
  return IsLittle(browser);
}

std::string WindowController::Accent(BrowserWindowInterface* browser) {
  const auto it = Handlers().find(browser);
  if (it == Handlers().end())
    return {};
  auto* host = ShellHost::FromWebContents(it->second->shell_contents_);
  return host ? host->GetAccentColor() : std::string();
}

bool WindowController::TakeCommand(BrowserWindowInterface* browser, int code) {
  const auto it = Handlers().find(browser);
  return it != Handlers().end() && it->second->Connected() &&
         it->second->Command(code);
}

// static
bool WindowController::RevealUpdate() {
  WindowController* found = nullptr;
  ForEachCurrentBrowserWindowInterfaceOrderedByActivation(
      [&](BrowserWindowInterface* browser) {
        const auto it = Handlers().find(browser);
        if (it != Handlers().end() && HasSidebar(browser)) {
          found = it->second;
        }
        return !found;
      });
  if (!found) {
    g_reveal_update = true;
    return false;
  }
  if (ui::BaseWindow* const window = found->browser_->GetWindow()) {
    if (window->IsMinimized()) {
      window->Restore();
    }
    window->Activate();
  }
  if (!found->floating_) {
    found->revealed_for_update_ = found->floating_ = true;
    found->instant_ = false;
  }
  found->Schedule();
  return true;
}

bool WindowController::RouteLink(const GURL& url) {
  if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS())
    return false;
  auto* browser = GetLastActiveBrowserWindowInterfaceWithAnyProfile();
  if (!browser || browser->GetProfile()->IsOffTheRecord())
    return false;
  auto it = Handlers().find(OrdinaryWindowOf(browser->GetProfile()));
  if (it == Handlers().end())
    return false;
  auto* window = it->second;
  auto& workspace = window->workspace_;
  const auto routed = workspace.state().RouteFor(url);
  if (!routed.empty()) {
    workspace.Select(routed, url);
    return true;
  }
  if (workspace.state()
          .data()
          .FindBoolByDottedPath("settings.littleWindows")
          .value_or(false)) {
    window->OpenLittleWindow(url, workspace.current());
    return true;
  }
  return false;
}

bool TakeOutsideLink(const GURL& url) {
  return WindowController::RouteLink(url);
}

tabs::TabInterface* WindowController::Tab(const std::string& id) const {
  const int index = workspace_.FindTab(id);
  return index == TabStripModel::kNoTab
             ? nullptr
             : browser_->GetTabStripModel()->GetTabAtIndex(index);
}

void WindowController::ShowMenu(std::vector<mojom::MenuItemPtr> items,
                                ShowMenuCallback callback) {
  ShellHost* const host = ShellHost::FromWebContents(shell_contents_);
  if (!host) {
    std::move(callback).Run(std::nullopt);
    return;
  }
  host->ShowMenu(std::move(items), std::move(callback));
}

void WindowController::Confirm(const std::string& title,
                               const std::string& message,
                               ConfirmCallback callback) {
  ui::BaseWindow* const window = browser_->GetWindow();
  chrome::ShowQuestionMessageBoxAsync(
      window ? window->GetNativeWindow() : gfx::NativeWindow(),
      base::UTF8ToUTF16(title), base::UTF8ToUTF16(message),
      base::BindOnce(
          [](ConfirmCallback callback, chrome::MessageBoxResult result) {
            std::move(callback).Run(result == chrome::MESSAGE_BOX_RESULT_YES);
          },
          std::move(callback)));
}

content::WebContents* WindowController::TabContents(
    const std::string& tab_id) const {
  tabs::TabInterface* const tab = Tab(tab_id);
  return tab ? tab->GetContents() : nullptr;
}

void WindowController::SplitTabs(const std::string& tab_id,
                                 const std::string& other_tab_id,
                                 SplitTabsCallback callback) {
  TabStripModel* const model = browser_->GetTabStripModel();
  const tabs::TabInterface* const tab = Tab(tab_id);
  const tabs::TabInterface* const other = Tab(other_tab_id);
  const int index = tab ? model->GetIndexOfTab(tab) : TabStripModel::kNoTab;
  const int other_index =
      other ? model->GetIndexOfTab(other) : TabStripModel::kNoTab;
  // Two different tabs of this window, neither beside another already.
  if (index == TabStripModel::kNoTab || other_index == TabStripModel::kNoTab ||
      index == other_index || model->GetSplitForTab(index) ||
      model->GetSplitForTab(other_index) ||
      !workspace_.CanSplit(tab->GetContents(), other->GetContents())) {
    std::move(callback).Run(false);
    return;
  }
  const split_tabs::SplitTabId split = model->AddToNewSplit(
      {index, other_index},
      split_tabs::SplitTabVisualData(split_tabs::SplitTabLayout::kSideBySide),
      split_tabs::SplitTabCreatedSource::kTabContextMenu);
  // The browser puts the two in the order it has them in; the shell said
  // which goes first.
  if (const split_tabs::SplitTabData* const data = model->GetSplitData(split)) {
    const std::vector<tabs::TabInterface*> members = data->ListTabs();
    if (!members.empty() && members.front() != tab) {
      model->ReverseTabsInSplit(split);
    }
  }
  std::move(callback).Run(true);
}

void WindowController::UnsplitTab(const std::string& tab_id) {
  TabStripModel* const model = browser_->GetTabStripModel();
  const tabs::TabInterface* const tab = Tab(tab_id);
  const int index = tab ? model->GetIndexOfTab(tab) : TabStripModel::kNoTab;
  if (index == TabStripModel::kNoTab) {
    return;
  }
  if (const std::optional<split_tabs::SplitTabId> split =
          model->GetSplitForTab(index)) {
    model->RemoveSplit(*split);
  }
}

void WindowController::SetSplitRatio(const std::string& tab_id, double ratio) {
  TabStripModel* const model = browser_->GetTabStripModel();
  const tabs::TabInterface* const tab = Tab(tab_id);
  const int index = tab ? model->GetIndexOfTab(tab) : TabStripModel::kNoTab;
  if (index == TabStripModel::kNoTab || !(ratio > 0.0 && ratio < 1.0)) {
    return;
  }
  if (const std::optional<split_tabs::SplitTabId> split =
          model->GetSplitForTab(index)) {
    // The window does not let a page be made narrower than can be used,
    // whatever is asked for.
    model->UpdateSplitRatio(*split, ratio);
  }
}

namespace {

// The script itself, which the browser has among its resources.
int ResourceOf(mojom::PageScript script) {
  switch (script) {
    case mojom::PageScript::kReadable:
      return IDR_YOZORA_SHELL_PAGE_READABLE_JS;
    case mojom::PageScript::kReader:
      return IDR_YOZORA_SHELL_PAGE_READER_JS;
    case mojom::PageScript::kPictureInPicture:
      return IDR_YOZORA_SHELL_PAGE_PIP_JS;
  }
}

// What a script came to, as the shell is told it.
std::string AnswerOf(const base::Value& value) {
  if (value.is_bool()) {
    return value.GetBool() ? "true" : "false";
  }
  return value.is_string() ? value.GetString() : std::string();
}

}  // namespace

void WindowController::RunPageScript(const std::string& tab_id,
                                     mojom::PageScript script,
                                     RunPageScriptCallback callback) {
  content::WebContents* const contents = TabContents(tab_id);
  if (!contents || !contents->GetLastCommittedURL().SchemeIsHTTPOrHTTPS() ||
      !contents->GetPrimaryMainFrame()->IsRenderFrameLive()) {
    std::move(callback).Run(std::string());
    return;
  }
  // A page that goes away before its script has answered answers nothing.
  callback = mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                         std::string());
  const std::u16string source = base::UTF8ToUTF16(
      ui::ResourceBundle::GetSharedInstance().LoadDataResourceString(
          ResourceOf(script)));
  // In a world of its own: the page's scripts cannot reach into it, nor can
  // it be misled by what they have done to the page's own objects.
  content::RenderFrameHost* const main_frame = contents->GetPrimaryMainFrame();
  if (script != mojom::PageScript::kPictureInPicture) {
    main_frame->ExecuteJavaScriptInIsolatedWorld(
        source,
        base::BindOnce(
            [](RunPageScriptCallback callback, base::Value value) {
              std::move(callback).Run(AnswerOf(value));
            },
            std::move(callback)),
        ISOLATED_WORLD_ID_CHROME_INTERNAL);
    return;
  }

  // A video may be in any frame of the page, and a page lets its video float
  // only when asked by its user, which is what this is.
  std::vector<content::RenderFrameHost*> frames;
  main_frame->ForEachRenderFrameHost(
      [&frames](content::RenderFrameHost* frame) {
        if (frame->IsRenderFrameLive()) {
          frames.push_back(frame);
        }
      });
  auto answers = base::BarrierCallback<base::Value>(
      frames.size(),
      base::BindOnce(
          [](RunPageScriptCallback callback, std::vector<base::Value> values) {
            const bool found =
                std::ranges::any_of(values, [](const base::Value& value) {
                  return value.is_bool() && value.GetBool();
                });
            std::move(callback).Run(found ? "true" : "false");
          },
          std::move(callback)));
  for (content::RenderFrameHost* const frame : frames) {
    frame->NotifyUserActivation(
        blink::mojom::UserActivationNotificationType::kInteraction);
    frame->ExecuteJavaScriptInIsolatedWorld(source, answers,
                                            ISOLATED_WORLD_ID_CHROME_INTERNAL);
  }
}

void WindowController::FindInTab(const std::string& tab_id,
                                 const std::string& text,
                                 bool forward) {
  content::WebContents* const contents = TabContents(tab_id);
  find_in_page::FindTabHelper* const finder =
      contents ? find_in_page::FindTabHelper::FromWebContents(contents)
               : nullptr;
  if (!finder || text.empty() || text.size() > kMaxSuggestionText) {
    return;
  }
  if (!finding_.IsObservingSource(finder)) {
    finding_.AddObservation(finder);
  }
  // What is looked for becomes the text the whole machine is looking for,
  // as with the browser's own find bar: the next program asked to find
  // again finds this. A private window leaves no such trace.
  if (!browser_->GetProfile()->IsOffTheRecord()) {
    SetSharedFindText(text);
  }
  // The browser's own finder, as its own find bar drives it: the marks in
  // the page and the count are the browser's.
  finder->StartFinding(base::UTF8ToUTF16(text), forward,
                       /*case_sensitive=*/false, /*find_match=*/true);
}

void WindowController::StopFinding(const std::string& tab_id,
                                   bool keep_selection) {
  content::WebContents* const contents = TabContents(tab_id);
  find_in_page::FindTabHelper* const finder =
      contents ? find_in_page::FindTabHelper::FromWebContents(contents)
               : nullptr;
  if (!finder) {
    return;
  }
  finder->StopFinding(keep_selection ? find_in_page::SelectionAction::kKeep
                                     : find_in_page::SelectionAction::kClear);
  if (finding_.IsObservingSource(finder)) {
    finding_.RemoveObservation(finder);
  }
}

void WindowController::OnFindResultAvailable(
    content::WebContents* web_contents) {
  const tabs::TabInterface* const tab =
      tabs::TabInterface::MaybeGetFromContents(web_contents);
  const find_in_page::FindTabHelper* const finder =
      find_in_page::FindTabHelper::FromWebContents(web_contents);
  if (!tab || !finder) {
    return;
  }
  const find_in_page::FindNotificationDetails& result = finder->find_result();
  if (find_.open() && !find_.text().empty() &&
      web_contents == browser_->GetTabStripModel()->GetActiveWebContents()) {
    matches_ = std::max(result.number_of_matches(), 0);
    match_ = std::max(result.active_match_ordinal(), 0);
    Schedule();
  }
}

void WindowController::OnFindTabHelperDestroyed(
    find_in_page::FindTabHelper* helper) {
  if (finding_.IsObservingSource(helper)) {
    finding_.RemoveObservation(helper);
  }
}

void WindowController::OnExtensionActionUpdated(
    extensions::ExtensionAction* extension_action,
    content::WebContents* web_contents,
    content::BrowserContext* browser_context) {
  // A button changed for every tab, or for the one in front: what the shell
  // shows of the buttons may have.
  if (!web_contents ||
      web_contents == browser_->GetTabStripModel()->GetActiveWebContents()) {
    ExtensionButtonsChanged();
  }
}

void WindowController::OnShuttingDown() {
  blocker_button_.Reset();
}

void WindowController::ShowSiteInfo() {
  content::WebContents* const contents =
      browser_->GetTabStripModel()->GetActiveWebContents();
  if (!contents) {
    return;
  }
  // Where the browser hangs it in a window without an address bar is the
  // window's to say: see bubble_anchor_util::GetPageInfoAnchorRect().
  ShowPageInfoDialog(contents, base::DoNothing(),
                     bubble_anchor_util::Anchor::kLocationBar);
}

void WindowController::ShowBlockedPopups() {
  content::WebContents* const contents =
      browser_->GetTabStripModel()->GetActiveWebContents();
  ShellHost* const host = ShellHost::FromWebContents(shell_contents_);
  if (contents && host) {
    host->ShowBlockedPopups(contents);
  }
}
void WindowController::BookmarkModelChanged() {
  Schedule();
}

void WindowController::BookmarkModelBeingDeleted() {
  bookmark_model_.Reset();
}

// static
bool WindowController::TakeTargetURL(BrowserWindowInterface* browser,
                                     const GURL& url) {
  const auto found = Handlers().find(browser);
  if (found == Handlers().end()) {
    return false;
  }
  auto* window = found->second;
  auto text = LinkPreview(url);
  if (text != window->hovered_) {
    window->hovered_ = std::move(text);
    window->Schedule();
  }
  return true;
}

// static
bool WindowController::TakeEscape(BrowserWindowInterface* browser) {
  const auto found = Handlers().find(browser);
  if (found == Handlers().end()) {
    return false;
  }
  ShellHost* const host =
      ShellHost::FromWebContents(found->second->shell_contents_);
  if (!host || !host->IsPeeking()) {
    return false;
  }
  found->second->EndPeek(false, false);
  return true;
}

// static
bool WindowController::TakePeek(BrowserWindowInterface* browser,
                                content::WebContents* source,
                                const GURL& url) {
  const auto found = Handlers().find(browser);
  if (found == Handlers().end() || !url.SchemeIsHTTPOrHTTPS()) {
    return false;
  }
  const tabs::TabInterface* const tab =
      tabs::TabInterface::MaybeGetFromContents(source);
  if (!tab || tab->GetBrowserWindowInterface() != browser) {
    return false;
  }
  if (source != browser->GetTabStripModel()->GetActiveWebContents())
    return false;
  found->second->Peek(url);
  return true;
}

void WindowController::ToggleMute(const std::string& tab_id) {
  auto* contents = TabContents(tab_id);
  auto it = workspace_.tabs_.find(contents);
  if (!contents || it == workspace_.tabs_.end())
    return;
  auto& info = it->second;
  info.requested_mute = !info.requested_mute.value_or(info.muted);
  SetTabAudioMuted(contents, *info.requested_mute,
                   TabMutedReason::kAudioIndicator, std::string());
  Schedule();
}

void WindowController::SetTabPlaying(const std::string& tab_id, bool playing) {
  content::WebContents* const contents = TabContents(tab_id);
  content::MediaSession* const session =
      contents ? content::MediaSession::GetIfExists(contents) : nullptr;
  if (!session) {
    return;
  }
  if (playing) {
    session->Resume(content::MediaSession::SuspendType::kUI);
  } else {
    session->Suspend(content::MediaSession::SuspendType::kUI);
  }
}

void WindowController::GetSuggestions(const std::string& text,
                                      GetSuggestionsCallback callback) {
  std::vector<mojom::PageSuggestionPtr> pages;
  // What is typed into the bar is short; a page cannot make the browser
  // search its history for a book.
  if (text.empty() || text.size() > kMaxSuggestionText) {
    std::move(callback).Run(std::move(pages));
    return;
  }

  Profile* const profile = browser_->GetProfile();
  if (!autocomplete_) {
    // Bookmarks and history only: no search engine, no other service. These
    // look at what the browser has on this machine and nowhere else.
    AutocompleteControllerConfig config;
    config.provider_types =
        static_cast<int>(AutocompleteProvider::Type::kBookmark |
                         AutocompleteProvider::Type::kHistoryQuick |
                         AutocompleteProvider::Type::kHistoryUrl);
    autocomplete_ = std::make_unique<AutocompleteController>(
        std::make_unique<ChromeAutocompleteProviderClient>(profile), config);
  }

  AutocompleteInput input(base::UTF8ToUTF16(text),
                          metrics::OmniboxEventProto::OTHER,
                          ChromeAutocompleteSchemeClassifier(profile));
  // Only what can be answered at once: the shell asks again with every key,
  // and shows what it has straight away.
  input.set_omit_asynchronous_matches(true);
  // Completing what is typed in the field is the shell's to do.
  input.set_prevent_inline_autocomplete(true);
  autocomplete_->Start(input);

  const bookmarks::BookmarkModel* const bookmark_model =
      BookmarkModelFactory::GetForBrowserContext(profile);
  for (const AutocompleteMatch& match : autocomplete_->result()) {
    // The typed text itself, as an address or a search, is a row the shell
    // makes on its own.
    if (AutocompleteMatch::IsSearchType(match.type) ||
        match.type == omnibox::AutocompleteMatchType::kUrlWhatYouTyped ||
        !match.destination_url.is_valid()) {
      continue;
    }
    auto page = mojom::PageSuggestion::New();
    page->url = match.destination_url;
    page->title = base::UTF16ToUTF8(match.description);
    page->bookmarked =
        match.type == omnibox::AutocompleteMatchType::kBookmarkTitle ||
        (bookmark_model && bookmark_model->IsBookmarked(match.destination_url));
    pages.push_back(std::move(page));
  }
  autocomplete_->Stop(AutocompleteStopReason::kClobbered);
  std::move(callback).Run(std::move(pages));
}

void WindowController::GetTopSites(GetTopSitesCallback callback) {
  Profile* const profile = browser_->GetProfile();
  // A private window does not show where the user usually goes.
  scoped_refptr<history::TopSites> top_sites =
      profile->IsOffTheRecord() ? nullptr
                                : TopSitesFactory::GetForProfile(profile);
  if (!top_sites) {
    std::move(callback).Run({});
    return;
  }
  // The list is worked out now and then, not with every visit. Asking for
  // it is the moment to have it brought up to date, as the browser's own
  // new tab page does: this answer is what was known, the next one is new.
  top_sites->SyncWithHistory();
  // Until the user has been to enough places the browser fills the list up
  // with pages of its own choosing. Those are not places the user goes.
  std::vector<GURL> not_visited;
  for (const history::PrepopulatedPage& page :
       top_sites->GetPrepopulatedPages()) {
    not_visited.push_back(page.most_visited.url);
  }
  top_sites->GetMostVisitedURLs(base::BindOnce(
      [](base::WeakPtr<WindowController> self, std::vector<GURL> not_visited,
         GetTopSitesCallback callback,
         const history::MostVisitedURLList& sites) {
        std::vector<mojom::PageSuggestionPtr> pages;
        // A handler that is gone has no page to answer.
        if (self) {
          for (const history::MostVisitedURL& site : sites) {
            if (std::ranges::contains(not_visited, site.url)) {
              continue;
            }
            auto page = mojom::PageSuggestion::New();
            page->url = site.url;
            page->title = base::UTF16ToUTF8(site.title);
            page->bookmarked = false;
            pages.push_back(std::move(page));
          }
        }
        std::move(callback).Run(std::move(pages));
      },
      weak_factory_.GetWeakPtr(), std::move(not_visited), std::move(callback)));
}

mojom::SearchEnginePtr WindowController::SearchEngine() const {
  auto engine = mojom::SearchEngine::New();
  const TemplateURLService* const service =
      TemplateURLServiceFactory::GetForProfile(browser_->GetProfile());
  const TemplateURL* const provider =
      service ? service->GetDefaultSearchProvider() : nullptr;
  if (!provider) {
    return engine;
  }
  engine->name = base::UTF16ToUTF8(provider->short_name());
  // The address is made by the browser, for a word that stands for what is
  // searched for, and the shell is given it with a place for the words.
  std::string url = provider->url_ref().ReplaceSearchTerms(
      TemplateURLRef::SearchTermsArgs(base::UTF8ToUTF16(kSearchWords)),
      service->search_terms_data());
  if (url.find(kSearchWords) != std::string::npos) {
    base::ReplaceFirstSubstringAfterOffset(&url, 0, kSearchWords, "%s");
    engine->search_url = std::move(url);
  }
  return engine;
}

void WindowController::OnTemplateURLServiceChanged() {
  Schedule();
}
void WindowController::OnTemplateURLServiceShuttingDown() {
  search_engines_.Reset();
}

void WindowController::GetSearchSuggestions(
    const std::string& text,
    GetSearchSuggestionsCallback callback) {
  // A new question is the end of the one before it.
  if (search_callback_) {
    std::move(search_callback_).Run({});
  }
  if (text.empty() || text.size() > kMaxSuggestionText) {
    std::move(callback).Run({});
    return;
  }

  Profile* const profile = browser_->GetProfile();
  if (!search_) {
    // The browser's own means of asking the default search engine. It asks
    // only when the user has suggestions switched on, never from a private
    // window, and not for what looks like an address rather than a search.
    AutocompleteControllerConfig config;
    config.provider_types =
        static_cast<int>(AutocompleteProvider::Type::kSearch);
    search_ = std::make_unique<AutocompleteController>(
        std::make_unique<ChromeAutocompleteProviderClient>(profile), config);
    search_->AddObserver(this);
  }

  search_callback_ = std::move(callback);
  AutocompleteInput input(base::UTF8ToUTF16(text),
                          metrics::OmniboxEventProto::OTHER,
                          ChromeAutocompleteSchemeClassifier(profile));
  input.set_prevent_inline_autocomplete(true);
  search_->Start(input);
  if (search_->done()) {
    // Nothing was asked of anyone: what there is, is there already.
    AnswerSearchSuggestions();
  } else {
    search_timeout_.Start(FROM_HERE, kSearchSuggestionsTimeout, this,
                          &WindowController::AnswerSearchSuggestions);
  }
}

void WindowController::OnResultChanged(AutocompleteController* controller,
                                       bool default_match_changed) {
  if (controller == search_.get() && controller->done()) {
    AnswerSearchSuggestions();
  }
}

void WindowController::AnswerSearchSuggestions() {
  search_timeout_.Stop();
  if (!search_callback_) {
    return;
  }
  std::vector<std::string> suggestions;
  for (const AutocompleteMatch& match : search_->result()) {
    // Searches with the default engine, other than for the text as it was
    // typed, which is a row the shell makes on its own.
    if (!AutocompleteMatch::IsSearchType(match.type) ||
        match.type == omnibox::AutocompleteMatchType::kSearchWhatYouTyped ||
        match.type == omnibox::AutocompleteMatchType::kSearchOtherEngine ||
        match.fill_into_edit.empty()) {
      continue;
    }
    suggestions.push_back(base::UTF16ToUTF8(match.fill_into_edit));
  }
  // Run first: stopping tells of a changed result, which would come here.
  std::move(search_callback_).Run(std::move(suggestions));
  search_->Stop(AutocompleteStopReason::kClobbered);
}

void WindowController::Navigate(const GURL& url) {
  // What is typed is an address or a search, never a script to run in the
  // page that happens to be open.
  if (!url.is_valid() || url.SchemeIs(url::kJavaScriptScheme)) {
    return;
  }
  // As from the browser's own address bar: the visit counts as an address
  // that was typed, which is what the browser later goes by when it ranks
  // the places a user goes to.
  content::OpenURLParams params(
      url, content::Referrer(), ui::mojom::WindowOpenDisposition::kCurrentTab,
      ui::PageTransitionFromInt(ui::PAGE_TRANSITION_TYPED |
                                ui::PAGE_TRANSITION_FROM_ADDRESS_BAR),
      /*is_renderer_initiated=*/false);
  // A hidden new tab keeps an empty window alive. It must not turn into
  // a Back destination when the first real page is opened or kept.
  if (auto* active = browser_->GetTabStripModel()->GetActiveWebContents())
    params.should_replace_current_entry = workspace_.EmptyPage(active);
  browser_->OpenURL(params, /*navigation_handle_callback=*/{});
}

void WindowController::FocusPage() {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->FocusPage();
  }
}

void WindowController::CopyText(const std::string& text) {
  ui::ScopedClipboardWriter(ui::ClipboardBuffer::kCopyPaste)
      .WriteText(base::UTF8ToUTF16(text));
}

void WindowController::OpenLittleWindow(const std::optional<GURL>& url,
                                        const std::string& space_id) {
  BrowserWindowCreateParams params(BrowserWindowInterface::TYPE_NORMAL,
                                   browser_->GetProfile(),
                                   /*from_user_gesture=*/true);
  // A little window is for looking at something and then keeping it or
  // closing it: it is not brought back with the next start, and does not
  // bring back what its profile had open.
  params.omit_from_session_restore = true;
  params.should_trigger_session_restore = false;
  // Over the middle of this window, and not larger than it.
  if (ui::BaseWindow* const window = browser_->GetWindow();
      window && !window->IsMinimized()) {
    gfx::Rect bounds = window->GetBounds();
    bounds.ClampToCenteredSize(kLittleSize);
    params.initial_bounds = bounds;
  } else {
    params.initial_bounds = gfx::Rect(kLittleSize);
  }
  BrowserWindowInterface* const little = CreateBrowserWindow(std::move(params));
  if (!little) {
    return;
  }
  const SessionID number = little->GetSessionID();
  LittleWindows()[number] = {
      space_id, !IsToOpen(url),
      little->RegisterBrowserDidClose(base::BindRepeating(
          [](SessionID number, BrowserWindowInterface* closed) {
            LittleWindows().erase(number);
          },
          number))};
  if (IsToOpen(url)) {
    NavigateParams navigation(little, *url, ui::PAGE_TRANSITION_LINK);
    navigation.disposition =
        ui::mojom::WindowOpenDisposition::kNewForegroundTab;
    ::Navigate(&navigation);
  } else {
    Workspace::AddSpare(little);
  }
  if (ui::BaseWindow* const window = little->GetWindow()) {
    window->Show();
  }
}

bool WindowController::ForwardLittleTabs() {
  // A page can open a foreground or background tab before the next paint.
  // The oldest tab stays in this window. A peek is an overlay, not a tab
  // to keep until the user expands it.
  auto* model = browser_->GetTabStripModel();
  if (model->empty())
    return false;
  if (!little_page_.empty() && !TabContents(little_page_)) {
    if (!peek_.empty() && model->count() == 1) {
      browser_->GetWindow()->Close();
      return true;
    }
    little_page_.clear();
  }
  if (little_page_.empty()) {
    double first = 0;
    for (const auto& [contents, info] : workspace_.tabs_) {
      if (info.id != peek_ && (little_page_.empty() || info.at > first)) {
        first = info.at;
        little_page_ = info.id;
      }
    }
  }
  std::erase_if(forwarding_,
                [this](const auto& id) { return !TabContents(id); });
  for (int i = 0; i < model->count(); ++i) {
    auto* contents = model->GetWebContentsAt(i);
    const auto it = workspace_.tabs_.find(contents);
    if (it == workspace_.tabs_.end())
      continue;
    const auto& id = it->second.id;
    if (id == little_page_ || id == peek_ || !forwarding_.insert(id).second)
      continue;
    // Moving a tab can synchronously remove it from this workspace.
    KeepLittleTab(id, base::BindOnce(
                          [](base::WeakPtr<WindowController> self, bool) {
                            if (self)
                              self->Schedule();
                          },
                          weak_factory_.GetWeakPtr()));
    return true;
  }
  return false;
}

void WindowController::KeepLittleTab(const std::string& tab_id,
                                     KeepLittleTabCallback callback) {
  tabs::TabInterface* const tab = Tab(tab_id);
  TabStripModel* const strip = browser_->GetTabStripModel();
  const int index = tab ? strip->GetIndexOfTab(tab) : TabStripModel::kNoTab;
  if (!IsLittle(browser_) || index == TabStripModel::kNoTab) {
    std::move(callback).Run(false);
    return;
  }
  // Into the ordinary window of this profile that was last in use. If none
  // is open, the browser opens one as it opens a profile's window from its
  // own menu, which is its to fill: with what the profile had open last,
  // where it brings that back.
  WithOrdinaryWindow(
      browser_->GetProfile(),
      base::BindOnce(&WindowController::KeepLittleTabIn,
                     weak_factory_.GetWeakPtr(), tab_id, std::move(callback)));
}

void WindowController::KeepLittleTabIn(const std::string& tab_id,
                                       KeepLittleTabCallback callback,
                                       BrowserWindowInterface* target) {
  // The tab may have been closed while the window was being brought back.
  tabs::TabInterface* const tab = Tab(tab_id);
  const int index = tab ? browser_->GetTabStripModel()->GetIndexOfTab(tab)
                        : TabStripModel::kNoTab;
  if (!target || index == TabStripModel::kNoTab) {
    std::move(callback).Run(false);
    return;
  }
  // Persist the destination before the strip move. The receiving window
  // reads it during insertion and selects that space even if the user
  // switched away while this page was open.
  auto entry = workspace_.tabs_.find(tab->GetContents());
  if (auto* destination = Workspace::From(target);
      destination && entry != workspace_.tabs_.end()) {
    auto& info = entry->second;
    const auto origin = WindowState()->origin_space;
    info.space =
        destination->state().Owns(origin) ? origin : destination->current();
    info.at = destination->FirstPosition();
    workspace_.Remember(tab->GetContents(), info);
  }
  // Answered first: this window, and this handler with it, may be gone once
  // its last tab has left.
  std::move(callback).Run(true);
  chrome::MoveTabsToExistingWindow(browser_, target, {index});
  if (ui::BaseWindow* const window = target->GetWindow()) {
    window->Show();
    window->Activate();
  }
}

namespace {

// The bars the browser has for a tab's page, or null.
infobars::ContentInfoBarManager* BarsOf(content::WebContents* contents) {
  return contents ? infobars::ContentInfoBarManager::FromWebContents(contents)
                  : nullptr;
}

// Whether every bar the browser has for this page is one the shell can be
// told: a message, with up to two buttons and a link. A bar with a view of
// its own kind is not (the one shown while a tab is being shared has
// controls no notice has), and then the browser shows all of the page's
// bars itself, so that none of them is said twice or not at all.
bool CanTellAsNotices(const infobars::ContentInfoBarManager& bars) {
  return std::ranges::all_of(bars.infobars(), [](const auto& infobar) {
    return infobar->delegate()->AsConfirmInfoBarDelegate() != nullptr;
  });
}

uintptr_t KeyOf(const infobars::InfoBar* infobar) {
  return reinterpret_cast<uintptr_t>(infobar);
}

}  // namespace

// static
bool WindowController::ShowsNotices(BrowserWindowInterface* browser,
                                    content::WebContents* contents) {
  const auto found = Handlers().find(browser);
  if (found == Handlers().end() || !found->second->takes_notices_ ||
      !found->second->Connected()) {
    return false;
  }
  const infobars::ContentInfoBarManager* const bars = BarsOf(contents);
  return bars && CanTellAsNotices(*bars);
}

int32_t WindowController::NoticeIdOf(const infobars::InfoBar* infobar) {
  const auto [found, added] = notice_ids_.try_emplace(KeyOf(infobar), 0);
  if (added) {
    found->second = ++last_notice_id_;
  }
  return found->second;
}

void WindowController::CollectNotices(content::WebContents* contents,
                                      FrameState& frame) {
  infobars::ContentInfoBarManager* const bars = BarsOf(contents);
  if (!bars)
    return;
  if (!notices_.IsObservingSource(bars)) {
    notices_.AddObservation(bars);
  }
  if (!takes_notices_) {
    // From now on the shell shows them, and the window stops showing bars.
    takes_notices_ = true;
    if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
      host->LayoutChanged();
    }
  }
  if (CanTellAsNotices(*bars)) {
    for (infobars::InfoBar* infobar : bars->infobars()) {
      const ConfirmInfoBarDelegate* const bar =
          infobar->delegate()->AsConfirmInfoBarDelegate();
      const int buttons = bar->GetButtons();
      auto label = [bar,
                    buttons](ConfirmInfoBarDelegate::InfoBarButton button) {
        return buttons & button ? base::UTF16ToUTF8(bar->GetButtonLabel(button))
                                : std::string();
      };
      frame.notices.emplace_back(
          NoticeIdOf(infobar), base::UTF16ToUTF8(bar->GetMessageText()),
          label(ConfirmInfoBarDelegate::BUTTON_OK),
          label(ConfirmInfoBarDelegate::BUTTON_CANCEL),
          base::UTF16ToUTF8(bar->GetLinkText()), bar->IsCloseable());
    }
  }
}

void WindowController::AnswerNotice(const std::string& tab_id,
                                    int32_t id,
                                    mojom::NoticeAnswer answer) {
  infobars::ContentInfoBarManager* const bars = BarsOf(TabContents(tab_id));
  if (!bars || !CanTellAsNotices(*bars)) {
    return;
  }
  // The bar of that number, if this tab still has it.
  infobars::InfoBar* infobar = nullptr;
  for (infobars::InfoBar* candidate : bars->infobars()) {
    const auto found = notice_ids_.find(KeyOf(candidate));
    if (found != notice_ids_.end() && found->second == id) {
      infobar = candidate;
      break;
    }
  }
  if (!infobar) {
    return;
  }
  // As the bar's own buttons do it: each says whether the bar is done with.
  ConfirmInfoBarDelegate* const bar =
      infobar->delegate()->AsConfirmInfoBarDelegate();
  const int buttons = bar->GetButtons();
  bool done = false;
  switch (answer) {
    case mojom::NoticeAnswer::kAccept:
      if (!(buttons & ConfirmInfoBarDelegate::BUTTON_OK)) {
        return;
      }
      done = bar->Accept();
      break;
    case mojom::NoticeAnswer::kCancel:
      if (!(buttons & ConfirmInfoBarDelegate::BUTTON_CANCEL)) {
        return;
      }
      done = bar->Cancel();
      break;
    case mojom::NoticeAnswer::kLink:
      if (bar->GetLinkText().empty()) {
        return;
      }
      done =
          bar->LinkClicked(ui::mojom::WindowOpenDisposition::kNewForegroundTab);
      break;
    case mojom::NoticeAnswer::kDismiss:
      if (!bar->IsCloseable()) {
        return;
      }
      bar->InfoBarDismissed();
      done = true;
      break;
  }
  if (done) {
    infobar->RemoveSelf();
  }
}

void WindowController::NoticesChanged(infobars::InfoBar* infobar) {
  content::WebContents* const contents =
      infobars::ContentInfoBarManager::WebContentsFromInfoBar(infobar);
  const tabs::TabInterface* const tab =
      contents ? tabs::TabInterface::MaybeGetFromContents(contents) : nullptr;
  if (!tab || tab->GetBrowserWindowInterface() != browser_) {
    return;
  }
  Schedule();
  // Whether the window shows a bar over this page may have changed with it.
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->LayoutChanged();
  }
}

void WindowController::OnInfoBarAdded(infobars::InfoBar* infobar) {
  NoticesChanged(infobar);
}

void WindowController::OnInfoBarRemoved(infobars::InfoBar* infobar,
                                        bool animate) {
  notice_ids_.erase(KeyOf(infobar));
  NoticesChanged(infobar);
}

void WindowController::OnInfoBarReplaced(infobars::InfoBar* old_infobar,
                                         infobars::InfoBar* new_infobar) {
  notice_ids_.erase(KeyOf(old_infobar));
  NoticesChanged(new_infobar);
}

void WindowController::OnManagerWillBeDestroyed(
    infobars::InfoBarManager* manager) {
  if (notices_.IsObservingSource(manager)) {
    notices_.RemoveObservation(manager);
  }
}

void WindowController::ExtensionButtonsChanged() {
  constexpr base::TimeDelta kStill = base::Milliseconds(150);
  extension_buttons_changed_.Start(
      FROM_HERE, kStill,
      base::BindOnce(
          [](base::WeakPtr<WindowController> self) {
            if (self) {
              self->Schedule();
            }
          },
          weak_factory_.GetWeakPtr()));
}

void WindowController::OnToolbarActionAdded(
    const ToolbarActionsModel::ActionId& id) {}

void WindowController::OnToolbarActionRemoved(
    const ToolbarActionsModel::ActionId& id) {}

void WindowController::OnToolbarActionUpdated(
    const ToolbarActionsModel::ActionId& id) {
  // What an extension may do on the site has changed (it was given the
  // page, or told to wait to be pressed): whether its button is dimmed
  // goes by that, and nothing else says so.
  ExtensionButtonsChanged();
}

void WindowController::OnToolbarModelInitialized() {
  ExtensionButtonsChanged();
}

void WindowController::OnToolbarPinnedActionsChanged() {
  // Pinned from the button's own menu: the sidebar's order follows.
  ExtensionButtonsChanged();
}

void WindowController::OnExtensionLoaded(
    content::BrowserContext* browser_context,
    const extensions::Extension* extension) {
  ExtensionButtonsChanged();
}

void WindowController::OnExtensionUnloaded(
    content::BrowserContext* browser_context,
    const extensions::Extension* extension,
    extensions::UnloadedExtensionReason reason) {
  ExtensionButtonsChanged();
}

// static
void WindowController::ExtensionPanelChanged(BrowserWindowInterface* browser,
                                             const std::string& id,
                                             mojom::ExtensionPanelGone gone) {
  const auto found = Handlers().find(browser);
  if (found != Handlers().end() && found->second->Connected()) {
    found->second->OnExtensionChanged(id, gone);
  }
}

// static
void WindowController::LocationBarUpdated(content::WebContents* contents) {
  const tabs::TabInterface* const tab =
      contents ? tabs::TabInterface::MaybeGetFromContents(contents) : nullptr;
  if (!tab) {
    return;
  }
  const auto found = Handlers().find(tab->GetBrowserWindowInterface());
  if (found != Handlers().end() && found->second->Connected()) {
    found->second->Schedule();
  }
}

void WindowController::CollectIndicators(content::WebContents* contents,
                                         FrameState& frame) {
  const auto* settings =
      content_settings::PageSpecificContentSettings::GetForFrame(
          contents->GetPrimaryMainFrame());
  frame.popups =
      settings && settings->IsContentBlocked(ContentSettingsType::POPUPS);
  frame.camera = capture_->IsCapturingVideo(contents);
  frame.microphone = capture_->IsCapturingAudio(contents);
  if (const auto* zoom = zoom::ZoomController::FromWebContents(contents);
      zoom && !zoom->IsAtDefaultZoom())
    frame.zoom = zoom->GetZoomPercent();
}

void WindowController::OnIsCapturingVideoChanged(
    content::WebContents* web_contents,
    bool is_capturing_video) {
  Schedule();
}

void WindowController::OnIsCapturingAudioChanged(
    content::WebContents* web_contents,
    bool is_capturing_audio) {
  Schedule();
}

namespace {

// The most downloads the shell is told of: what a list in a sidebar has
// room for. The browser's own page has them all.
constexpr size_t kMostDownloads = 20;

// Whether a download is one the user is shown: not one the browser made
// for itself, and not one that is still being asked about.
bool IsShown(download::DownloadItem* item) {
  return !item->IsTransient() && !item->IsTemporary() &&
         DownloadItemModel(item).ShouldShowInUi() &&
         !item->GetFileNameToReportUser().empty();
}

// The downloads the shell is shown, newest first.
std::vector<download::DownloadItem*> ShownDownloads(
    content::DownloadManager* manager) {
  std::vector<raw_ptr<download::DownloadItem, VectorExperimental>> all;
  manager->GetAllDownloads(&all);
  std::vector<download::DownloadItem*> shown;
  for (download::DownloadItem* item : all) {
    if (IsShown(item)) {
      shown.push_back(item);
    }
  }
  std::ranges::sort(shown, std::ranges::greater(),
                    &download::DownloadItem::GetStartTime);
  if (shown.size() > kMostDownloads) {
    shown.resize(kMostDownloads);
  }
  return shown;
}

mojom::Download::State StateOf(const download::DownloadItem& item) {
  switch (item.GetState()) {
    case download::DownloadItem::IN_PROGRESS:
      return mojom::Download::State::kInProgress;
    case download::DownloadItem::COMPLETE:
      return mojom::Download::State::kComplete;
    case download::DownloadItem::CANCELLED:
      return mojom::Download::State::kCancelled;
    case download::DownloadItem::INTERRUPTED:
    case download::DownloadItem::MAX_DOWNLOAD_STATE:
      return mojom::Download::State::kFailed;
  }
}

}  // namespace

std::vector<mojom::DownloadPtr> WindowController::GetDownloads() {
  content::DownloadManager* const manager =
      browser_->GetProfile()->GetDownloadManager();
  if (!downloads_) {
    downloads_ =
        std::make_unique<download::AllDownloadItemNotifier>(manager, this);
  }
  std::vector<mojom::DownloadPtr> downloads;
  for (download::DownloadItem* item : ShownDownloads(manager)) {
    auto download = mojom::Download::New();
    download->id = item->GetGuid();
    download->name = item->GetFileNameToReportUser().AsUTF8Unsafe();
    download->state = StateOf(*item);
    download->received_bytes = std::max<int64_t>(item->GetReceivedBytes(), 0);
    download->total_bytes = std::max<int64_t>(item->GetTotalBytes(), 0);
    download->can_open = item->CanOpenDownload() &&
                         item->GetState() == download::DownloadItem::COMPLETE &&
                         !item->GetFileExternallyRemoved();
    downloads.push_back(std::move(download));
  }
  return downloads;
}

void WindowController::LookForMissingDownloads() {
  // Every finished download the profile remembers is looked at, on the
  // disk: so only when asked, and not with every reading of the list,
  // which is read many times a second while a file arrives.
  browser_->GetProfile()->GetDownloadManager()->CheckForHistoryFilesRemoval();
}

download::DownloadItem* WindowController::DownloadOf(
    const std::string& id) const {
  // Only one of those the shell is shown: it has no say over any other.
  for (download::DownloadItem* item :
       ShownDownloads(browser_->GetProfile()->GetDownloadManager())) {
    if (item->GetGuid() == id) {
      return item;
    }
  }
  return nullptr;
}

void WindowController::OpenDownload(const std::string& id) {
  download::DownloadItem* const item = DownloadOf(id);
  if (item && item->GetState() == download::DownloadItem::COMPLETE &&
      item->CanOpenDownload() && !item->GetFileExternallyRemoved()) {
    item->OpenDownload();
  }
}

void WindowController::ShowDownloadInFolder(const std::string& id) {
  download::DownloadItem* const item = DownloadOf(id);
  if (item && !item->GetFileExternallyRemoved()) {
    item->ShowDownloadInShell();
  }
}

void WindowController::DownloadsChanged() {
  constexpr base::TimeDelta kStill = base::Milliseconds(250);
  if (downloads_changed_.IsRunning()) {
    return;
  }
  downloads_changed_.Start(FROM_HERE, kStill,
                           base::BindOnce(
                               [](base::WeakPtr<WindowController> self) {
                                 if (self) {
                                   self->Schedule();
                                 }
                               },
                               weak_factory_.GetWeakPtr()));
}

void WindowController::OnDownloadCreated(content::DownloadManager* manager,
                                         download::DownloadItem* item) {
  DownloadsChanged();
}

void WindowController::OnDownloadUpdated(content::DownloadManager* manager,
                                         download::DownloadItem* item) {
  DownloadsChanged();
}

void WindowController::OnDownloadRemoved(content::DownloadManager* manager,
                                         download::DownloadItem* item) {
  DownloadsChanged();
}

void WindowController::Quit() {
  // Through the browser's own way out: what it asks before quitting
  // (downloads still going, pages that want to stay) it still asks. That
  // way leads past the question of whether to quit at all, which has just
  // been answered: for as long as this call lasts, it is not asked again.
  base::AutoReset<bool> answered(&g_quit_answered, true);
  chrome::AttemptUserExit();
}

// static
bool WindowController::QuitIsAnswered() {
  return g_quit_answered;
}

// static
bool WindowController::AskToQuit() {
  BrowserWindowInterface* const browser =
      GetLastActiveBrowserWindowInterfaceWithAnyProfile();
  const auto found = browser ? Handlers().find(browser) : Handlers().end();
  if (found == Handlers().end() || !found->second->Connected()) {
    return false;
  }
  // A window put away in the Dock would ask where nobody sees it.
  if (ui::BaseWindow* const window = browser->GetWindow();
      !window || window->IsMinimized()) {
    return false;
  }
  found->second->quitting_ = true;
  found->second->Schedule();
  return true;
}

mojom::WindowStatePtr WindowController::WindowState() const {
  ui::BaseWindow* const window = browser_->GetWindow();
  const ShellHost* const host = ShellHost::FromWebContents(shell_contents_);
  ExclusiveAccessManager* const exclusive =
      ExclusiveAccessManager::From(browser_);
  return mojom::WindowState::New(
      browser_->IsActive(), window && window->IsFullscreen(),
      exclusive && exclusive->fullscreen_controller()
                       ->IsWindowFullscreenForTabOrPending(),
      browser_->GetProfile()->IsOffTheRecord(),
      host ? host->GetAccentColor() : std::string(),
      browser_->GetSessionID().id(), ProfileKey(browser_->GetProfile()),
      IsLittle(browser_),
      IsLittle(browser_)
          ? LittleWindows()[browser_->GetSessionID()].origin_space
          : std::string(),
      IsLittle(browser_) && LittleWindows()[browser_->GetSessionID()].empty);
}

void WindowController::OnWindowStateChanged(BrowserWindowInterface* browser) {
  Schedule();
}

}  // namespace yozora
