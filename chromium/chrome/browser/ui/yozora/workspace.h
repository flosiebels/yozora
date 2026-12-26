// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_WORKSPACE_H_
#define CHROME_BROWSER_UI_YOZORA_WORKSPACE_H_

#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/callback_list.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ref.h"
#include "base/memory/weak_ptr.h"
#include "base/timer/timer.h"
#include "chrome/browser/ui/tabs/tab_strip_model_observer.h"
#include "chrome/browser/ui/yozora/workspace_state.h"
#include "components/prefs/pref_change_registrar.h"
#include "ui/base/unowned_user_data/scoped_unowned_user_data.h"

class BrowserWindowInterface;
namespace content {
class WebContents;
}
namespace tabs {
class TabInterface;
}

namespace yozora {

// One controller per ordinary browser window. Chromium owns all live tabs,
// navigation and session restore. Only the space membership is extra data.
class Workspace final : public TabStripModelObserver {
 public:
  DECLARE_USER_DATA(Workspace);

  explicit Workspace(BrowserWindowInterface& browser);
  ~Workspace() override;
  Workspace(const Workspace&) = delete;
  Workspace& operator=(const Workspace&) = delete;

  static Workspace* From(BrowserWindowInterface* browser);
  base::CallbackListSubscription Observe(base::RepeatingClosure callback);
  base::WeakPtr<Workspace> GetWeakPtr() { return weak_.GetWeakPtr(); }
  const WorkspaceState& state() const { return state_; }
  const std::string& current() const { return current_; }
  bool IsPrivate() const;
  // The name of the theme the window is drawn in. See theme.ts.
  std::string Theme() const;

  void Select(std::string id, std::optional<GURL> url = std::nullopt);
  void OpenPage(std::string_view page, bool foreground = true);
  void OpenWhiteboard(const std::string& id);
  // Opens What's New after an update, in front of what was open before it.
  void OpenChangelog();
  void OpenShortcut(const Shortcut& shortcut);
  void ForgetShortcut(std::string id);
  void MoveActive(std::string space);
  void ToggleShortcut(bool favorite, std::string folder = {});
  void CreateSpace(std::string name);
  void CreateFolder(std::string space, std::string name);
  void ClearTabs();
  // The trusted content pages use these narrow operations. They cannot
  // replace the workspace document or write per-tab session metadata.
  void ReportError(std::string text);
  bool SetTheme(std::string_view name);
  bool SetLittleWindows(bool on);
  bool SetSidebarRight(bool right);
  bool SetLayout(TabLayout layout);
  bool SetArchiveHours(int hours);
  bool SetRoute(std::string pattern, std::string space);
  void ForgetArchived(std::string id);
  size_t ImportBookmarks(const std::vector<Shortcut>& entries);
  bool RestoreArchived(std::string id);
  void ClearArchive();

 private:
  friend class WindowController;
  void OnTabChangedAt(tabs::TabInterface* tab,
                      TabChangeType change_type) override;
  void OnSplitTabChanged(const SplitTabChange& change) override;
  struct TabInfo {
    std::string id;
    std::string space;
    double seen;
    // The ordering key stored by earlier Yozora versions. Browser tabs can
    // be interleaved across spaces, or in native groups or splits.
    double at = 0;
    bool spare = false;
    // Open before: brought back by the browser, or moved here from another
    // window. Not one that was just asked for.
    bool restored = false;
    // What was in front until this page opened by itself.
    std::string opened_over = {};
    bool audible = false;
    bool muted = false;
    std::optional<bool> requested_mute = std::nullopt;
    TabPlayback playback = {};
    std::optional<std::string> icon = std::nullopt;
    bool icon_active = false;
  };
  void Load();
  bool Commit();
  void SyncColorScheme();
  void ScheduleChange();
  void Notify();
  const std::string& TabIcon(tabs::TabInterface* tab, TabInfo& info);
  void UpdateSound(tabs::TabInterface* tab, TabInfo& info, base::TimeTicks now);
  bool CanSplit(content::WebContents* first,
                content::WebContents* second) const;
  void ReconcileSplits();
  void PlaceAfter(const TabInfo& anchor, const TabInfo& next);
  void RememberOrder(const std::vector<std::string>& ids);
  void Attach(content::WebContents* contents);
  void Remember(content::WebContents* contents, const TabInfo& info);
  void OnActiveChanged(content::WebContents* contents);
  void ArchiveIdleTabs();
  void OnTabStripModelChanged(
      TabStripModel* model,
      const TabStripModelChange& change,
      const TabStripSelectionChange& selection) override;
  void OnTabPinnedStateChanged(tabs::TabInterface* tab, int index) override;
  int FindTab(std::string_view id) const;
  void Open(const GURL& url, bool foreground = true);
  // The same, but a page of the browser itself is open once in a space: the
  // tab that has it comes to the front, and goes to the part asked for.
  void OpenOnce(const GURL& url, bool foreground = true);
  // The tab of the current space with that page, the one in front if several.
  content::WebContents* FindPage(const GURL& url) const;
  bool EmptyPage(content::WebContents* contents) const;
  static bool Asleep(content::WebContents* contents);
  void ShowEmpty();
  static void AddSpare(BrowserWindowInterface* browser);
  void RetireSpare(base::WeakPtr<content::WebContents> page);
  // The position of a new tab: first in the sidebar, last in a horizontal row.
  double NewPosition() const;
  void SwitchProfile(const Space& space, std::optional<GURL> url);
  static bool ReceivingSpace(const std::string& profile);
  static void PrepareProfile(
      std::string profile,
      bool receiving,
      base::OnceCallback<void(BrowserWindowInterface*)> ready);
  void FinishDeparture(
      bool current,
      const std::string& neighbour,
      const std::vector<base::WeakPtr<content::WebContents>>& tabs);

  const raw_ref<BrowserWindowInterface> browser_;
  ui::ScopedUnownedUserData<Workspace> scoped_;
  WorkspaceState state_;
  std::string current_;
  // The last page in front is per window, even for a favorite that can be
  // viewed from more than one space. An empty value means no page in front.
  std::map<std::string, std::string> last_active_;
  std::map<content::WebContents*, TabInfo> tabs_;
  bool pending_change_ = false;
  bool splits_dirty_ = true;
  bool writing_ = false;
  PrefChangeRegistrar prefs_;
  base::RepeatingClosureList changes_;
  base::RepeatingCallback<void(std::string)> on_error_;
  base::RepeatingTimer archive_timer_;
  base::WeakPtrFactory<Workspace> weak_{this};
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_YOZORA_WORKSPACE_H_
