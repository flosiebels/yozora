// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_shell_handler.h"

#include <algorithm>
#include <array>
#include <cstddef>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/build_time.h"
#include "base/auto_reset.h"
#include "base/barrier_callback.h"
#include "base/containers/flat_map.h"
#include "base/containers/flat_set.h"
#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/no_destructor.h"
#include "base/time/time.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/bind_post_task.h"
#include "base/task/sequenced_task_runner.h"
#include "base/task/thread_pool.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/autocomplete/chrome_autocomplete_provider_client.h"
#include "chrome/browser/autocomplete/chrome_autocomplete_scheme_classifier.h"
#include "chrome/browser/bookmarks/bookmark_model_factory.h"
#include "chrome/browser/download/download_item_model.h"
#include "chrome/browser/extensions/yozora_ublock_origin.h"
#include "chrome/browser/history/top_sites_factory.h"
#include "chrome/browser/lifetime/application_lifetime.h"
#include "chrome/browser/media/webrtc/media_capture_devices_dispatcher.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/browser/profiles/profile_window.h"
#include "chrome/browser/resource_coordinator/lifecycle_unit_state.mojom.h"
#include "chrome/browser/search_engines/template_url_service_factory.h"
#include "chrome/browser/resource_coordinator/tab_lifecycle_unit_external.h"
#include "chrome/browser/sessions/session_service.h"
#include "chrome/browser/sessions/session_service_factory.h"
#include "chrome/browser/shell_integration.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/browser/ui/browser_tabstrip.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/browser_window/public/create_browser_window.h"
#include "chrome/browser/ui/exclusive_access/exclusive_access_manager.h"
#include "chrome/browser/ui/exclusive_access/fullscreen_controller.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "chrome/browser/ui/bubble_anchor_util.h"
#include "chrome/browser/ui/page_info/page_info_dialog.h"
#include "chrome/browser/ui/simple_message_box.h"
#include "chrome/browser/ui/tabs/split_tab_metrics.h"
#include "chrome/browser/ui/tabs/tab_muted_utils.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/webui/yozora/yozora_app_icon.h"
#include "chrome/browser/ui/webui/yozora/yozora_blocker.h"
#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"
#include "chrome/browser/ui/webui/yozora/yozora_find_text.h"
#include "chrome/browser/ui/webui/yozora/yozora_links.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell_host.h"
#include "chrome/browser/ui/webui/yozora/yozora_tab_data.h"
#include "chrome/browser/ui/webui/yozora/yozora_updater.h"
#include "chrome/browser/ui/webui/yozora/yozora_version.h"
#include "chrome/common/chrome_isolated_world_ids.h"
#include "chrome/common/pref_names.h"
#include "chrome/grit/yozora_shell_resources.h"
#include "components/bookmarks/browser/bookmark_model.h"
#include "components/bookmarks/browser/bookmark_node.h"
#include "components/version_info/version_info.h"
#include "components/viz/common/frame_sinks/copy_output_result.h"
#include "components/browser_apis/tab_strip/tab_strip_api_types.mojom.h"
#include "components/content_settings/browser/page_specific_content_settings.h"
#include "components/content_settings/core/common/content_settings_types.h"
#include "components/download/public/common/download_item.h"
#include "components/find_in_page/find_notification_details.h"
#include "components/find_in_page/find_types.h"
#include "components/history/core/browser/history_types.h"
#include "components/infobars/content/content_infobar_manager.h"
#include "components/infobars/core/confirm_infobar_delegate.h"
#include "components/infobars/core/infobar.h"
#include "components/infobars/core/infobar_delegate.h"
#include "components/history/core/browser/top_sites.h"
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
#include "components/zoom/zoom_controller.h"
#include "content/public/browser/browser_thread.h"
#include "content/public/browser/download_manager.h"
#include "content/public/browser/host_zoom_map.h"
#include "content/public/browser/media_session.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/referrer.h"
#include "content/public/browser/render_widget_host_view.h"
#include "mojo/public/cpp/bindings/callback_helpers.h"
#include "extensions/browser/extension_action.h"
#include "third_party/blink/public/mojom/frame/user_activation_notification_type.mojom.h"
#include "third_party/metrics_proto/omnibox_event.pb.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "ui/base/resource/resource_bundle.h"
#include "ui/base/base_window.h"
#include "ui/base/clipboard/clipboard_buffer.h"
#include "ui/base/clipboard/scoped_clipboard_writer.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/mojom/window_open_disposition.mojom.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/codec/png_codec.h"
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

struct CommandId {
  mojom::Command command;
  int id;
};

// The shell's commands and the browser's. A command that is not in this
// table cannot be run from the shell.
constexpr auto kCommands = std::to_array<CommandId>({
    {mojom::Command::kBack, IDC_BACK},
    {mojom::Command::kForward, IDC_FORWARD},
    {mojom::Command::kReload, IDC_RELOAD},
    {mojom::Command::kStop, IDC_STOP},
    {mojom::Command::kNewWindow, IDC_NEW_WINDOW},
    {mojom::Command::kNewPrivateWindow, IDC_NEW_INCOGNITO_WINDOW},
    {mojom::Command::kShowHistory, IDC_SHOW_HISTORY},
    {mojom::Command::kShowDownloads, IDC_SHOW_DOWNLOADS},
    {mojom::Command::kShowBookmarks, IDC_SHOW_BOOKMARK_MANAGER},
    {mojom::Command::kShowSettings, IDC_OPTIONS},
    {mojom::Command::kShowExtensions, IDC_MANAGE_EXTENSIONS},
    {mojom::Command::kReopenTab, IDC_RESTORE_TAB},
    {mojom::Command::kDuplicateTab, IDC_DUPLICATE_TAB},
    {mojom::Command::kCloseWindow, IDC_CLOSE_WINDOW},
    {mojom::Command::kReloadIgnoringCache, IDC_RELOAD_BYPASSING_CACHE},
    {mojom::Command::kFind, IDC_FIND},
    {mojom::Command::kFindNext, IDC_FIND_NEXT},
    {mojom::Command::kFindPrevious, IDC_FIND_PREVIOUS},
    {mojom::Command::kZoomIn, IDC_ZOOM_PLUS},
    {mojom::Command::kZoomOut, IDC_ZOOM_MINUS},
    {mojom::Command::kZoomReset, IDC_ZOOM_NORMAL},
    {mojom::Command::kPrint, IDC_PRINT},
    {mojom::Command::kSavePage, IDC_SAVE_PAGE},
    {mojom::Command::kViewSource, IDC_VIEW_SOURCE},
    {mojom::Command::kDevTools, IDC_DEV_TOOLS},
    {mojom::Command::kBookmarkPage, IDC_BOOKMARK_THIS_TAB},
    {mojom::Command::kShowPasswords, IDC_SHOW_PASSWORD_MANAGER},
});

std::optional<int> IdOf(mojom::Command command) {
  for (const CommandId& entry : kCommands) {
    if (entry.command == command) {
      return entry.id;
    }
  }
  return std::nullopt;
}

std::optional<mojom::Command> CommandOf(int id) {
  for (const CommandId& entry : kCommands) {
    if (entry.id == id) {
      return entry.command;
    }
  }
  return std::nullopt;
}

// The browser's commands for what a Yozora window does in its own interface,
// each with the shell's name for it. Where the browser has a command of its
// own for the thing (a new tab, the next tab, closing a tab), that command
// is the one handed over, so that its key and its menu item do what Yozora
// does: the next tab is the next in the sidebar, not in the browser's row of
// tabs, which is in no order the user sees.
const char* ActionOf(int command_id) {
  switch (command_id) {
    case IDC_NEW_TAB:
      return "tab.new";
    case IDC_CLOSE_TAB:
      return "tab.close";
    case IDC_FOCUS_LOCATION:
    case IDC_FOCUS_SEARCH:
      return "address.edit";
    // Settings are Yozora's own page first; the browser's are one press on
    // from there.
    case IDC_OPTIONS:
      return "settings.open";
    case IDC_COPY_URL:
      return "address.copy";
    case IDC_SELECT_NEXT_TAB:
    case IDC_CYCLE_TO_NEXT_TAB:
      return "tab.next";
    case IDC_SELECT_PREVIOUS_TAB:
    case IDC_CYCLE_TO_PREV_TAB:
      return "tab.previous";
    case IDC_SELECT_TAB_0:
      return "tab.select1";
    case IDC_SELECT_TAB_1:
      return "tab.select2";
    case IDC_SELECT_TAB_2:
      return "tab.select3";
    case IDC_SELECT_TAB_3:
      return "tab.select4";
    case IDC_SELECT_TAB_4:
      return "tab.select5";
    case IDC_SELECT_TAB_5:
      return "tab.select6";
    case IDC_SELECT_TAB_6:
      return "tab.select7";
    case IDC_SELECT_TAB_7:
      return "tab.select8";
    case IDC_SELECT_LAST_TAB:
      return "tab.selectLast";
    case IDC_YOZORA_TOGGLE_SIDEBAR:
      return "sidebar.toggle";
    case IDC_YOZORA_PEEK_SIDEBAR:
      return "sidebar.peek";
    case IDC_YOZORA_TOGGLE_PIN:
      return "tab.togglePin";
    case IDC_YOZORA_TOGGLE_FAVORITE:
      return "tab.toggleFavorite";
    case IDC_YOZORA_TOGGLE_MUTE:
      return "tab.toggleMute";
    case IDC_YOZORA_CLEAR_TABS:
      return "tab.closeUnpinned";
    case IDC_YOZORA_NEW_FOLDER:
      return "folder.new";
    // Finding in the page is done with Yozora's own bar, over the page.
    case IDC_FIND:
      return "find.open";
    case IDC_FIND_NEXT:
      return "find.next";
    case IDC_FIND_PREVIOUS:
      return "find.previous";
    case IDC_YOZORA_NEW_SPLIT:
      return "split.new";
    case IDC_YOZORA_CLOSE_SPLIT:
      return "split.close";
    // Both are done in the page, by scripts the shell asks for; the shell
    // also knows whether the page has an article or a video, and says so
    // when it has none.
    case IDC_YOZORA_READER:
      return "page.reader";
    case IDC_YOZORA_PICTURE_IN_PICTURE:
      return "page.pictureInPicture";
    case IDC_YOZORA_NEW_LITTLE_WINDOW:
      return "window.newLittle";
    case IDC_YOZORA_NEW_SPACE:
      return "space.new";
    case IDC_YOZORA_EDIT_THEME:
      return "space.editTheme";
    case IDC_YOZORA_NEXT_SPACE:
      return "space.next";
    case IDC_YOZORA_PREVIOUS_SPACE:
      return "space.previous";
    case IDC_YOZORA_SELECT_SPACE_1:
      return "space.select1";
    case IDC_YOZORA_SELECT_SPACE_1 + 1:
      return "space.select2";
    case IDC_YOZORA_SELECT_SPACE_1 + 2:
      return "space.select3";
    case IDC_YOZORA_SELECT_SPACE_1 + 3:
      return "space.select4";
    case IDC_YOZORA_SELECT_SPACE_1 + 4:
      return "space.select5";
    case IDC_YOZORA_SELECT_SPACE_1 + 5:
      return "space.select6";
    case IDC_YOZORA_SELECT_SPACE_1 + 6:
      return "space.select7";
    case IDC_YOZORA_SELECT_SPACE_1 + 7:
      return "space.select8";
    case IDC_YOZORA_SELECT_SPACE_9:
      return "space.select9";
    default:
      return nullptr;
  }
}

// Whether the shell has just been told to quit (see ShellHandler::Quit): the
// question of whether to is then not put a second time.
bool g_quit_answered = false;

// The shell of each window that has one running, to hand commands to.
base::flat_map<BrowserWindowInterface*, ShellHandler*>& Handlers() {
  static base::NoDestructor<
      base::flat_map<BrowserWindowInterface*, ShellHandler*>>
      handlers;
  return *handlers;
}

// What a window was opened to show, until its shell asks: see
// ShowSpaceInProfile. By the window's number, which no later window has.
struct WantedSpace {
  std::string space_id;
  std::optional<GURL> url;
};
base::flat_map<SessionID, WantedSpace>& WantedSpaces() {
  static base::NoDestructor<base::flat_map<SessionID, WantedSpace>> wanted;
  return *wanted;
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

// Whether any window's shell has started since the browser did. Until one
// has, the browser is still starting.
bool& AnyShellYet() {
  static bool any = false;
  return any;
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

// Links from other programs that came while the window they are for had no
// shell to take them yet (the browser was started by the link, say): see
// TakeOutsideLink. The first shell that is ready asks for them.
std::vector<GURL>& HeldLinks() {
  static base::NoDestructor<std::vector<GURL>> held;
  return *held;
}

// How long a link is held for a shell. One that has not asked by then is
// not going to, and the link is opened as a tab, the way the browser would
// have opened it.
constexpr base::TimeDelta kHeldLinkWait = base::Seconds(15);

void OpenHeldLinks();

// Keeps a link for the first shell that asks, and not for ever.
void HoldLink(const GURL& url) {
  HeldLinks().push_back(url);
  content::GetUIThreadTaskRunner({})->PostDelayedTask(
      FROM_HERE, base::BindOnce(&OpenHeldLinks), kHeldLinkWait);
}

void OpenHeldLinks() {
  std::vector<GURL> links = std::exchange(HeldLinks(), {});
  if (links.empty()) {
    return;
  }
  Profile* const profile = ProfileManager::GetLastUsedProfileIfLoaded();
  if (!profile) {
    return;
  }
  for (const GURL& link : links) {
    NavigateParams navigation(profile, link, ui::PAGE_TRANSITION_LINK);
    navigation.disposition = ui::mojom::WindowOpenDisposition::kNewForegroundTab;
    navigation.window_action = NavigateParams::WindowAction::kShowWindow;
    ::Navigate(&navigation);
  }
}

// How large a little window begins: enough for a page, and plainly smaller
// than the window it was opened from.
constexpr gfx::Size kLittleSize(960, 680);

// An address the shell may have a window open: one a person could have
// typed, and never a script.
bool IsToOpen(const std::optional<GURL>& url) {
  return url && url->is_valid() && !url->SchemeIs(url::kJavaScriptScheme);
}

}  // namespace

// static
bool ShellHandler::TakeCommand(BrowserWindowInterface* browser,
                               int command_id) {
  const char* const action = ActionOf(command_id);
  if (!action) {
    return false;
  }
  const auto found = Handlers().find(browser);
  if (found == Handlers().end() || !found->second->page_.is_connected()) {
    return false;
  }
  found->second->page_->OnActionRequested(action);
  return true;
}

ShellHandler::ShellHandler(content::WebContents* shell_contents,
                           BrowserWindowInterface* browser,
                           mojo::PendingReceiver<mojom::ShellHandler> receiver,
                           mojo::PendingRemote<mojom::ShellPage> page)
    : shell_contents_(shell_contents),
      browser_(browser),
      receiver_(this, std::move(receiver)),
      page_(std::move(page)) {
  for (const CommandId& entry : kCommands) {
    chrome::AddCommandObserver(browser_, entry.id, this);
  }
  became_active_ = browser_->RegisterDidBecomeActive(base::BindRepeating(
      &ShellHandler::OnWindowStateChanged, base::Unretained(this)));
  became_inactive_ = browser_->RegisterDidBecomeInactive(base::BindRepeating(
      &ShellHandler::OnWindowStateChanged, base::Unretained(this)));
  if (ExclusiveAccessManager* const exclusive =
          ExclusiveAccessManager::From(browser_)) {
    fullscreen_changed_ =
        exclusive->fullscreen_controller()->RegisterOnFullscreenStateChanged(
            base::BindRepeating(&ShellHandler::OnWindowStateChanged,
                                base::Unretained(this), browser_));
  }
  stored_state_.Init(g_browser_process->local_state());
  stored_state_.Add(prefs::kShellState,
                    base::BindRepeating(&ShellHandler::OnStoredStateChanged,
                                        base::Unretained(this)));
  zoom_changed_ =
      content::HostZoomMap::GetDefaultForBrowserContext(browser_->GetProfile())
          ->AddZoomLevelChangedCallback(base::BindRepeating(
              [](ShellHandler* self,
                 const content::HostZoomMap::ZoomLevelChange& change) {
                self->page_->OnTabIndicatorsChanged();
              },
              base::Unretained(this)));
  capture_ = MediaCaptureDevicesDispatcher::GetInstance()
                 ->GetMediaStreamCaptureIndicator();
  capture_->AddObserver(this);
  profiles_.Observe(
      &g_browser_process->profile_manager()->GetProfileAttributesStorage());
  settings_.Init(browser_->GetProfile()->GetPrefs());
  settings_.Add(::prefs::kSearchSuggestEnabled,
                base::BindRepeating(&ShellHandler::OnSettingChanged,
                                    base::Unretained(this),
                                    mojom::Setting::kSearchSuggestions));
  browser_settings_.Init(g_browser_process->local_state());
  browser_settings_.Add(prefs::kAppIcon,
                        base::BindRepeating(
                            [](ShellHandler* self) {
                              self->page_->OnAppIconChanged(AppIcon());
                            },
                            base::Unretained(this)));
  browser_settings_.Add(::prefs::kConfirmToQuitEnabled,
                        base::BindRepeating(&ShellHandler::OnSettingChanged,
                                            base::Unretained(this),
                                            mojom::Setting::kConfirmToQuit));
  browser_settings_.Add(prefs::kAutomaticUpdates,
                        base::BindRepeating(&ShellHandler::OnSettingChanged,
                                            base::Unretained(this),
                                            mojom::Setting::kAutomaticUpdates));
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
  // Only the shell under a window stands in for its address bar; the page
  // opened anywhere else (in a tab, to look at) does not.
  if (ShellHost::FromWebContents(shell_contents_)) {
    Handlers()[browser_] = this;
    AnyShellYet() = true;
  }
}

ShellHandler::~ShellHandler() {
  const auto found = Handlers().find(browser_);
  if (found != Handlers().end() && found->second == this) {
    Handlers().erase(found);
  }
  for (const CommandId& entry : kCommands) {
    chrome::RemoveCommandObserver(browser_, entry.id, this);
  }
  if (search_) {
    search_->RemoveObserver(this);
  }
  capture_->RemoveObserver(this);
}

void ShellHandler::ExecuteCommand(mojom::Command command) {
  const std::optional<int> id = IdOf(command);
  if (!id || !chrome::IsCommandEnabled(browser_, *id)) {
    return;
  }
  chrome::ExecuteCommand(browser_, *id);
}

void ShellHandler::GetCommandStates(GetCommandStatesCallback callback) {
  std::vector<mojom::CommandStatePtr> states;
  for (const CommandId& entry : kCommands) {
    states.push_back(mojom::CommandState::New(
        entry.command, chrome::IsCommandEnabled(browser_, entry.id)));
  }
  std::move(callback).Run(std::move(states));
}

void ShellHandler::SetContentBounds(const gfx::Rect& bounds,
                                    float corner_radius,
                                    bool shown) {
  // Shown anywhere but under a window (in a tab, say) the page has no web
  // page to place.
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->SetContentBounds(bounds, corner_radius, shown);
  }
}

void ShellHandler::ShowMenu(std::vector<mojom::MenuItemPtr> items,
                            ShowMenuCallback callback) {
  ShellHost* const host = ShellHost::FromWebContents(shell_contents_);
  if (!host) {
    std::move(callback).Run(std::nullopt);
    return;
  }
  host->ShowMenu(std::move(items), std::move(callback));
}

void ShellHandler::Confirm(const std::string& title,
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

tabs::TabInterface* ShellHandler::Tab(const std::string& tab_id) const {
  // As the tab strip's interface gives a tab's id to a page: the number that
  // stands for the tab, a colon, and the kind of thing it is (see
  // node_id_converter.ts). Only a tab is of use here.
  const size_t colon = tab_id.find(':');
  const std::string_view number = std::string_view(tab_id).substr(0, colon);
  if (colon != std::string::npos) {
    int kind = 0;
    if (!base::StringToInt(std::string_view(tab_id).substr(colon + 1),
                           &kind) ||
        kind != static_cast<int>(tabs_api::mojom::NodeId_Type::kContent)) {
      return nullptr;
    }
  }
  int raw = 0;
  if (!base::StringToInt(number, &raw)) {
    return nullptr;
  }
  tabs::TabInterface* const tab = tabs::TabHandle(raw).Get();
  if (!tab || tab->GetBrowserWindowInterface() != browser_) {
    return nullptr;
  }
  return tab;
}

content::WebContents* ShellHandler::TabContents(
    const std::string& tab_id) const {
  tabs::TabInterface* const tab = Tab(tab_id);
  return tab ? tab->GetContents() : nullptr;
}

void ShellHandler::SplitTabs(const std::string& tab_id,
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
      model->GetSplitForTab(other_index)) {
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

void ShellHandler::UnsplitTab(const std::string& tab_id) {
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

void ShellHandler::SetSplitRatio(const std::string& tab_id, double ratio) {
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

// A tab's id as the tab strip's interface gives it to a page: see Tab().
std::string TabIdOf(const tabs::TabInterface* tab) {
  return base::NumberToString(tab->GetHandle().raw_value()) + ":" +
         base::NumberToString(
             static_cast<int>(tabs_api::mojom::NodeId_Type::kContent));
}

}  // namespace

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

void ShellHandler::RunPageScript(const std::string& tab_id,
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
  const std::u16string source =
      base::UTF8ToUTF16(ui::ResourceBundle::GetSharedInstance()
                            .LoadDataResourceString(ResourceOf(script)));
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
            const bool found = std::ranges::any_of(
                values, [](const base::Value& value) {
                  return value.is_bool() && value.GetBool();
                });
            std::move(callback).Run(found ? "true" : "false");
          },
          std::move(callback)));
  for (content::RenderFrameHost* const frame : frames) {
    frame->NotifyUserActivation(
        blink::mojom::UserActivationNotificationType::kInteraction);
    frame->ExecuteJavaScriptInIsolatedWorld(
        source, answers, ISOLATED_WORLD_ID_CHROME_INTERNAL);
  }
}

void ShellHandler::FindInTab(const std::string& tab_id,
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

void ShellHandler::StopFinding(const std::string& tab_id, bool keep_selection) {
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

void ShellHandler::OnFindResultAvailable(content::WebContents* web_contents) {
  const tabs::TabInterface* const tab =
      tabs::TabInterface::MaybeGetFromContents(web_contents);
  const find_in_page::FindTabHelper* const finder =
      find_in_page::FindTabHelper::FromWebContents(web_contents);
  if (!tab || !finder) {
    return;
  }
  const find_in_page::FindNotificationDetails& result = finder->find_result();
  page_->OnFindResult(TabIdOf(tab), std::max(result.number_of_matches(), 0),
                      std::max(result.active_match_ordinal(), 0));
}

void ShellHandler::OnFindTabHelperDestroyed(
    find_in_page::FindTabHelper* helper) {
  if (finding_.IsObservingSource(helper)) {
    finding_.RemoveObservation(helper);
  }
}

void ShellHandler::OnExtensionActionUpdated(
    extensions::ExtensionAction* extension_action,
    content::WebContents* web_contents,
    content::BrowserContext* browser_context) {
  // A button changed for every tab, or for the one in front: what the shell
  // shows of the buttons may have.
  if (!web_contents ||
      web_contents == browser_->GetTabStripModel()->GetActiveWebContents()) {
    ExtensionButtonsChanged();
  }
  // The content blocker's button, for one tab of this window.
  if (!web_contents || !extension_action ||
      extension_action->extension_id() != kUBlockOriginId) {
    return;
  }
  const tabs::TabInterface* const tab =
      tabs::TabInterface::MaybeGetFromContents(web_contents);
  if (!tab || tab->GetBrowserWindowInterface() != browser_) {
    return;
  }
  // What it writes on its button: the count, and for a large one a count
  // in thousands ("1.2k"), which is more than the shell shows in figures.
  const int button_tab = sessions::SessionTabHelper::IdForTab(web_contents).id();
  const std::string text =
      extension_action->GetExplicitlySetBadgeText(button_tab);
  int count = 0;
  if (!base::StringToInt(text, &count)) {
    constexpr int kMany = 1000;
    count = !text.empty() && base::IsAsciiDigit(text.front()) ? kMany : 0;
  }
  page_->OnBlockedCountChanged(
      TabIdOf(tab), std::max(count, 0),
      BlockerIsOnFor(extension_action->GetTitle(button_tab)));
}

void ShellHandler::GetBlockingSite(const std::string& tab_id,
                                   GetBlockingSiteCallback callback) {
  content::WebContents* const contents = TabContents(tab_id);
  std::move(callback).Run(contents ? BlockerSiteOf(contents) : std::string());
}

void ShellHandler::SetTabBlocking(const std::string& tab_id,
                                  const std::string& site,
                                  bool blocking,
                                  SetTabBlockingCallback callback) {
  content::WebContents* const contents = TabContents(tab_id);
  if (!contents) {
    std::move(callback).Run(false);
    return;
  }
  SetBlockerOn(contents, site, blocking,
               mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                           false));
}

void ShellHandler::OnShuttingDown() {
  blocker_button_.Reset();
}

void ShellHandler::ShowSiteInfo() {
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

void ShellHandler::ShowBlockedPopups() {
  content::WebContents* const contents =
      browser_->GetTabStripModel()->GetActiveWebContents();
  ShellHost* const host = ShellHost::FromWebContents(shell_contents_);
  if (contents && host) {
    host->ShowBlockedPopups(contents);
  }
}

void ShellHandler::GetBookmarked(const std::vector<GURL>& urls,
                                 GetBookmarkedCallback callback) {
  std::vector<GURL> bookmarked;
  const bookmarks::BookmarkModel* const model =
      BookmarkModelFactory::GetForBrowserContext(browser_->GetProfile());
  if (model && model->loaded()) {
    for (const GURL& url : urls) {
      if (model->IsBookmarked(url)) {
        bookmarked.push_back(url);
      }
    }
  }
  std::move(callback).Run(std::move(bookmarked));
}

void ShellHandler::BookmarkModelChanged() {
  page_->OnBookmarksChanged();
}

void ShellHandler::BookmarkModelBeingDeleted() {
  bookmark_model_.Reset();
}

void ShellHandler::OpenTabBehind(const GURL& url,
                                 const std::string& data,
                                 OpenTabBehindCallback callback) {
  // A page of the web: nothing of the browser's own is looked at this way.
  if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS()) {
    std::move(callback).Run(std::nullopt);
    return;
  }
  NavigateParams params(browser_, url, ui::PAGE_TRANSITION_LINK);
  params.disposition = ui::mojom::WindowOpenDisposition::kNewBackgroundTab;
  // The browser's own, not this handler's Navigate().
  ::Navigate(&params);
  const tabs::TabInterface* const tab =
      params.navigated_or_inserted_contents
          ? tabs::TabInterface::MaybeGetFromContents(
                params.navigated_or_inserted_contents)
          : nullptr;
  if (!tab || tab->GetBrowserWindowInterface() != browser_) {
    std::move(callback).Run(std::nullopt);
    return;
  }
  const std::string tab_id = TabIdOf(tab);
  SetTabData(tab_id, data);
  std::move(callback).Run(tab_id);
}

// static
bool ShellHandler::TakeTargetURL(BrowserWindowInterface* browser,
                                 const GURL& url) {
  const auto found = Handlers().find(browser);
  if (found == Handlers().end()) {
    return false;
  }
  found->second->page_->OnLinkHovered(url);
  return true;
}

// static
bool ShellHandler::TakeEscape(BrowserWindowInterface* browser) {
  const auto found = Handlers().find(browser);
  if (found == Handlers().end()) {
    return false;
  }
  ShellHost* const host =
      ShellHost::FromWebContents(found->second->shell_contents_);
  if (!host || !host->IsPeeking()) {
    return false;
  }
  found->second->page_->OnActionRequested("peek.close");
  return true;
}

void ShellHandler::SetPeek(const std::optional<std::string>& tab_id,
                           const gfx::Rect& bounds,
                           float corner_radius) {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->SetPeek(tab_id ? TabContents(*tab_id) : nullptr, bounds,
                  corner_radius);
  }
}

// static
bool ShellHandler::TakePeek(BrowserWindowInterface* browser,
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
  found->second->page_->OnPeekRequested(TabIdOf(tab), url);
  return true;
}

void ShellHandler::SetTabData(const std::string& tab_id,
                              const std::string& data) {
  // A few words about a tab, not a place to keep things in.
  constexpr size_t kMostKept = 4096;
  content::WebContents* const contents = TabContents(tab_id);
  if (!contents || data.size() > kMostKept) {
    return;
  }
  yozora::SetTabData(contents, data);
  // The session is told at once, so that it is there after a restart
  // however the browser comes to stop.
  SessionService* const session =
      SessionServiceFactory::GetForProfileIfExisting(browser_->GetProfile());
  const SessionID tab_session = sessions::SessionTabHelper::IdForTab(contents);
  if (session && tab_session.is_valid()) {
    session->AddTabExtraData(browser_->GetSessionID(), tab_session,
                             kTabDataKey, data);
  }
}

void ShellHandler::GetTabData(const std::vector<std::string>& tab_ids,
                              GetTabDataCallback callback) {
  base::flat_map<std::string, std::string> data;
  for (const std::string& tab_id : tab_ids) {
    const std::string& kept = yozora::GetTabData(TabContents(tab_id));
    if (!kept.empty()) {
      data[tab_id] = kept;
    }
  }
  std::move(callback).Run(std::move(data));
}

void ShellHandler::NavigateTab(const std::string& tab_id, const GURL& url) {
  content::WebContents* const contents = TabContents(tab_id);
  if (!contents || !url.is_valid() || url.SchemeIs(url::kJavaScriptScheme)) {
    return;
  }
  contents->GetController().LoadURL(url, content::Referrer(),
                                    ui::PAGE_TRANSITION_AUTO_BOOKMARK,
                                    std::string());
}

void ShellHandler::UnloadTab(const std::string& tab_id,
                             UnloadTabCallback callback) {
  content::WebContents* const contents = TabContents(tab_id);
  auto* const unit =
      contents ? resource_coordinator::TabLifecycleUnitExternal::
                     FromWebContents(contents)
               : nullptr;
  // The page in front is being looked at: it is not let go.
  const bool in_front =
      contents &&
      contents == browser_->GetTabStripModel()->GetActiveWebContents();
  std::move(callback).Run(
      unit && !in_front &&
      unit->DiscardTab(::mojom::LifecycleUnitDiscardReason::EXTERNAL));
}

void ShellHandler::GetUnloadedTabs(const std::vector<std::string>& tab_ids,
                                   GetUnloadedTabsCallback callback) {
  std::vector<std::string> unloaded;
  for (const std::string& tab_id : tab_ids) {
    content::WebContents* const contents = TabContents(tab_id);
    if (contents && contents->WasDiscarded()) {
      unloaded.push_back(tab_id);
    }
  }
  std::move(callback).Run(std::move(unloaded));
}

void ShellHandler::SetTabMuted(const std::string& tab_id, bool muted) {
  if (content::WebContents* const contents = TabContents(tab_id)) {
    SetTabAudioMuted(contents, muted, TabMutedReason::kAudioIndicator,
                     std::string());
  }
}

void ShellHandler::SetTabPlaying(const std::string& tab_id, bool playing) {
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

void ShellHandler::GetSuggestions(const std::string& text,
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

void ShellHandler::GetTopSites(GetTopSitesCallback callback) {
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
      [](base::WeakPtr<ShellHandler> self, std::vector<GURL> not_visited,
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
      weak_factory_.GetWeakPtr(), std::move(not_visited),
      std::move(callback)));
}

mojom::SearchEnginePtr ShellHandler::SearchEngine() const {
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

void ShellHandler::GetSearchEngine(GetSearchEngineCallback callback) {
  told_engine_ = SearchEngine();
  std::move(callback).Run(told_engine_.Clone());
}

void ShellHandler::OnTemplateURLServiceChanged() {
  // Told of every change to any search engine; the page only of a change to
  // the one it uses.
  mojom::SearchEnginePtr engine = SearchEngine();
  if (told_engine_ && engine->Equals(*told_engine_)) {
    return;
  }
  told_engine_ = engine.Clone();
  page_->OnSearchEngineChanged(std::move(engine));
}

void ShellHandler::OnTemplateURLServiceShuttingDown() {
  search_engines_.Reset();
}

void ShellHandler::GetSearchSuggestions(const std::string& text,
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
                          &ShellHandler::AnswerSearchSuggestions);
  }
}

void ShellHandler::OnResultChanged(AutocompleteController* controller,
                                   bool default_match_changed) {
  if (controller == search_.get() && controller->done()) {
    AnswerSearchSuggestions();
  }
}

void ShellHandler::AnswerSearchSuggestions() {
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

void ShellHandler::GetWindowState(GetWindowStateCallback callback) {
  std::move(callback).Run(WindowState());
}

void ShellHandler::SetOverlay(const std::optional<gfx::Rect>& bounds,
                              bool takes_keyboard) {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->SetOverlay(bounds, takes_keyboard);
  }
}

void ShellHandler::Navigate(const GURL& url) {
  // What is typed is an address or a search, never a script to run in the
  // page that happens to be open.
  if (!url.is_valid() || url.SchemeIs(url::kJavaScriptScheme)) {
    return;
  }
  // As from the browser's own address bar: the visit counts as an address
  // that was typed, which is what the browser later goes by when it ranks
  // the places a user goes to.
  browser_->OpenURL(
      content::OpenURLParams(
          url, content::Referrer(), ui::mojom::WindowOpenDisposition::kCurrentTab,
          ui::PageTransitionFromInt(ui::PAGE_TRANSITION_TYPED |
                                    ui::PAGE_TRANSITION_FROM_ADDRESS_BAR),
          /*is_renderer_initiated=*/false),
      /*navigation_handle_callback=*/{});
}

void ShellHandler::FocusPage() {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->FocusPage();
  }
}

void ShellHandler::SetWindowControls(bool visible, int32_t inset) {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    // A sidebar is never set in by more than a few points; what the page
    // says is not taken further than that.
    host->SetWindowControls(visible, std::clamp(inset, 0, 64));
  }
}

void ShellHandler::SetPressDragAreas(const std::vector<gfx::Rect>& areas) {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->SetPressDragAreas(areas);
  }
}

void ShellHandler::CopyText(const std::string& text) {
  ui::ScopedClipboardWriter(ui::ClipboardBuffer::kCopyPaste)
      .WriteText(base::UTF8ToUTF16(text));
}

void ShellHandler::GetStoredState(GetStoredStateCallback callback) {
  PrefService* const shared = g_browser_process->local_state();
  std::string state = shared->GetString(prefs::kShellState);
  Profile* const profile = browser_->GetProfile();
  if (state.empty() && !profile->IsOffTheRecord()) {
    // An earlier Yozora kept it with the profile. It is taken over once,
    // to where the windows of every profile read it.
    state = profile->GetPrefs()->GetString(prefs::kShellState);
    if (!state.empty()) {
      base::AutoReset<bool> storing(&storing_, true);
      shared->SetString(prefs::kShellState, state);
      profile->GetPrefs()->ClearPref(prefs::kShellState);
    }
  }
  std::move(callback).Run(state);
}

void ShellHandler::SetStoredState(const std::string& state) {
  // A few spaces and their looks come to a few kilobytes. What is kept is
  // written out with the rest of the profile's settings, whenever any of
  // them changes: it is not the place for anything large.
  constexpr size_t kMostKept = 1024 * 1024;
  // Nothing of a private window is kept, and so nothing it might say of
  // the sidebar either.
  if (state.size() > kMostKept || browser_->GetProfile()->IsOffTheRecord()) {
    return;
  }
  base::AutoReset<bool> storing(&storing_, true);
  g_browser_process->local_state()->SetString(prefs::kShellState, state);
}

void ShellHandler::OnStoredStateChanged() {
  if (storing_) {
    return;
  }
  page_->OnStoredStateChanged(
      g_browser_process->local_state()->GetString(prefs::kShellState));
}

namespace {

// Where files are read and written: not where the interface is drawn.
scoped_refptr<base::SequencedTaskRunner> WhiteboardFiles() {
  static base::NoDestructor<scoped_refptr<base::SequencedTaskRunner>> files(
      base::ThreadPool::CreateSequencedTaskRunner(
          {base::MayBlock(), base::TaskPriority::USER_VISIBLE,
           base::TaskShutdownBehavior::BLOCK_SHUTDOWN}));
  return *files;
}

// The picture that was taken of a page, kept as a file. Returns the size it
// is to be shown at, or an empty one.
gfx::Size KeepCapture(const base::FilePath& dir,
                      const std::string& whiteboard_id,
                      const std::string& image,
                      const gfx::Size& shown,
                      const SkBitmap& bitmap) {
  if (bitmap.drawsNothing()) {
    return gfx::Size();
  }
  const std::optional<std::vector<uint8_t>> png =
      gfx::PNGCodec::EncodeBGRASkBitmap(bitmap, /*discard_transparency=*/true);
  return png && WriteWhiteboardImage(dir, whiteboard_id, image, *png) ? shown
                                                           : gfx::Size();
}

}  // namespace

void ShellHandler::ReadWhiteboards(ReadWhiteboardsCallback callback) {
  Profile* const profile = browser_->GetProfile();
  if (profile->IsOffTheRecord()) {
    std::move(callback).Run({});
    return;
  }
  // The first reading of a profile's whiteboards since the browser started
  // also clears away the pictures none of them has any more: see
  // yozora::ReadWhiteboards.
  static base::NoDestructor<base::flat_set<base::FilePath>> tidied;
  const base::FilePath dir = WhiteboardsDir(profile);
  const bool tidy = tidied->insert(dir).second;
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE, base::BindOnce(&yozora::ReadWhiteboards, dir, tidy),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                  std::vector<std::string>()));
}

void ShellHandler::WriteWhiteboard(const std::string& id,
                              const std::string& text,
                              WriteWhiteboardCallback callback) {
  Profile* const profile = browser_->GetProfile();
  if (profile->IsOffTheRecord() || !IsWhiteboardId(id)) {
    std::move(callback).Run(false);
    return;
  }
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE,
      base::BindOnce(&yozora::WriteWhiteboard, WhiteboardsDir(profile), id, text),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback), false));
}

void ShellHandler::DeleteWhiteboard(const std::string& id,
                               DeleteWhiteboardCallback callback) {
  Profile* const profile = browser_->GetProfile();
  if (profile->IsOffTheRecord() || !IsWhiteboardId(id)) {
    std::move(callback).Run(false);
    return;
  }
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE, base::BindOnce(&yozora::DeleteWhiteboard, WhiteboardsDir(profile), id),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback), false));
}

void ShellHandler::CaptureTab(const std::string& tab_id,
                              const std::optional<gfx::Rect>& part,
                              const std::string& whiteboard_id,
                              const std::string& image,
                              CaptureTabCallback callback) {
  Profile* const profile = browser_->GetProfile();
  content::WebContents* const contents = TabContents(tab_id);
  content::RenderWidgetHostView* const view =
      contents ? contents->GetRenderWidgetHostView() : nullptr;
  if (profile->IsOffTheRecord() || !view || !IsWhiteboardId(whiteboard_id) ||
      !IsWhiteboardImage(image)) {
    std::move(callback).Run(gfx::Size());
    return;
  }
  // The part that was asked for, as far as it is on the page as shown.
  gfx::Rect taken(view->GetViewBounds().size());
  if (part) {
    taken.Intersect(*part);
  }
  if (taken.IsEmpty()) {
    std::move(callback).Run(gfx::Size());
    return;
  }
  auto answer = mojo::WrapCallbackWithDefaultInvokeIfNotRun(
      std::move(callback), gfx::Size());
  // At the size the screen has it: a picture of a sharp screen is sharp.
  view->CopyFromSurface(
      taken, gfx::Size(), base::Seconds(5),
      base::BindPostTask(
          base::SequencedTaskRunner::GetCurrentDefault(),
          base::BindOnce(
              [](base::FilePath dir, std::string whiteboard_id, std::string image,
                 gfx::Size shown, CaptureTabCallback answer,
                 const content::CopyFromSurfaceResult& result) {
                if (!result.has_value()) {
                  std::move(answer).Run(gfx::Size());
                  return;
                }
                WhiteboardFiles()->PostTaskAndReplyWithResult(
                    FROM_HERE,
                    base::BindOnce(&KeepCapture, std::move(dir),
                                   std::move(whiteboard_id), std::move(image),
                                   shown, result->bitmap),
                    std::move(answer));
              },
              WhiteboardsDir(profile), whiteboard_id, image, taken.size(),
              std::move(answer))));
}

void ShellHandler::GetBlockerUpdates(GetBlockerUpdatesCallback callback) {
  yozora::GetBlockerUpdates(
      browser_->GetProfile()->GetOriginalProfile(),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback), false,
                                                  false));
}

void ShellHandler::SetBlockerUpdates(bool on,
                                     SetBlockerUpdatesCallback callback) {
  Profile* const profile = browser_->GetProfile();
  // A private window changes no setting.
  if (profile->IsOffTheRecord()) {
    std::move(callback).Run(false);
    return;
  }
  yozora::SetBlockerUpdates(
      profile, on,
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback), false));
}

namespace {

// The most bookmarks, folders included, the shell is told of, and how deep
// into folders: what a sidebar can hold.
constexpr size_t kMostBookmarks = 200;
constexpr int kDeepestBookmarks = 3;

std::vector<mojom::BookmarkEntryPtr> EntriesOf(
    const bookmarks::BookmarkNode* folder,
    int depth,
    size_t& left) {
  std::vector<mojom::BookmarkEntryPtr> entries;
  for (const auto& child : folder->children()) {
    if (left == 0) {
      break;
    }
    if (child->is_url()) {
      // Web pages only: a bookmark can also be a script.
      if (!child->url().SchemeIsHTTPOrHTTPS()) {
        continue;
      }
      --left;
      entries.push_back(mojom::BookmarkEntry::New(
          base::UTF16ToUTF8(child->GetTitle()), child->url(),
          std::vector<mojom::BookmarkEntryPtr>()));
    } else if (depth < kDeepestBookmarks) {
      --left;
      entries.push_back(mojom::BookmarkEntry::New(
          base::UTF16ToUTF8(child->GetTitle()), std::nullopt,
          EntriesOf(child.get(), depth + 1, left)));
    }
  }
  return entries;
}

}  // namespace

void ShellHandler::GetBookmarksBar(GetBookmarksBarCallback callback) {
  const bookmarks::BookmarkModel* const model =
      BookmarkModelFactory::GetForBrowserContext(browser_->GetProfile());
  if (!model || !model->loaded() || !model->bookmark_bar_node()) {
    std::move(callback).Run({});
    return;
  }
  // The bookmarks on the bar itself first, then what is in its folders: a
  // large folder standing before them (the one an import makes, say) is
  // not to use up what may be told, and leave them out.
  size_t left = kMostBookmarks;
  std::vector<mojom::BookmarkEntryPtr> entries;
  std::vector<std::pair<size_t, const bookmarks::BookmarkNode*>> folders;
  for (const auto& child : model->bookmark_bar_node()->children()) {
    if (child->is_url()) {
      // Web pages only: a bookmark can also be a script.
      if (left == 0 || !child->url().SchemeIsHTTPOrHTTPS()) {
        continue;
      }
      --left;
      entries.push_back(mojom::BookmarkEntry::New(
          base::UTF16ToUTF8(child->GetTitle()), child->url(),
          std::vector<mojom::BookmarkEntryPtr>()));
    } else {
      folders.emplace_back(entries.size(), child.get());
      entries.push_back(mojom::BookmarkEntry::New(
          base::UTF16ToUTF8(child->GetTitle()), std::nullopt,
          std::vector<mojom::BookmarkEntryPtr>()));
    }
  }
  for (const auto& [at, folder] : folders) {
    entries[at]->children = EntriesOf(folder, 2, left);
  }
  std::move(callback).Run(std::move(entries));
}

void ShellHandler::GetBuildInfo(GetBuildInfoCallback callback) {
#if defined(OFFICIAL_BUILD)
  const double built = base::GetBuildTime().InMillisecondsFSinceUnixEpoch();
#else
  const double built = 0;
#endif
  std::move(callback).Run(mojom::BuildInfo::New(
      std::string(version_info::GetVersionNumber()), built, PackagedVersion(),
      UpdaterRuns()));
}

void ShellHandler::GetProfiles(GetProfilesCallback callback) {
  std::move(callback).Run(BrowserProfiles());
}

void ShellHandler::CreateProfile(const std::string& name,
                                 CreateProfileCallback callback) {
  CreateBrowserProfile(name, mojo::WrapCallbackWithDefaultInvokeIfNotRun(
                                 std::move(callback), std::string()));
}

void ShellHandler::ShowSpaceInProfile(const std::string& key,
                                      const std::string& space_id,
                                      const std::optional<GURL>& url,
                                      ShowSpaceInProfileCallback callback) {
  Profile* const own = browser_->GetProfile();
  const base::FilePath path = ProfilePathOf(key);
  // A private window keeps to itself; and this window's own profile is
  // shown by this window.
  if (path.empty() || own->IsOffTheRecord() || path == own->GetPath()) {
    std::move(callback).Run(false);
    return;
  }
  // Where this window is, for the other to be: the one takes the place of
  // the other. Not from a window that fills the screen, which has no place
  // another window could take.
  std::optional<gfx::Rect> bounds;
  if (ui::BaseWindow* const window = browser_->GetWindow();
      window && !window->IsFullscreen() && !window->IsMinimized()) {
    bounds = window->GetBounds();
  }
  // A window of that profile if one is open, and otherwise a new one, which
  // starts with what the profile had open last.
  profiles::SwitchToProfile(
      path, /*always_create=*/false,
      base::BindOnce(&ShellHandler::WantSpace, bounds, space_id,
                     IsToOpen(url) ? url : std::nullopt,
                     mojo::WrapCallbackWithDefaultInvokeIfNotRun(
                         std::move(callback), false)));
}

// static
void ShellHandler::WantSpace(std::optional<gfx::Rect> bounds,
                             std::string space_id,
                             std::optional<GURL> url,
                             ShowSpaceInProfileCallback done,
                             BrowserWindowInterface* browser) {
  if (!browser) {
    std::move(done).Run(false);
    return;
  }
  // The window the browser found for the profile may be a little one, which
  // is no place for a space: the profile's ordinary window is, and one is
  // opened if it has none.
  if (IsLittle(browser)) {
    WithOrdinaryWindow(
        browser->GetProfile(),
        base::BindOnce(&ShellHandler::WantSpace, bounds, std::move(space_id),
                       std::move(url), std::move(done)));
    return;
  }
  ui::BaseWindow* const window = browser->GetWindow();
  if (window && bounds && !window->IsFullscreen()) {
    window->SetBounds(*bounds);
  }
  const auto found = Handlers().find(browser);
  if (found != Handlers().end() && found->second->page_.is_connected() &&
      found->second->takes_wants_) {
    found->second->page_->OnSpaceWanted(space_id, url);
  } else {
    // Its shell has not started, or does not listen yet. It asks when it
    // does.
    WantedSpaces()[browser->GetSessionID()] = {std::move(space_id),
                                               std::move(url)};
  }
  if (window) {
    window->Activate();
  }
  std::move(done).Run(true);
}

void ShellHandler::OpenLittleWindow(const std::optional<GURL>& url,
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
  BrowserWindowInterface* const little =
      CreateBrowserWindow(std::move(params));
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
    navigation.disposition = ui::mojom::WindowOpenDisposition::kNewForegroundTab;
    ::Navigate(&navigation);
  } else {
    // The browser's own page for a new tab, which the shell keeps out of
    // sight: a window has to have a tab.
    chrome::AddTabAt(little, GURL(), -1, /*foreground=*/true);
  }
  if (ui::BaseWindow* const window = little->GetWindow()) {
    window->Show();
  }
}

void ShellHandler::KeepLittleTab(const std::string& tab_id,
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
  WithOrdinaryWindow(browser_->GetProfile(),
                     base::BindOnce(&ShellHandler::KeepLittleTabIn,
                                    weak_factory_.GetWeakPtr(), tab_id,
                                    std::move(callback)));
}

void ShellHandler::KeepLittleTabIn(const std::string& tab_id,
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
  // Answered first: this window, and this handler with it, may be gone once
  // its last tab has left.
  std::move(callback).Run(true);
  chrome::MoveTabsToExistingWindow(browser_, target, {index});
  if (ui::BaseWindow* const window = target->GetWindow()) {
    window->Show();
    window->Activate();
  }
}

void ShellHandler::ActivateWindow() {
  if (ui::BaseWindow* const window = browser_->GetWindow()) {
    window->Show();
    window->Activate();
  }
}

// static
bool ShellHandler::TakeOutsideLink(const GURL& url) {
  // What a person could have typed, as web pages go: anything else is the
  // browser's to open or to refuse.
  if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS()) {
    return false;
  }
  ShellHandler* taker = nullptr;
  // An ordinary window is open whose shell cannot take the link yet: it has
  // not started, or has not read where links go.
  bool starting = false;
  ForEachCurrentBrowserWindowInterfaceOrderedByActivation(
      [&](BrowserWindowInterface* browser) {
        if (browser->GetType() != BrowserWindowInterface::TYPE_NORMAL ||
            browser->GetProfile()->IsOffTheRecord() || IsLittle(browser)) {
          return true;
        }
        const auto found = Handlers().find(browser);
        if (found == Handlers().end() ||
            !found->second->page_.is_connected() ||
            !found->second->takes_links_) {
          starting = true;
          return true;
        }
        taker = found->second;
        return false;
      });
  if (taker) {
    taker->page_->OnOutsideLink(url);
    return true;
  }
  // No window yet in a browser that has only just been started, by this
  // link perhaps: the window that start brings is on its way.
  if (!starting && AnyShellYet()) {
    return false;
  }
  // Held for the shell that is starting, which asks for it when it knows
  // where links go: see TakeOutsideLinks. Opened by the browser, now, it
  // would be a tab wherever that window happens to be, or a window of its
  // own beside the one being brought back.
  HoldLink(url);
  return true;
}

void ShellHandler::TakeOutsideLinks(TakeOutsideLinksCallback callback) {
  // Not a private window's shell, and not a little window's: neither is
  // where a link from outside begins.
  if (browser_->GetProfile()->IsOffTheRecord() || IsLittle(browser_) ||
      browser_->GetType() != BrowserWindowInterface::TYPE_NORMAL ||
      !ShellHost::FromWebContents(shell_contents_)) {
      std::move(callback).Run({});
    return;
  }
  takes_links_ = true;
  std::move(callback).Run(std::exchange(HeldLinks(), {}));
}

bool TakeOutsideLink(const GURL& url) {
  return ShellHandler::TakeOutsideLink(url);
}

void ShellHandler::TakeWantedSpace(TakeWantedSpaceCallback callback) {
  takes_wants_ = true;
  const auto found = WantedSpaces().find(browser_->GetSessionID());
  if (found == WantedSpaces().end()) {
    std::move(callback).Run(std::string(), std::nullopt);
    return;
  }
  WantedSpace wanted = std::move(found->second);
  WantedSpaces().erase(found);
  std::move(callback).Run(wanted.space_id, wanted.url);
}

void ShellHandler::OnProfileAdded(const base::FilePath& profile_path) {
  page_->OnProfilesChanged();
}

void ShellHandler::OnProfileWasRemoved(const base::FilePath& profile_path,
                                       const std::u16string& profile_name) {
  page_->OnProfilesChanged();
}

void ShellHandler::OnProfileNameChanged(
    const base::FilePath& profile_path,
    const std::u16string& old_profile_name) {
  page_->OnProfilesChanged();
}

void ShellHandler::OnProfileIsOmittedChanged(
    const base::FilePath& profile_path) {
  // A profile that is being made is left out of the list until it is
  // finished: it is this that says it has joined the list, or left it.
  page_->OnProfilesChanged();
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
bool ShellHandler::ShowsNotices(BrowserWindowInterface* browser,
                                content::WebContents* contents) {
  const auto found = Handlers().find(browser);
  if (found == Handlers().end() || !found->second->takes_notices_ ||
      !found->second->page_.is_connected()) {
    return false;
  }
  const infobars::ContentInfoBarManager* const bars = BarsOf(contents);
  return bars && CanTellAsNotices(*bars);
}

int32_t ShellHandler::NoticeIdOf(const infobars::InfoBar* infobar) {
  const auto [found, added] = notice_ids_.try_emplace(KeyOf(infobar), 0);
  if (added) {
    found->second = ++last_notice_id_;
  }
  return found->second;
}

void ShellHandler::GetNotices(const std::string& tab_id,
                              GetNoticesCallback callback) {
  std::vector<mojom::NoticePtr> notices;
  infobars::ContentInfoBarManager* const bars = BarsOf(TabContents(tab_id));
  if (!bars) {
    std::move(callback).Run(std::move(notices));
    return;
  }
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
      auto notice = mojom::Notice::New();
      notice->id = NoticeIdOf(infobar);
      notice->message = base::UTF16ToUTF8(bar->GetMessageText());
      if (buttons & ConfirmInfoBarDelegate::BUTTON_OK) {
        notice->accept_label = base::UTF16ToUTF8(
            bar->GetButtonLabel(ConfirmInfoBarDelegate::BUTTON_OK));
      }
      if (buttons & ConfirmInfoBarDelegate::BUTTON_CANCEL) {
        notice->cancel_label = base::UTF16ToUTF8(
            bar->GetButtonLabel(ConfirmInfoBarDelegate::BUTTON_CANCEL));
      }
      notice->link_label = base::UTF16ToUTF8(bar->GetLinkText());
      notice->closeable = bar->IsCloseable();
      notices.push_back(std::move(notice));
    }
  }
  std::move(callback).Run(std::move(notices));
}

void ShellHandler::AnswerNotice(const std::string& tab_id,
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
      done = bar->LinkClicked(ui::mojom::WindowOpenDisposition::kNewForegroundTab);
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

void ShellHandler::NoticesChanged(infobars::InfoBar* infobar) {
  content::WebContents* const contents =
      infobars::ContentInfoBarManager::WebContentsFromInfoBar(infobar);
  const tabs::TabInterface* const tab =
      contents ? tabs::TabInterface::MaybeGetFromContents(contents) : nullptr;
  if (!tab || tab->GetBrowserWindowInterface() != browser_) {
    return;
  }
  page_->OnNoticesChanged(TabIdOf(tab));
  // Whether the window shows a bar over this page may have changed with it.
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->LayoutChanged();
  }
}

void ShellHandler::OnInfoBarAdded(infobars::InfoBar* infobar) {
  NoticesChanged(infobar);
}

void ShellHandler::OnInfoBarRemoved(infobars::InfoBar* infobar, bool animate) {
  notice_ids_.erase(KeyOf(infobar));
  NoticesChanged(infobar);
}

void ShellHandler::OnInfoBarReplaced(infobars::InfoBar* old_infobar,
                                     infobars::InfoBar* new_infobar) {
  notice_ids_.erase(KeyOf(old_infobar));
  NoticesChanged(new_infobar);
}

void ShellHandler::OnManagerWillBeDestroyed(infobars::InfoBarManager* manager) {
  if (notices_.IsObservingSource(manager)) {
    notices_.RemoveObservation(manager);
  }
}

void ShellHandler::GetExtensionButtons(GetExtensionButtonsCallback callback) {
  ShellHost* const host = ShellHost::FromWebContents(shell_contents_);
  std::move(callback).Run(host ? host->GetExtensionButtons()
                               : std::vector<mojom::ExtensionButtonPtr>());
}

void ShellHandler::PressExtensionButton(
    const std::string& id,
    const std::optional<gfx::Rect>& button) {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->PressExtensionButton(id, button);
  }
}

void ShellHandler::ShowExtensionButtonMenu(const std::string& id) {
  if (ShellHost* host = ShellHost::FromWebContents(shell_contents_)) {
    host->ShowExtensionButtonMenu(id);
  }
}

void ShellHandler::ExtensionButtonsChanged() {
  constexpr base::TimeDelta kStill = base::Milliseconds(150);
  extension_buttons_changed_.Start(
      FROM_HERE, kStill,
      base::BindOnce(
          [](base::WeakPtr<ShellHandler> self) {
            if (self) {
              self->page_->OnExtensionButtonsChanged();
            }
          },
          weak_factory_.GetWeakPtr()));
}

void ShellHandler::OnToolbarActionAdded(
    const ToolbarActionsModel::ActionId& id) {}

void ShellHandler::OnToolbarActionRemoved(
    const ToolbarActionsModel::ActionId& id) {}

void ShellHandler::OnToolbarActionUpdated(
    const ToolbarActionsModel::ActionId& id) {
  // What an extension may do on the site has changed (it was given the
  // page, or told to wait to be pressed): whether its button is dimmed
  // goes by that, and nothing else says so.
  ExtensionButtonsChanged();
}

void ShellHandler::OnToolbarModelInitialized() {
  ExtensionButtonsChanged();
}

void ShellHandler::OnToolbarPinnedActionsChanged() {
  // Pinned from the button's own menu: the sidebar's order follows.
  ExtensionButtonsChanged();
}

void ShellHandler::OnExtensionLoaded(content::BrowserContext* browser_context,
                                     const extensions::Extension* extension) {
  ExtensionButtonsChanged();
}

void ShellHandler::OnExtensionUnloaded(
    content::BrowserContext* browser_context,
    const extensions::Extension* extension,
    extensions::UnloadedExtensionReason reason) {
  ExtensionButtonsChanged();
}

// static
void ShellHandler::ExtensionPanelChanged(BrowserWindowInterface* browser,
                                         const std::string& id,
                                         mojom::ExtensionPanelGone gone) {
  const auto found = Handlers().find(browser);
  if (found != Handlers().end() && found->second->page_.is_connected()) {
    found->second->page_->OnExtensionPanelChanged(id, gone);
  }
}

// static
void ShellHandler::LocationBarUpdated(content::WebContents* contents) {
  const tabs::TabInterface* const tab =
      contents ? tabs::TabInterface::MaybeGetFromContents(contents) : nullptr;
  if (!tab) {
    return;
  }
  const auto found = Handlers().find(tab->GetBrowserWindowInterface());
  if (found != Handlers().end() && found->second->page_.is_connected()) {
    found->second->page_->OnTabIndicatorsChanged();
  }
}

void ShellHandler::GetTabIndicators(const std::string& tab_id,
                                    GetTabIndicatorsCallback callback) {
  auto indicators = mojom::TabIndicators::New();
  indicators->zoom_percent = 100;
  content::WebContents* const contents = TabContents(tab_id);
  if (!contents) {
    std::move(callback).Run(std::move(indicators));
    return;
  }
  const content_settings::PageSpecificContentSettings* const settings =
      content_settings::PageSpecificContentSettings::GetForFrame(
          contents->GetPrimaryMainFrame());
  indicators->popups_blocked =
      settings && settings->IsContentBlocked(ContentSettingsType::POPUPS);
  indicators->camera = capture_->IsCapturingVideo(contents);
  indicators->microphone = capture_->IsCapturingAudio(contents);
  if (const zoom::ZoomController* const zoom =
          zoom::ZoomController::FromWebContents(contents)) {
    indicators->zoom_percent = zoom->GetZoomPercent();
    indicators->zoomed = !zoom->IsAtDefaultZoom();
  }
  std::move(callback).Run(std::move(indicators));
}

void ShellHandler::OnIsCapturingVideoChanged(content::WebContents* web_contents,
                                             bool is_capturing_video) {
  page_->OnTabIndicatorsChanged();
}

void ShellHandler::OnIsCapturingAudioChanged(content::WebContents* web_contents,
                                             bool is_capturing_audio) {
  page_->OnTabIndicatorsChanged();
}

void ShellHandler::GetFindText(GetFindTextCallback callback) {
  // No longer than what the shell may look for (see FindInTab).
  std::string text = SharedFindText();
  if (text.size() > kMaxSuggestionText) {
    text.clear();
  }
  std::move(callback).Run(std::move(text));
}

namespace {

// The most downloads the shell is told of: what a list in a sidebar has
// room for. The browser's own page has them all.
constexpr size_t kMostDownloads = 20;

// The setting of the browser's that a setting of the shell's is.
const char* PrefOf(mojom::Setting setting) {
  switch (setting) {
    case mojom::Setting::kSearchSuggestions:
      return ::prefs::kSearchSuggestEnabled;
    case mojom::Setting::kConfirmToQuit:
      return ::prefs::kConfirmToQuitEnabled;
    case mojom::Setting::kAutomaticUpdates:
      return prefs::kAutomaticUpdates;
  }
}

// Whether a setting is the browser's own, kept in its local state, and not
// one of a profile's: the same for every profile, private windows too.
bool IsBrowserWide(mojom::Setting setting) {
  return setting == mojom::Setting::kConfirmToQuit ||
         setting == mojom::Setting::kAutomaticUpdates;
}

// Where a setting is kept, for a window of `profile`.
PrefService* PrefsOf(mojom::Setting setting, Profile* profile) {
  return IsBrowserWide(setting) ? g_browser_process->local_state()
                                : profile->GetPrefs();
}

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

void ShellHandler::GetDownloads(GetDownloadsCallback callback) {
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
  std::move(callback).Run(std::move(downloads));
}

void ShellHandler::LookForMissingDownloads() {
  // Every finished download the profile remembers is looked at, on the
  // disk: so only when asked, and not with every reading of the list,
  // which is read many times a second while a file arrives.
  browser_->GetProfile()->GetDownloadManager()->CheckForHistoryFilesRemoval();
}

download::DownloadItem* ShellHandler::DownloadOf(const std::string& id) const {
  // Only one of those the shell is shown: it has no say over any other.
  for (download::DownloadItem* item :
       ShownDownloads(browser_->GetProfile()->GetDownloadManager())) {
    if (item->GetGuid() == id) {
      return item;
    }
  }
  return nullptr;
}

void ShellHandler::OpenDownload(const std::string& id) {
  download::DownloadItem* const item = DownloadOf(id);
  if (item && item->GetState() == download::DownloadItem::COMPLETE &&
      item->CanOpenDownload() && !item->GetFileExternallyRemoved()) {
    item->OpenDownload();
  }
}

void ShellHandler::ShowDownloadInFolder(const std::string& id) {
  download::DownloadItem* const item = DownloadOf(id);
  if (item && !item->GetFileExternallyRemoved()) {
    item->ShowDownloadInShell();
  }
}

void ShellHandler::DownloadsChanged() {
  constexpr base::TimeDelta kStill = base::Milliseconds(250);
  if (downloads_changed_.IsRunning()) {
    return;
  }
  downloads_changed_.Start(
      FROM_HERE, kStill,
      base::BindOnce(
          [](base::WeakPtr<ShellHandler> self) {
            if (self) {
              self->page_->OnDownloadsChanged();
            }
          },
          weak_factory_.GetWeakPtr()));
}

void ShellHandler::OnDownloadCreated(content::DownloadManager* manager,
                                     download::DownloadItem* item) {
  DownloadsChanged();
}

void ShellHandler::OnDownloadUpdated(content::DownloadManager* manager,
                                     download::DownloadItem* item) {
  DownloadsChanged();
}

void ShellHandler::OnDownloadRemoved(content::DownloadManager* manager,
                                     download::DownloadItem* item) {
  DownloadsChanged();
}

void ShellHandler::GetSetting(mojom::Setting setting,
                              GetSettingCallback callback) {
  std::move(callback).Run(PrefsOf(setting, browser_->GetProfile())
                              ->GetBoolean(PrefOf(setting)));
}

void ShellHandler::SetSetting(mojom::Setting setting, bool on) {
  Profile* const profile = browser_->GetProfile();
  // A private window's settings are the ordinary profile's: it changes none.
  // The browser's own are no profile's, and may be changed from any window.
  if (profile->IsOffTheRecord() && !IsBrowserWide(setting)) {
    return;
  }
  PrefsOf(setting, profile)->SetBoolean(PrefOf(setting), on);
  if (setting == mojom::Setting::kAutomaticUpdates) {
    SetUpdatesAutomatic(on);
  }
}

void ShellHandler::OnSettingChanged(mojom::Setting setting) {
  page_->OnSettingChanged(setting, PrefsOf(setting, browser_->GetProfile())
                                       ->GetBoolean(PrefOf(setting)));
}

void ShellHandler::GetAppIcon(GetAppIconCallback callback) {
  std::move(callback).Run(AppIcon());
}

void ShellHandler::SetAppIcon(const std::string& name) {
  // The page is told through the setting's change, as every window is.
  yozora::SetAppIcon(name);
}

void ShellHandler::Quit() {
  // Through the browser's own way out: what it asks before quitting
  // (downloads still going, pages that want to stay) it still asks. That
  // way leads past the question of whether to quit at all, which has just
  // been answered: for as long as this call lasts, it is not asked again.
  base::AutoReset<bool> answered(&g_quit_answered, true);
  chrome::AttemptUserExit();
}

// static
bool ShellHandler::QuitIsAnswered() {
  return g_quit_answered;
}

// static
bool ShellHandler::AskToQuit() {
  BrowserWindowInterface* const browser =
      GetLastActiveBrowserWindowInterfaceWithAnyProfile();
  const auto found = browser ? Handlers().find(browser) : Handlers().end();
  if (found == Handlers().end() || !found->second->page_.is_connected()) {
    return false;
  }
  // A window put away in the Dock would ask where nobody sees it.
  if (ui::BaseWindow* const window = browser->GetWindow();
      !window || window->IsMinimized()) {
    return false;
  }
  found->second->page_->OnActionRequested("quit.ask");
  return true;
}

void ShellHandler::IsDefaultBrowser(IsDefaultBrowserCallback callback) {
  // Asking the system takes a moment, and is done off this thread.
  base::MakeRefCounted<shell_integration::DefaultBrowserWorker>()
      ->StartCheckIsDefault(base::BindOnce(
          [](IsDefaultBrowserCallback callback,
             shell_integration::DefaultWebClientState state) {
            std::move(callback).Run(state == shell_integration::IS_DEFAULT);
          },
          mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                      false)));
}

void ShellHandler::SetAsDefaultBrowser() {
  // A private window is not where a browser is chosen for good.
  if (browser_->GetProfile()->IsOffTheRecord()) {
    return;
  }
  base::MakeRefCounted<shell_integration::DefaultBrowserWorker>()
      ->StartSetAsDefault(base::DoNothing());
}

void ShellHandler::EnabledStateChangedForCommand(int id, bool enabled) {
  const std::optional<mojom::Command> command = CommandOf(id);
  if (command) {
    page_->OnCommandStateChanged(mojom::CommandState::New(*command, enabled));
  }
}

mojom::WindowStatePtr ShellHandler::WindowState() const {
  ui::BaseWindow* const window = browser_->GetWindow();
  const ShellHost* const host = ShellHost::FromWebContents(shell_contents_);
  ExclusiveAccessManager* const exclusive =
      ExclusiveAccessManager::From(browser_);
  return mojom::WindowState::New(
      browser_->IsActive(), window && window->IsFullscreen(),
      exclusive &&
          exclusive->fullscreen_controller()->IsWindowFullscreenForTabOrPending(),
      browser_->GetProfile()->IsOffTheRecord(),
      host ? host->GetAccentColor() : std::string(),
      browser_->GetSessionID().id(), ProfileKey(browser_->GetProfile()),
      IsLittle(browser_),
      IsLittle(browser_)
          ? LittleWindows()[browser_->GetSessionID()].origin_space
          : std::string(),
      IsLittle(browser_) && LittleWindows()[browser_->GetSessionID()].empty);
}

void ShellHandler::OnWindowStateChanged(BrowserWindowInterface* browser) {
  page_->OnWindowStateChanged(WindowState());
}

}  // namespace yozora
