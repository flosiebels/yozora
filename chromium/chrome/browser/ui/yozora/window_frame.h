// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_WINDOW_FRAME_H_
#define CHROME_BROWSER_UI_YOZORA_WINDOW_FRAME_H_

#include <map>
#include <string>
#include <string_view>
#include <vector>

#include "base/values.h"
#include "chrome/browser/ui/yozora/browser_update.h"
#include "chrome/browser/ui/yozora/window_layout.h"
#include "chrome/browser/ui/yozora/workspace_state.h"

namespace yozora {

enum class Surface { kFrame, kOverlay, kScrim };

// Opening the Mac find bar selects its text. Stepping advances the search.
// Typing the same text over a selection is neither of those operations.
class FindSession {
 public:
  bool Request(std::string_view shared, bool focus);
  bool Type(std::string_view text, bool share);
  void Close() { open_ = false; }

  bool open() const { return open_; }
  const std::string& text() const { return text_; }
  int focus_request() const { return focus_request_; }
  int replacement() const { return replacement_; }

 private:
  bool open_ = false;
  std::string text_;
  std::string last_shared_;
  int focus_request_ = 0;
  int replacement_ = 0;
};

struct FrameTab {
  std::string id;
  std::string title;
  std::string url;
  std::string host;
  std::string icon;
  std::string split;
  bool awake = true;
  bool loading = false;
  bool audible = false;
  bool muted = false;
  bool away = false;
  bool playing = false;
  double at = 0;
};

struct FrameSpace {
  std::string id;
  std::string name;
  std::string icon;
  std::vector<Shortcut> pinned;
  std::vector<std::string> tabs;
};

struct Extension {
  std::string id;
  std::string title;
  std::string icon;
  bool enabled = true;
  bool open = false;
  bool pinned = false;
};

struct Suggestion {
  std::string id;
  std::string kind;
  std::string title;
  std::string detail;
  std::string icon;
  bool bookmarked = false;
  // A page of the browser itself, never one from the web.
  bool built_in = false;
  std::string key;
};

// A row of the downloads in the sidebar: a file, or one on its way.
struct FrameDownload {
  std::string id;
  std::string name;
  std::string note;
  std::string group;
  std::string icon;
  double progress = -1;
  bool blocked = false;
};

struct FrameDownloads {
  bool open = false;
  // The folder has been read, and macOS lets Yozora see it.
  bool ready = false;
  bool allowed = true;
  // There are more files than these.
  bool more = false;
  std::vector<FrameDownload> running;
  std::vector<FrameDownload> files;
};

struct FrameNotice {
  FrameNotice(int id,
              std::string_view text,
              std::string_view accept_label,
              std::string_view cancel_label,
              std::string_view link_label,
              bool closeable);

  int id;
  std::string message;
  std::string full;
  std::string accept;
  std::string cancel;
  std::string link;
  bool closeable;
};

// A projection of one native window. Only rendered controls are sent to its
// registered surfaces. Session data, profile prefs and menu actions stay here.
struct FrameState {
  WindowMetrics metrics;
  BrowserUpdate update;
  std::vector<FrameSpace> spaces;
  std::vector<Shortcut> favorites;
  std::map<std::string, FrameTab, std::less<>> tabs;
  std::vector<Extension> extensions;
  std::vector<FrameNotice> notices;
  std::vector<Suggestion> suggestions;
  std::string current;
  std::string little_destination;
  std::string selected;
  std::string media;
  std::string editing;
  std::string hovered;
  std::string command;
  std::string query;
  std::string completion;
  std::string initial_text;
  std::string find_text;
  int find_focus = 0;
  int find_replacement = 0;
  std::string toast;
  std::string accent;
  std::string theme;
  bool focused = true;
  bool back = false;
  bool forward = false;
  bool bookmarked = false;
  bool readable = false;
  bool reading = false;
  bool popups = false;
  bool camera = false;
  bool microphone = false;
  bool quitting = false;
  bool ask_to_quit = true;
  // The space whose icon is being chosen.
  std::string icon_space;
  bool capture = false;
  bool downloads = false;
  FrameDownloads download_list;
  bool instant = false;
  bool extensions_open = false;
  bool panel_closed_by_window = false;
  int zoom = 0;
  int matches = 0;
  int match = 0;
  double download_progress = -1;
  double built_at = 0;
  int toast_id = 0;
  int edit_id = 0;
  void PrepareExtensions(std::string_view blocker);
  const FrameTab* Find(std::string_view id) const;
};

// When the keyboard goes to the overlay, and when back to the page under it.
// What the user opens in the overlay takes it, once, and the last of it to
// close gives it back. The find bar can stay open while the user types in
// the page, so what is opened then has to take the keyboard all the same.
class OverlayKeyboard {
 public:
  enum class Turn { kNone, kOverlay, kPage };
  // Whose turn it is as `state` is painted. `held` is whether the overlay
  // has the keyboard until then.
  Turn Next(const FrameState& state, const WindowLayout& layout, bool held);
  // The overlay is gone. Whether the page is to have the keyboard back.
  bool Reset();

 private:
  // What is in front, and the last request for the find bar while it is open.
  std::string front_;
  int find_ = 0;
  bool modal_ = false;
  // The page had the keyboard when it was covered.
  bool from_page_ = false;
};

// Keep stable keys on animated controls. Moving to a space changes the
// translate of its existing pane instead of replacing its subtree.
base::DictValue PaintWindow(Surface surface,
                            const FrameState& state,
                            const WindowLayout& layout);

}  // namespace yozora
#endif  // CHROME_BROWSER_UI_YOZORA_WINDOW_FRAME_H_
