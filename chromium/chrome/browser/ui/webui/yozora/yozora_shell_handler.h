// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_HANDLER_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_HANDLER_H_

#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "base/callback_list.h"
#include "base/containers/flat_map.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/scoped_observation.h"
#include "base/timer/timer.h"
#include "chrome/browser/command_observer.h"
#include "chrome/browser/ui/toolbar/toolbar_actions_model.h"
#include "chrome/browser/extensions/extension_action_dispatcher.h"
#include "chrome/browser/media/webrtc/media_stream_capture_indicator.h"
#include "chrome/browser/profiles/profile_attributes_storage.h"
#include "chrome/browser/profiles/profile_attributes_storage_observer.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell.mojom.h"
#include "base/scoped_multi_source_observation.h"
#include "components/bookmarks/browser/base_bookmark_model_observer.h"
#include "components/bookmarks/browser/bookmark_model.h"
#include "components/download/content/public/all_download_item_notifier.h"
#include "components/find_in_page/find_result_observer.h"
#include "components/find_in_page/find_tab_helper.h"
#include "components/infobars/core/infobar_manager.h"
#include "components/omnibox/browser/autocomplete_controller.h"
#include "components/prefs/pref_change_registrar.h"
#include "components/search_engines/template_url_service.h"
#include "components/search_engines/template_url_service_observer.h"
#include "extensions/browser/extension_registry.h"
#include "extensions/browser/extension_registry_observer.h"
#include "mojo/public/cpp/bindings/pending_receiver.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/receiver.h"
#include "mojo/public/cpp/bindings/remote.h"

class BrowserWindowInterface;

namespace content {
class WebContents;
}  // namespace content

namespace tabs {
class TabInterface;
}  // namespace tabs

namespace yozora {

// Answers the shell page: runs the browser's commands for it, tells it which
// of them can be run and what state the window is in, and passes on where it
// wants the web page put. One per shell page; gone when the page is.
class ShellHandler : public mojom::ShellHandler,
                     public extensions::ExtensionActionDispatcher::Observer,
                     public ToolbarActionsModel::Observer,
                     public find_in_page::FindResultObserver,
                     public bookmarks::BaseBookmarkModelObserver,
                     public CommandObserver,
                     public AutocompleteController::Observer,
                     public TemplateURLServiceObserver,
                     public infobars::InfoBarManager::Observer,
                     public extensions::ExtensionRegistryObserver,
                     public download::AllDownloadItemNotifier::Observer,
                     public MediaStreamCaptureIndicator::Observer,
                     public ProfileAttributesStorage::Observer {
 public:
  ShellHandler(content::WebContents* shell_contents,
               BrowserWindowInterface* browser,
               mojo::PendingReceiver<mojom::ShellHandler> receiver,
               mojo::PendingRemote<mojom::ShellPage> page);
  ShellHandler(const ShellHandler&) = delete;
  ShellHandler& operator=(const ShellHandler&) = delete;
  ~ShellHandler() override;

  // mojom::ShellHandler:
  void ExecuteCommand(mojom::Command command) override;
  void GetCommandStates(GetCommandStatesCallback callback) override;
  void SetContentBounds(const gfx::Rect& bounds,
                        float corner_radius,
                        bool shown) override;
  void GetWindowState(GetWindowStateCallback callback) override;
  void SetOverlay(const std::optional<gfx::Rect>& bounds,
                  bool takes_keyboard) override;
  void Navigate(const GURL& url) override;
  void FocusPage() override;
  void SetWindowControls(bool visible, int32_t inset) override;
  void SetPressDragAreas(const std::vector<gfx::Rect>& areas) override;
  void CopyText(const std::string& text) override;
  void GetStoredState(GetStoredStateCallback callback) override;
  void ShowMenu(std::vector<mojom::MenuItemPtr> items,
                ShowMenuCallback callback) override;
  void Confirm(const std::string& title,
               const std::string& message,
               ConfirmCallback callback) override;
  void SetTabData(const std::string& tab_id, const std::string& data) override;
  void GetTabData(const std::vector<std::string>& tab_ids,
                  GetTabDataCallback callback) override;
  void NavigateTab(const std::string& tab_id, const GURL& url) override;
  void UnloadTab(const std::string& tab_id,
                 UnloadTabCallback callback) override;
  void GetUnloadedTabs(const std::vector<std::string>& tab_ids,
                       GetUnloadedTabsCallback callback) override;
  void SetTabMuted(const std::string& tab_id, bool muted) override;
  void SetTabPlaying(const std::string& tab_id, bool playing) override;
  void SplitTabs(const std::string& tab_id,
                 const std::string& other_tab_id,
                 SplitTabsCallback callback) override;
  void UnsplitTab(const std::string& tab_id) override;
  void SetSplitRatio(const std::string& tab_id, double ratio) override;
  void RunPageScript(const std::string& tab_id,
                     mojom::PageScript script,
                     RunPageScriptCallback callback) override;
  void FindInTab(const std::string& tab_id,
                 const std::string& text,
                 bool forward) override;
  void StopFinding(const std::string& tab_id, bool keep_selection) override;
  void ShowSiteInfo() override;
  void ShowBlockedPopups() override;
  void GetBookmarked(const std::vector<GURL>& urls,
                     GetBookmarkedCallback callback) override;
  void OpenTabBehind(const GURL& url,
                     const std::string& data,
                     OpenTabBehindCallback callback) override;
  void SetPeek(const std::optional<std::string>& tab_id,
               const gfx::Rect& bounds,
               float corner_radius) override;
  void GetSuggestions(const std::string& text,
                      GetSuggestionsCallback callback) override;
  void GetTopSites(GetTopSitesCallback callback) override;
  void GetSearchEngine(GetSearchEngineCallback callback) override;
  void GetSearchSuggestions(const std::string& text,
                            GetSearchSuggestionsCallback callback) override;
  void SetStoredState(const std::string& state) override;
  void GetNotices(const std::string& tab_id,
                  GetNoticesCallback callback) override;
  void AnswerNotice(const std::string& tab_id,
                    int32_t id,
                    mojom::NoticeAnswer answer) override;
  void GetBlockingSite(const std::string& tab_id,
                       GetBlockingSiteCallback callback) override;
  void SetTabBlocking(const std::string& tab_id,
                      const std::string& site,
                      bool blocking,
                      SetTabBlockingCallback callback) override;
  void GetExtensionButtons(GetExtensionButtonsCallback callback) override;
  void PressExtensionButton(const std::string& id,
                            const std::optional<gfx::Rect>& button) override;
  void ShowExtensionButtonMenu(const std::string& id) override;
  void GetTabIndicators(const std::string& tab_id,
                        GetTabIndicatorsCallback callback) override;
  void GetFindText(GetFindTextCallback callback) override;
  void GetBuildInfo(GetBuildInfoCallback callback) override;
  void ReadWhiteboards(ReadWhiteboardsCallback callback) override;
  void WriteWhiteboard(const std::string& id,
                  const std::string& text,
                  WriteWhiteboardCallback callback) override;
  void DeleteWhiteboard(const std::string& id,
                   DeleteWhiteboardCallback callback) override;
  void CaptureTab(const std::string& tab_id,
                  const std::optional<gfx::Rect>& part,
                  const std::string& whiteboard_id,
                  const std::string& image,
                  CaptureTabCallback callback) override;
  void GetBlockerUpdates(GetBlockerUpdatesCallback callback) override;
  void SetBlockerUpdates(bool on, SetBlockerUpdatesCallback callback) override;
  void GetBookmarksBar(GetBookmarksBarCallback callback) override;
  void GetProfiles(GetProfilesCallback callback) override;
  void CreateProfile(const std::string& name,
                     CreateProfileCallback callback) override;
  void ShowSpaceInProfile(const std::string& key,
                          const std::string& space_id,
                          const std::optional<GURL>& url,
                          ShowSpaceInProfileCallback callback) override;
  void TakeWantedSpace(TakeWantedSpaceCallback callback) override;
  void OpenLittleWindow(const std::optional<GURL>& url,
                        const std::string& space_id) override;
  void KeepLittleTab(const std::string& tab_id,
                     KeepLittleTabCallback callback) override;
  void TakeOutsideLinks(TakeOutsideLinksCallback callback) override;
  void ActivateWindow() override;

  // ProfileAttributesStorage::Observer:
  void OnProfileAdded(const base::FilePath& profile_path) override;
  void OnProfileWasRemoved(const base::FilePath& profile_path,
                           const std::u16string& profile_name) override;
  void OnProfileNameChanged(const base::FilePath& profile_path,
                            const std::u16string& old_profile_name) override;
  void OnProfileIsOmittedChanged(const base::FilePath& profile_path) override;
  void GetDownloads(GetDownloadsCallback callback) override;
  void LookForMissingDownloads() override;
  void OpenDownload(const std::string& id) override;
  void ShowDownloadInFolder(const std::string& id) override;
  void GetSetting(mojom::Setting setting, GetSettingCallback callback) override;
  void SetSetting(mojom::Setting setting, bool on) override;
  void IsDefaultBrowser(IsDefaultBrowserCallback callback) override;
  void SetAsDefaultBrowser() override;
  void Quit() override;
  void GetAppIcon(GetAppIconCallback callback) override;
  void SetAppIcon(const std::string& name) override;

  // Lets the shell of `browser`'s window, if it has one that is running,
  // answer a command of the browser's in the browser's place: those that
  // would use the address bar, which a Yozora window does not show, and
  // those that are about the shell's own interface (see ActionOf in the
  // .cc file).
  // Returns whether it did.
  static bool TakeCommand(BrowserWindowInterface* browser, int command_id);

  // ⌘Q was pressed with "Warn Before Quitting" on: lets the shell of the
  // window last in use ask, in its own look, whether to quit or only close
  // the tab in front. Its answer comes as Quit(). Returns whether a shell
  // asks; the browser's own panel asks otherwise.
  static bool AskToQuit();

  // Whether a shell is quitting the browser right now, having asked: the
  // browser then does not ask again on the way out.
  static bool QuitIsAnswered();

  // Lets the shell of `browser`'s window, if it has one that is running,
  // answer a link in `source` that was pressed for a peek at `url`.
  // Returns whether it did.
  static bool TakePeek(BrowserWindowInterface* browser,
                       content::WebContents* source,
                       const GURL& url);

  // Lets the shell of `browser`'s window show where the link under the
  // pointer leads (`url`; empty when the pointer is over none), in place of
  // the browser's own bubble for it. Returns whether it did.
  static bool TakeTargetURL(BrowserWindowInterface* browser, const GURL& url);

  // Hands a link that was opened from another program to the shell of the
  // ordinary window last in use, for it to open where it belongs: in the
  // space its site was given, or in a little window. Returns whether there
  // was a shell to take it; if not, the browser opens it as it would.
  static bool TakeOutsideLink(const GURL& url);

  // Lets the shell of `browser`'s window put away the page it shows in a
  // peek, if it shows one: for the Escape key, when no page had a use for
  // it. Returns whether there was one to put away.
  static bool TakeEscape(BrowserWindowInterface* browser);

  // Tells the shell of the window `contents` is a tab of, if it has one,
  // that what the browser's address bar would show about that page may
  // have changed: the browser has just brought its own address bar up to
  // date for it.
  static void LocationBarUpdated(content::WebContents* contents);

  // Tells the shell of `browser`'s window, if it has one, that the panel of
  // the extension `id` is open there now, or with an empty `id` that none
  // is, and why.
  static void ExtensionPanelChanged(BrowserWindowInterface* browser,
                                    const std::string& id,
                                    mojom::ExtensionPanelGone gone);

  // Whether the shell of `browser`'s window shows what the browser has to
  // say about `contents`, the page of one of its tabs: then the browser's
  // own bar over that page is not shown. So when the shell has asked for a
  // tab's notices (GetNotices), and each of that page's bars is one it can
  // be told.
  static bool ShowsNotices(BrowserWindowInterface* browser,
                           content::WebContents* contents);

  // CommandObserver:
  void EnabledStateChangedForCommand(int id, bool enabled) override;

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

  // download::AllDownloadItemNotifier::Observer:
  void OnDownloadCreated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadUpdated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadRemoved(content::DownloadManager* manager,
                         download::DownloadItem* item) override;

  // infobars::InfoBarManager::Observer:
  void OnInfoBarAdded(infobars::InfoBar* infobar) override;
  void OnInfoBarRemoved(infobars::InfoBar* infobar, bool animate) override;
  void OnInfoBarReplaced(infobars::InfoBar* old_infobar,
                         infobars::InfoBar* new_infobar) override;
  void OnManagerWillBeDestroyed(infobars::InfoBarManager* manager) override;

 private:
  // The tab of this window that the tab strip's interface calls `tab_id`,
  // or null.
  tabs::TabInterface* Tab(const std::string& tab_id) const;
  content::WebContents* TabContents(const std::string& tab_id) const;
  mojom::WindowStatePtr WindowState() const;
  void OnWindowStateChanged(BrowserWindowInterface* browser);
  void OnStoredStateChanged();
  // Has the shell of `browser` show a space, now if it is running and when
  // it asks if it is not yet: see ShowSpaceInProfile.
  static void WantSpace(std::optional<gfx::Rect> bounds,
                        std::string space_id,
                        std::optional<GURL> url,
                        ShowSpaceInProfileCallback done,
                        BrowserWindowInterface* browser);
  // The page has asked what its window was opened to show, and so listens
  // for what is wanted of it from then on. Before that, what is wanted is
  // kept for it to ask for: told to a page that does not listen yet, it
  // would be lost.
  bool takes_wants_ = false;
  // The page has asked for the links from other programs that were held for
  // it (TakeOutsideLinks), and so knows where links go: from then on it is
  // told of each as it comes.
  bool takes_links_ = false;
  // The second half of KeepLittleTab, once there is a window to keep the
  // tab in; `target` is none if no window could be opened for it.
  void KeepLittleTabIn(const std::string& tab_id,
                       KeepLittleTabCallback callback,
                       BrowserWindowInterface* target);
  mojom::SearchEnginePtr SearchEngine() const;
  // Answers the open question about search suggestions with what has been
  // found so far, and stops looking.
  void AnswerSearchSuggestions();
  // Tells the page that the notices of the tab `infobar` is a bar of have
  // changed.
  void NoticesChanged(infobars::InfoBar* infobar);
  // Tells the page, before long, that the list of downloads changed.
  void DownloadsChanged();
  // The download the shell knows as `id`, if it is one of those it is shown.
  download::DownloadItem* DownloadOf(const std::string& id) const;
  // Tells the page that a setting it has a switch for was switched.
  void OnSettingChanged(mojom::Setting setting);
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

  // Tells of the stored state being written, by any window's shell.
  PrefChangeRegistrar stored_state_;
  // Tells of profiles being added, taken away and renamed.
  base::ScopedObservation<ProfileAttributesStorage,
                          ProfileAttributesStorage::Observer>
      profiles_{this};
  // This one is doing the writing: its own page knows what it wrote.
  bool storing_ = false;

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

  // Tells of the profile's downloads. Made when first asked for them.
  std::unique_ptr<download::AllDownloadItemNotifier> downloads_;
  // A file arrives in many pieces, each of them a change: the page is told
  // once a moment, not with each.
  base::OneShotTimer downloads_changed_;

  // Tells of a page being shown larger or smaller.
  base::CallbackListSubscription zoom_changed_;
  // Tells of a page beginning to use the camera or the microphone, or
  // ceasing to.
  scoped_refptr<MediaStreamCaptureIndicator> capture_;

  // Tells of the settings the shell has a switch for being switched: the
  // profile's, and the browser's own (local state).
  PrefChangeRegistrar settings_;
  PrefChangeRegistrar browser_settings_;

  // Tells of the search engine being changed.
  base::ScopedObservation<TemplateURLService, TemplateURLServiceObserver>
      search_engines_{this};
  // What the page was last told the search engine is.
  mojom::SearchEnginePtr told_engine_;

  mojo::Receiver<mojom::ShellHandler> receiver_;
  mojo::Remote<mojom::ShellPage> page_;

  base::WeakPtrFactory<ShellHandler> weak_factory_{this};
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_HANDLER_H_
