// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_WINDOW_CONTROLLER_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_WINDOW_CONTROLLER_H_

#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <tuple>
#include <utility>
#include <vector>

#include "base/callback_list.h"
#include "base/containers/flat_map.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/scoped_multi_source_observation.h"
#include "base/scoped_observation.h"
#include "base/timer/timer.h"
#include "chrome/browser/extensions/extension_action_dispatcher.h"
#include "chrome/browser/media/webrtc/media_stream_capture_indicator.h"
#include "chrome/browser/ui/toolbar/toolbar_actions_model.h"
#include "chrome/browser/ui/webui/yozora/window_types.mojom.h"
#include "chrome/browser/ui/webui/yozora/yozora_page.mojom.h"
#include "chrome/browser/ui/yozora/window_frame.h"
#include "chrome/browser/ui/yozora/workspace.h"
#include "components/bookmarks/browser/base_bookmark_model_observer.h"
#include "components/bookmarks/browser/bookmark_model.h"
#include "components/find_in_page/find_result_observer.h"
#include "components/find_in_page/find_tab_helper.h"
#include "components/infobars/core/infobar_manager.h"
#include "components/omnibox/browser/autocomplete_controller.h"
#include "components/search_engines/template_url_service.h"
#include "components/search_engines/template_url_service_observer.h"
#include "extensions/browser/extension_registry.h"
#include "extensions/browser/extension_registry_observer.h"
#include "mojo/public/cpp/bindings/pending_receiver.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/receiver_set.h"
#include "mojo/public/cpp/bindings/remote.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/size.h"

class BrowserWindowInterface;

namespace content {
class WebContents;
}  // namespace content

namespace tabs {
class TabInterface;
}  // namespace tabs

namespace yozora {
class Downloads;

// One per native window. Only WebContents created by its three frame Views
// can receive paint updates or dispatch control events.
class WindowController final
    : public mojom::SurfaceHandler,
      public extensions::ExtensionActionDispatcher::Observer,
      public ToolbarActionsModel::Observer,
      public find_in_page::FindResultObserver,
      public bookmarks::BaseBookmarkModelObserver,
      public AutocompleteController::Observer,
      public TemplateURLServiceObserver,
      public infobars::InfoBarManager::Observer,
      public extensions::ExtensionRegistryObserver,
      public MediaStreamCaptureIndicator::Observer {
 public:
  WindowController(BrowserWindowInterface* browser,
                   content::WebContents* frame,
                   content::WebContents* overlay,
                   content::WebContents* scrim);
  ~WindowController() override;
  WindowController(const WindowController&) = delete;
  WindowController& operator=(const WindowController&) = delete;
  static bool IsLittleWindow(BrowserWindowInterface* browser);
  static std::string Accent(BrowserWindowInterface* browser);
  static bool IsSurface(content::WebContents* contents);
  static void Bind(content::WebContents* contents,
                   mojo::PendingReceiver<mojom::SurfaceHandler> receiver);
  void Resize(const gfx::Size& size);
  static bool TakeCommand(BrowserWindowInterface* browser, int command_id);
  static bool AskToQuit();
  static bool QuitIsAnswered();
  static bool TakePeek(BrowserWindowInterface* browser,
                       content::WebContents* source,
                       const GURL& url);
  // Shows the address of the hovered link at the bottom of the sidebar. Returns
  // false if there is no sidebar, so that Chromium's status bubble shows it.
  static bool TakeTargetURL(BrowserWindowInterface* browser, const GURL& url);
  // Whether `browser` has a horizontal tab layout.
  static bool HasBars(BrowserWindowInterface* browser);
  // Shows the tab layout menu at the pointer, for right-clicks on draggable
  // parts of the frame. Returns false in windows without this menu.
  static bool ShowLayoutMenu(BrowserWindowInterface* browser);
  static bool TakeEscape(BrowserWindowInterface* browser);
  static void LocationBarUpdated(content::WebContents* contents);
  static void ExtensionPanelChanged(BrowserWindowInterface* browser,
                                    const std::string& id,
                                    mojom::ExtensionPanelGone gone);
  static bool ShowsNotices(BrowserWindowInterface* browser,
                           content::WebContents* contents);
  static bool RouteLink(const GURL& url);
  // Brings a window with a sidebar forward and shows its update card. False
  // if none is open; the next one to open then shows it.
  static bool RevealUpdate();
  // Shows a download notice in the last used window of `profile`.
  static void Tell(Profile* profile, LibraryNews news);
  // Whether `browser` shows download notices at its Library button. Chromium's
  // download bubble does not open by itself there.
  static bool TellsOfDownloads(BrowserWindowInterface* browser);

 private:
  void Watch(mojo::PendingRemote<mojom::SurfaceClient> client) override;
  void Activate(mojom::GesturePtr event) override;
  // The window with a sidebar that was last in use. None if none is open.
  static WindowController* LastUsed();
  bool Connected() const;
  void Schedule();
  void Paint();
  FrameState Snapshot();
  bool Command(int command);
  void Close(const std::string& id);
  void Select(const std::string& id);
  void Dismiss();
  bool HasBars() const;
  // Closes the panel below a button in a horizontal tab layout.
  void ClosePanel();
  void Find(bool forward, bool refocus = false);
  void SearchPage(bool forward);
  void Peek(const GURL& url);
  void EndPeek(bool expand, bool split);
  void Toast(std::string text);
  void Query(std::string text, bool autocomplete);
  void Matches(int version,
               bool autocomplete,
               std::vector<mojom::PageSuggestionPtr> pages);
  void Suggested(int version, const std::vector<std::string>& terms);
  void Accept(std::string id, std::string text, bool alternate);
  void SaveBoardCard(std::string id, GURL url, std::optional<gfx::Rect> part);
  void FinishCapture(const gfx::Rect& part);
  void BeginBoardAction(std::string id, bool capture);
  void PresentMenu(std::string name, std::string id);
  void Choose(std::string action, std::string id);
  struct SpaceChange;
  void RequestSpaceChange(std::string id,
                          std::optional<std::string> destination);
  void PrepareSpaceChange(std::unique_ptr<SpaceChange> change, bool accepted);
  void ApplySpaceChange(std::unique_ptr<SpaceChange> change,
                        BrowserWindowInterface* target);
  void Edit(std::string id, std::string text);
  void Drop(const std::string& id, const std::string& target);
  void OnExtensionChanged(const std::string& id,
                          mojom::ExtensionPanelGone gone);
  using ShowMenuCallback =
      base::OnceCallback<void(const std::optional<std::string>&)>;
  using ConfirmCallback = base::OnceCallback<void(bool)>;
  using SplitTabsCallback = base::OnceCallback<void(bool)>;
  using KeepLittleTabCallback = base::OnceCallback<void(bool)>;
  using RunPageScriptCallback = base::OnceCallback<void(const std::string&)>;
  using GetSuggestionsCallback =
      base::OnceCallback<void(std::vector<mojom::PageSuggestionPtr>)>;
  using GetTopSitesCallback = GetSuggestionsCallback;
  using GetSearchSuggestionsCallback =
      base::OnceCallback<void(const std::vector<std::string>&)>;
  void ShowMenu(std::vector<mojom::MenuItemPtr> items,
                ShowMenuCallback callback);
  void Confirm(const std::string& title,
               const std::string& message,
               ConfirmCallback callback);
  void SplitTabs(const std::string& tab_id,
                 const std::string& other_tab_id,
                 SplitTabsCallback callback);
  // Whether a tab can be half of a new split.
  bool CanJoinSplit(const std::string& tab_id) const;
  void UnsplitTab(const std::string& tab_id);
  void SetSplitRatio(const std::string& tab_id, double ratio);
  void RunPageScript(const std::string& tab_id,
                     mojom::PageScript script,
                     RunPageScriptCallback callback);
  void FindInTab(const std::string& tab_id,
                 const std::string& text,
                 bool forward);
  void StopFinding(const std::string& tab_id, bool keep_selection);
  void ShowSiteInfo();
  void ShowBlockedPopups();
  void ToggleMute(const std::string& tab_id);
  void SetTabPlaying(const std::string& tab_id, bool playing);
  void GetSuggestions(const std::string& text, GetSuggestionsCallback callback);
  void GetTopSites(GetTopSitesCallback callback);
  void GetSearchSuggestions(const std::string& text,
                            GetSearchSuggestionsCallback callback);
  void Navigate(const GURL& url);
  void FocusPage();
  void CopyText(const std::string& text);
  void OpenLittleWindow(const std::optional<GURL>& url,
                        const std::string& space_id);
  void KeepLittleTab(const std::string& tab_id, KeepLittleTabCallback callback);
  void CollectNotices(content::WebContents* contents, FrameState& frame);
  void AnswerNotice(const std::string& tab_id,
                    int32_t id,
                    mojom::NoticeAnswer answer);
  void ToggleReader();
  void CollectReader(content::WebContents* contents, FrameState& frame);
  void CollectIndicators(content::WebContents* contents, FrameState& frame);
  void CollectDownloads(FrameState& frame);
  // The notice at the Library button for new downloads and captures.
  void AddNews(LibraryNews news);
  void ShowNews();
  void OpenNews();
  void ShowNewsInFinder();
  // Keeps the notice open while it is hovered or focused.
  void HoldNews(bool on);
  void LeaveNews();
  void EndNews();
  void OnLibraryChanged();
  // Whether the Library is visible in a section that lists items of `kind`.
  bool LibraryShows(LibraryNews::Kind kind) const;
  void Quit();
  // AutocompleteController::Observer:
  void OnResultChanged(AutocompleteController* controller,
                       bool default_match_changed) override;

  // extensions::ExtensionActionDispatcher::Observer:
  void OnExtensionActionUpdated(
      extensions::ExtensionAction* extension_action,
      content::WebContents* web_contents,
      content::BrowserContext* browser_context) override;
  void OnShuttingDown() override;

  // find_in_page::FindResultObserver:
  void OnFindResultAvailable(content::WebContents* web_contents) override;
  void OnFindTabHelperDestroyed(find_in_page::FindTabHelper* helper) override;

  // bookmarks::BaseBookmarkModelObserver:
  void BookmarkModelChanged() override;
  void BookmarkModelBeingDeleted() override;

  // TemplateURLServiceObserver:
  void OnTemplateURLServiceChanged() override;
  void OnTemplateURLServiceShuttingDown() override;

  // ToolbarActionsModel::Observer:
  void OnToolbarActionAdded(const ToolbarActionsModel::ActionId& id) override;
  void OnToolbarActionRemoved(const ToolbarActionsModel::ActionId& id) override;
  void OnToolbarActionUpdated(const ToolbarActionsModel::ActionId& id) override;
  void OnToolbarModelInitialized() override;
  void OnToolbarPinnedActionsChanged() override;

  // extensions::ExtensionRegistryObserver:
  void OnExtensionLoaded(content::BrowserContext* browser_context,
                         const extensions::Extension* extension) override;
  void OnExtensionUnloaded(content::BrowserContext* browser_context,
                           const extensions::Extension* extension,
                           extensions::UnloadedExtensionReason reason) override;

  // MediaStreamCaptureIndicator::Observer:
  void OnIsCapturingVideoChanged(content::WebContents* web_contents,
                                 bool is_capturing_video) override;
  void OnIsCapturingAudioChanged(content::WebContents* web_contents,
                                 bool is_capturing_audio) override;

  // infobars::InfoBarManager::Observer:
  void OnInfoBarAdded(infobars::InfoBar* infobar) override;
  void OnInfoBarRemoved(infobars::InfoBar* infobar, bool animate) override;
  void OnInfoBarReplaced(infobars::InfoBar* old_infobar,
                         infobars::InfoBar* new_infobar) override;
  void OnManagerWillBeDestroyed(infobars::InfoBarManager* manager) override;
  tabs::TabInterface* Tab(const std::string& tab_id) const;
  content::WebContents* TabContents(const std::string& tab_id) const;
  mojom::WindowStatePtr WindowState() const;
  void OnWindowStateChanged(BrowserWindowInterface* browser);
  // Asks to be told when the window or a page in it enters or leaves full
  // screen. The browser makes what tells of that after the window's views, so
  // not in the constructor: done once the first of the window's pages is here.
  void ObserveFullscreen();
  // The second half of KeepLittleTab, once there is a window to keep the
  // tab in; `target` is none if no window could be opened for it.
  void KeepLittleTabIn(const std::string& tab_id,
                       KeepLittleTabCallback callback,
                       BrowserWindowInterface* target);
  // Called on the UI sequence once tab strip notifications have unwound.
  bool ForwardLittleTabs();
  mojom::SearchEnginePtr SearchEngine() const;
  // Answers the open question about search suggestions with what has been
  // found so far, and stops looking.
  void AnswerSearchSuggestions();
  // Tells the page that the notices of the tab `infobar` is a bar of have
  // changed.
  void NoticesChanged(infobars::InfoBar* infobar);
  // Tells the page, before long, that the buttons of extensions changed.
  void ExtensionButtonsChanged();
  // The number the shell knows `infobar` by, given when first asked.
  int32_t NoticeIdOf(const infobars::InfoBar* infobar);

  // Not owned. The shell's page is part of this window, and is closed before
  // the window is.
  raw_ptr<content::WebContents> shell_contents_;
  raw_ptr<BrowserWindowInterface> browser_;

  base::CallbackListSubscription became_active_;
  base::CallbackListSubscription became_inactive_;
  base::CallbackListSubscription fullscreen_changed_;
  base::CallbackListSubscription update_changed_;
  // Finds the pages that go with what is typed, the way the browser's
  // address bar does. Made when first asked.
  std::unique_ptr<AutocompleteController> autocomplete_;

  // Asks the search engine, the way the browser's address bar does. Apart
  // from the one above, which is never to ask anyone. Made when first asked.
  std::unique_ptr<AutocompleteController> search_;
  // The question that is open, if one is.
  GetSearchSuggestionsCallback search_callback_;
  // A search engine that does not answer is not waited for.
  base::OneShotTimer search_timeout_;

  // Tells of the content blocker's button changing: its count for a tab.
  base::ScopedObservation<extensions::ExtensionActionDispatcher,
                          extensions::ExtensionActionDispatcher::Observer>
      blocker_button_{this};

  // Tells how the searches of pages the shell asked for stand.
  base::ScopedMultiSourceObservation<find_in_page::FindTabHelper,
                                     find_in_page::FindResultObserver>
      finding_{this};

  // Tells of the bookmarks being changed.
  base::ScopedObservation<bookmarks::BookmarkModel,
                          bookmarks::BookmarkModelObserver>
      bookmark_model_{this};

  // Tells of the bars of the tabs whose notices the shell has asked for.
  base::ScopedMultiSourceObservation<infobars::InfoBarManager,
                                     infobars::InfoBarManager::Observer>
      notices_{this};
  // The number given to each bar the shell was told of, by where the bar
  // is in memory. A key is only ever compared, never followed: a bar's
  // number is forgotten when the bar is taken away.
  base::flat_map<uintptr_t, int32_t> notice_ids_;
  int32_t last_notice_id_ = 0;
  // The page has asked for a tab's notices, and so shows them.
  bool takes_notices_ = false;

  // Tells of extensions being added and taken away.
  base::ScopedObservation<extensions::ExtensionRegistry,
                          extensions::ExtensionRegistryObserver>
      extensions_{this};
  // Tells of an extension's button being pinned or let go, which changes
  // the order the buttons are shown in.
  base::ScopedObservation<ToolbarActionsModel, ToolbarActionsModel::Observer>
      pinned_buttons_{this};
  // The buttons of extensions change in bursts (a content blocker counts on
  // its button with every request it stops): the page is told once things
  // have been still for a moment, which also gives the toolbar's own account
  // of them time to catch up with what it is told of at the same time.
  base::OneShotTimer extension_buttons_changed_;

  // Reports the download progress. Created on first use.
  std::unique_ptr<Downloads> downloads_;
  base::CallbackListSubscription library_changed_;
  // The items of the current notice, all of one kind, and those that wait for
  // the next one.
  std::vector<LibraryNews> news_;
  std::vector<LibraryNews> next_news_;
  int news_id_ = 0;
  bool news_held_ = false;
  bool news_leaving_ = false;
  base::OneShotTimer news_timer_;

  // Tells of a page being shown larger or smaller.
  base::CallbackListSubscription zoom_changed_;
  // Tells of a page beginning to use the camera or the microphone, or
  // ceasing to.
  scoped_refptr<MediaStreamCaptureIndicator> capture_;

  // Tells of the search engine being changed.
  base::ScopedObservation<TemplateURLService, TemplateURLServiceObserver>
      search_engines_{this};

  Workspace workspace_;
  base::CallbackListSubscription workspace_changed_;
  base::WeakPtr<content::WebContents> overlay_;
  base::WeakPtr<content::WebContents> scrim_;
  mojo::ReceiverSet<mojom::SurfaceHandler, Surface> receivers_;
  std::map<Surface, mojo::Remote<mojom::SurfaceClient>> clients_;
  std::map<Surface, std::string> painted_;
  bool pending_ = false;
  gfx::Size size_;
  bool first_frame_ = true;
  std::optional<std::tuple<bool, int, int>> last_controls_;
  bool floating_ = false;
  bool instant_ = false;
  // The hidden sidebar came out for the update card, and leaves with it.
  bool revealed_for_update_ = false;
  // The footer menu can change the icon of a space of another profile.
  struct IconTarget {
    std::string space;
    std::string opened_in;
  };
  std::optional<IconTarget> choosing_icon_;
  // See FrameState. The extension grid uses the same anchor.
  std::string panel_;
  gfx::Rect panel_anchor_;
  bool extensions_open_ = false;
  bool panel_closed_by_window_ = false;
  bool quitting_ = false;
  FindSession find_;
  OverlayKeyboard keyboard_;
  std::string editing_;
  std::string focused_edit_;
  std::string selected_;
  std::string hovered_;
  std::string peek_;
  std::string little_page_;
  std::set<std::string> forwarding_;
  std::string command_;
  std::string initial_text_;
  std::string query_;
  std::string completion_;
  std::string toast_;
  std::string extension_;
  std::string capture_tab_;
  GURL capture_url_;
  int matches_ = 0;
  int match_ = 0;
  int toast_id_ = 0;
  int edit_id_ = 0;
  int query_id_ = 0;
  std::vector<Suggestion> suggestions_;
  std::map<std::string, GURL> destinations_;
  std::map<std::string, std::string> actions_;
  base::OneShotTimer toast_timer_;
  base::OneShotTimer suggestion_timer_;
  base::WeakPtrFactory<WindowController> weak_factory_{this};
};

}  // namespace yozora
#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_WINDOW_CONTROLLER_H_
