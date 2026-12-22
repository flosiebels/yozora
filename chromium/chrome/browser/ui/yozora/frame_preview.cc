// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Standalone visual test fixture. It links the production view code without
// a browser process, WebContents, network access or a user profile.
#include <iostream>
#include <map>
#include <string>
#include <string_view>
#include <utility>

#include "base/json/json_writer.h"
#include "base/strings/string_number_conversions.h"
#include "base/time/time.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/window_frame.h"
#include "chrome/browser/ui/yozora/workspace_state.h"

namespace yozora {
namespace {

FrameState Scene(std::string_view scene, int width, int height) {
  FrameState state;
  auto& m = state.metrics;
  m.width = width;
  m.height = height;
  state.current = "s_a";
  state.selected = "t_a";
  state.back = true;
  state.spaces.push_back({"s_a", "Personal", "🌙", {}, {"t_a"}});
  auto& a = state.tabs["t_a"];
  a.id = "t_a";
  a.title = "Example Domain";
  a.host = "example.com";
  a.url = "https://example.com/";
  if (scene != "default") {
    state.spaces.push_back({"s_b", "Work", "💼", {}, {}});
    for (int i = 0; i < 5; ++i) {
      auto id = "t_f" + base::NumberToString(i);
      auto& tile = state.tabs[id];
      tile.id = id;
      tile.title = "Favorite " + base::NumberToString(i);
      tile.awake = false;
      state.favorites.push_back({id, tile.title, GURL(), {}});
    }
    auto& pin = state.tabs["t_p"];
    pin.id = "t_p";
    pin.title = "Design notes";
    pin.awake = false;
    state.spaces.front().pinned.push_back({"t_p", pin.title, GURL(), {}});
    auto& b = state.tabs["t_b"];
    b.id = "t_b";
    b.title = "A long title that should fade instead of truncating at the edge";
    b.audible = true;
    b.loading = scene == "loading";
    state.spaces.front().tabs.push_back(b.id);
    if (scene == "split" || scene == "edge" || scene == "second" ||
        scene == "privatesplit") {
      a.split = b.split = "pair";
      m.split = scene == "edge" ? 0.12 : scene == "second" ? 0.61 : 0.5;
      if (scene == "second") {
        state.selected = b.id;
        b.host = "example.com";
        b.url = a.url;
        state.back = false;
        m.second_active = true;
      }
    }
    if (scene == "media" || scene == "paused") {
      state.media = b.id;
      b.playing = b.audible = scene == "media";
    }
  }
  base::ListValue colors;
  if (scene == "theme") {
    colors.Append("#7c5cff");
    colors.Append("#f472b6");
    colors.Append("#2563eb");
  }
  if (scene == "littleorigin") {
    colors.Append("#2563eb");
    colors.Append("#2dd4bf");
    state.little_destination = "💼 Work";
    a.url = "http://example.com:8080/the%20sky/tonight";
  }
  if (scene == "littleempty") {
    m.page_visible = false;
    m.modal = true;
    state.selected.clear();
    state.back = false;
    state.command = "new-tab";
  }
  if (scene == "work") {
    colors.Append("#2563eb");
    colors.Append("#2dd4bf");
    m.page_visible = false;
    state.current = "s_b";
    state.selected.clear();
    state.back = false;
  }
  state.theme.Set("colors", std::move(colors));
  state.theme.Set("opacity", 0.5);
  state.theme.Set("grain", scene == "theme" ? 0.3 : 0);
  if (scene == "compact" || scene == "floating") {
    m.compact = true;
    m.floating = scene == "floating";
  }
  if (scene == "emptycompact") {
    m.compact = true;
    m.page_visible = false;
    state.selected.clear();
    state.back = false;
  }
  if (scene == "narrow" || scene == "wide")
    m.sidebar = scene == "narrow" ? 169 : 500;
  if (scene == "privateempty") {
    state.spaces.front().tabs.clear();
    state.selected.clear();
    m.page_visible = false;
  }
  if (scene == "privateopening") {
    state.command = "new-tab";
    m.modal = true;
  }
  if (scene == "privatepath")
    a.url = "https://www.example.com/trip/ideas?q=ma%C3%B1ana";
  if (scene.starts_with("private")) {
    m.kind = WindowKind::kPrivate;
    const WorkspaceState incognito("private");
    state.spaces.front().name = incognito.First().name;
    state.spaces.front().icon = incognito.First().icon;
    state.theme = incognito.Theme(incognito.First().id);
  }
  if (scene.starts_with("little"))
    m.kind = WindowKind::kLittle;
  if (scene == "peek")
    m.peek = true;
  if (scene == "fullscreen")
    m.page_fullscreen = true;
  if (scene == "privatefield" || scene == "littlefield" || scene == "address") {
    m.modal = true;
    state.command = "edit-url";
    state.initial_text = "example.com";
  }
  if (scene == "results") {
    m.modal = true;
    state.command = "new-tab";
    state.query = "exa";
    state.completion = "example.com";
    state.suggestions = {
        {"site", "history", "Example", "example.com", {}},
        {"typed", "search", "exa", "Search with DuckDuckGo", {}},
        {"action", "action", "Export", "⇧⌘E", {}},
        {"switch", "tab", "Example Domain", "Switch to Tab", {}},
        {"saved", "bookmark", "Example notes", "example.com/notes", {}, true}};
  }
  if (scene == "newtab") {
    m.modal = true;
    state.command = "new-tab";
  }
  if (scene == "find" || scene == "combined") {
    m.find = true;
    state.find_text = "design";
    state.match = 1;
    state.matches = 5;
  }
  if (scene == "quit") {
    m.modal = true;
    state.quitting = true;
  }
  if (scene == "toast" || scene == "combined") {
    m.toast = true;
    state.toast = "Copied URL";
  }
  if (scene == "editor" || scene == "othereditor") {
    m.modal = true;
    state.theme_space = state.current;
    if (scene == "othereditor") {
      state.theme_space = "s_b";
      base::ListValue work;
      work.Append("#2563eb");
      work.Append("#2dd4bf");
      state.editor_theme = state.theme.Clone();
      state.editor_theme.Set("colors", std::move(work));
    }
  }
  if (scene == "extensions" || scene == "installed") {
    state.extensions.push_back({"a", "Ad blocker", "", true, false, true});
    state.extensions.push_back({"b", "Notes", "", true, false, false});
    state.extensions_open = scene == "extensions";
  }
  if (scene == "extensions" || scene == "installed" ||
      scene == "privatedownload") {
    state.downloads = true;
    state.download_progress = 0.5;
  }
  if (scene == "folder" || scene == "closed") {
    auto& pins = state.spaces.front().pinned;
    Shortcut folder{"f_test",        "Design", GURL(),
                    std::move(pins), true,     scene == "closed"};
    pins = {std::move(folder)};
  }
  if (scene == "edit")
    state.editing = "t_a";
  if (scene == "update" || scene == "downloading" || scene == "unpacking" ||
      scene == "preparing" || scene == "ready" || scene == "installing" ||
      scene == "checking" || scene == "current" || scene == "failed" ||
      scene == "uncheckable" || scene == "floatingupdate") {
    using Stage = BrowserUpdate::Stage;
    state.update.version = "0.2.2";
    if (scene == "downloading") {
      state.update.stage = Stage::kDownloading;
      state.update.download_size = "184 MB";
    } else if (scene == "unpacking") {
      state.update.stage = Stage::kUnpacking;
    } else if (scene == "preparing") {
      state.update.stage = Stage::kPreparing;
    } else if (scene == "installing") {
      state.update.stage = Stage::kInstalling;
    } else if (scene == "checking") {
      state.update = {.stage = Stage::kChecking};
    } else if (scene == "current") {
      state.update.stage = Stage::kCurrent;
    } else if (scene == "failed" || scene == "uncheckable") {
      state.update.stage = Stage::kFailed;
      state.update.problem = "The network connection was lost.";
      state.update.can_act = true;
      if (scene == "uncheckable")
        state.update.version.clear();
    } else {
      state.update.can_act = true;
      state.update.stage = scene == "ready" ? Stage::kReady : Stage::kAvailable;
    }
    if (scene == "floatingupdate") {
      m.compact = m.floating = true;
      m.sidebar = WindowLayout::kMinSidebar;
      state.media = "t_b";
      state.hovered = "example.com";
    }
  }
  if (scene == "hovered" || scene == "fresh" || scene == "aging" ||
      scene == "stale") {
    state.hovered = EditUrl(GURL("https://example.com/today%27s%20news"));
    if (scene != "hovered") {
      const int days = scene == "fresh" ? 1 : scene == "aging" ? 35 : 100;
      state.built_at = (base::Time::Now() - base::Days(days) - base::Hours(1))
                           .InMillisecondsFSinceUnixEpoch();
    }
  }
  if (scene == "icons") {
    // One opaque blue pixel for both the icon and the tile background.
    constexpr char kPixel[] =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAf"
        "FcSJAAAADUlEQVR4nGPQCXvxHwAEhgJqxWnx4QAAAABJRU5ErkJggg==";
    a.icon = kPixel;
    state.tabs["t_f0"].icon = kPixel;
    state.tabs["t_f0"].muted = true;
    state.tabs["t_f3"].icon = kPixel;
    state.tabs["t_p"].icon = kPixel;
  }
  if (scene == "busy") {
    state.camera = state.microphone = true;
    state.readable = state.popups = true;
    state.bookmarked = true;
    state.zoom = 125;
  }
  if (scene == "capture")
    state.capture = m.modal = true;
  if (scene == "splitcommand") {
    state.command = "split";
    m.modal = true;
  }
  if (scene == "detached")
    state.focused = false;
  if (scene == "notice" || scene == "combined") {
    state.notices.push_back(
        {1, "Permission required", "Allow", "Cancel", "Learn more", true});
    m.notices = 1;
  }
  return state;
}
}  // namespace
}  // namespace yozora

// Prints every scene as it is drawn by itself. With names of scenes after the
// size, prints what a window that is shown those in turn is sent instead: all
// of the first, and then what each changes.
int main(int argc, char** argv) {
  int width = 1200, height = 800;
  if (argc != 1 && (argc < 3 || !base::StringToInt(argv[1], &width) ||
                    !base::StringToInt(argv[2], &height) || width < 320 ||
                    width > 16384 || height < 240 || height > 16384))
    return 1;
  if (argc > 3) {
    std::map<std::string, yozora::SurfacePainter> painters;
    painters.try_emplace("frame", yozora::Surface::kFrame);
    painters.try_emplace("overlay", yozora::Surface::kOverlay);
    painters.try_emplace("scrim", yozora::Surface::kScrim);
    base::ListValue steps;
    for (int i = 3; i < argc; ++i) {
      auto state = yozora::Scene(argv[i], width, height);
      const yozora::WindowLayout layout(state.metrics);
      base::DictValue step;
      for (auto& [name, painter] : painters) {
        if (auto changes = painter.Paint(state, layout))
          step.Set(name, std::move(*changes));
      }
      steps.Append(std::move(step));
    }
    auto json = base::WriteJson(steps);
    if (!json)
      return 1;
    std::cout << *json << std::endl;
    return 0;
  }
  base::DictValue output;
  for (std::string_view name : {"default",        "tabs",
                                "theme",          "compact",
                                "private",        "little",
                                "split",          "loading",
                                "fullscreen",     "work",
                                "floating",       "peek",
                                "newtab",         "quit",
                                "find",           "toast",
                                "editor",         "extensions",
                                "installed",      "notice",
                                "folder",         "closed",
                                "edit",           "busy",
                                "capture",        "splitcommand",
                                "detached",       "hovered",
                                "privatefield",   "littlefield",
                                "address",        "results",
                                "media",          "paused",
                                "combined",       "edge",
                                "emptycompact",   "narrow",
                                "wide",           "second",
                                "icons",          "fresh",
                                "aging",          "stale",
                                "update",         "downloading",
                                "unpacking",      "preparing",
                                "ready",          "floatingupdate",
                                "littleorigin",   "littleempty",
                                "privatepath",    "privateempty",
                                "privateopening", "privatedownload",
                                "privatesplit",   "othereditor",
                                "installing",     "checking",
                                "current",        "failed",
                                "uncheckable"}) {
    auto state = yozora::Scene(name, width, height);
    const yozora::WindowLayout layout(state.metrics);
    auto* entry = output.EnsureDict(name);
    entry->Set("frame",
               yozora::PaintWindow(yozora::Surface::kFrame, state, layout));
    entry->Set("overlay",
               yozora::PaintWindow(yozora::Surface::kOverlay, state, layout));
    entry->Set("scrim",
               yozora::PaintWindow(yozora::Surface::kScrim, state, layout));
  }
  auto json = base::WriteJson(output);
  if (!json)
    return 1;
  std::cout << *json << std::endl;
  return 0;
}
