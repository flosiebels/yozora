// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_WORKSPACE_STATE_H_
#define CHROME_BROWSER_UI_YOZORA_WORKSPACE_STATE_H_

#include <limits>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/time/time.h"
#include "base/values.h"
#include "chrome/browser/ui/yozora/window_layout.h"
#include "url/gurl.h"

namespace yozora {

// Native views read the same document as the pre-159 sidebar. A mutation only
// touches its own records so other profiles and newer fields survive a write.
struct Space {
  std::string id;
  std::string name;
  std::string icon;
  std::string profile;
};

// Transient state belongs to the live tab and never enters a saved profile.
class TabPlayback {
 public:
  enum class State { kHidden, kPaused, kPlaying };

  void Observe(const GURL& url, bool sounding, base::TimeTicks now);
  void Toggle(base::TimeTicks now);
  void Dismiss() { state_ = State::kHidden; }
  bool visible() const { return state_ != State::kHidden; }
  bool playing() const { return state_ == State::kPlaying; }

 private:
  GURL page_;
  base::TimeTicks settling_until_;
  State state_ = State::kHidden;
  bool sounding_ = false;
};

struct Shortcut {
  std::string id;
  std::string title;
  GURL url;
  std::vector<Shortcut> children;
  bool is_folder = false;
  bool collapsed = false;
  std::string icon = {};
};

// Place a promoted Peek or the right pane of a split just below the
// originating tab. Returns true if the order changed.
bool OrderAdjacent(std::vector<std::string>& order,
                   const std::string& left,
                   const std::string& right);

// What a theme looks like is in theme.ts. All that matters here is the first
// word of its name, which says whether Chromium's own UI and the pages in the
// window are light or dark with it. Nothing for a name that is not a theme's.
enum class ThemeMode { kSystem, kLight, kDark };
std::optional<ThemeMode> ModeOf(std::string_view theme);

class WorkspaceState {
 public:
  explicit WorkspaceState(std::string profile);
  ~WorkspaceState();

  void Load(std::string_view stored);
  std::optional<std::string> Serialize() const;

  const std::string& profile() const { return profile_; }
  const base::DictValue& data() const { return data_; }
  base::DictValue& data() { return data_; }
  const std::vector<Space>& spaces() const { return spaces_; }
  const Space* Find(std::string_view id) const;
  const Space& First() const;
  bool Owns(std::string_view id) const;

  std::string Add(std::string name);
  // All normal windows share the space strip. Changing an icon in it never
  // selects the space or grants access to the profile's shortcuts.
  bool SetIcon(std::string_view id, std::string_view icon);
  // Return the following space, falling back to the preceding one.
  const Space* Neighbour(std::string_view id, bool same_profile) const;
  // Prepare the new document without changing this window until any required
  // profile switch has succeeded. No destination means a confirmed deletion.
  std::optional<std::string> AfterSpaceChange(
      std::string_view id,
      std::optional<std::string_view> destination) const;
  std::vector<Shortcut> Favorites() const;
  std::vector<Shortcut> Pinned(std::string_view space) const;
  bool IsFavorite(std::string_view id) const;
  std::string AddFolder(std::string_view space, std::string name);
  bool Rename(std::string_view id, std::string name);
  bool Collapse(std::string_view id);
  bool Ungroup(std::string_view id);
  bool MoveFolder(std::string_view id,
                  std::string_view space,
                  std::string_view parent,
                  size_t index);
  bool SaveShortcut(const std::string& id,
                    const GURL& url,
                    std::string title,
                    std::string_view space,
                    bool favorite,
                    std::string_view folder = {},
                    size_t index = std::numeric_limits<size_t>::max(),
                    std::string icon = {});
  void RemoveShortcut(std::string_view id);
  std::string SpaceForShortcut(std::string_view id) const;
  std::string RouteFor(const GURL& url) const;
  bool SetRoute(std::string pattern, std::string space);
  bool ToggleExtensionPin(const std::string& id);
  // One theme for the whole browser. Empty until the first choice.
  std::string Theme() const;
  bool SetTheme(std::string_view name);
  // Which side of its windows the sidebar is on. The left, until chosen.
  bool SidebarRight() const;
  bool SetSidebarRight(bool right);
  // The tab layout of normal windows. It is shared by all profiles.
  TabLayout Layout() const;
  bool SetLayout(TabLayout layout);
  bool SetArchiveHours(int hours);
  int ArchiveHours() const;
  bool needs_initial_space() const { return needs_initial_space_; }
  // Notes the version of this browser, and says whether it is an update: once
  // for each newer version, and not when Yozora is started for the first time.
  bool NoteVersion(const std::string& version);
  void Archive(const GURL& url,
               const std::string& title,
               std::string_view space,
               double now,
               std::string_view id = {});

 private:
  base::DictValue* Folder(std::string_view id);
  void UpdateSpaces();
  base::DictValue* Record(std::string_view id);
  base::ListValue* FavoriteIds();
  const base::ListValue* FavoriteIds() const;
  std::vector<Shortcut> ReadShortcuts(const base::ListValue* ids,
                                      std::string_view space) const;

  const std::string profile_;
  base::DictValue data_;
  std::vector<Space> spaces_;
  bool writable_ = false;
  bool needs_initial_space_ = false;
};

std::string NewId(std::string_view prefix);
std::string StringOr(const base::DictValue& dict,
                     std::string_view key,
                     std::string_view fallback = {});

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_YOZORA_WORKSPACE_STATE_H_
