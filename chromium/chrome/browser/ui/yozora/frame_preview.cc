// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Standalone visual test fixture. It links the production view code without
// a browser process, WebContents, network access or a user profile.
#include <iostream>
#include <string>
#include <string_view>
#include <utility>

#include "base/json/json_writer.h"
#include "base/strings/string_number_conversions.h"
#include "chrome/browser/ui/yozora/window_frame.h"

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
    if (scene == "split") {
      a.split = b.split = "pair";
      m.split = 0.5;
    }
  }
  base::ListValue colors;
  if (scene == "theme") {
    colors.Append("#7c5cff");
    colors.Append("#f472b6");
    colors.Append("#2563eb");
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
  if (scene == "private")
    m.kind = WindowKind::kPrivate;
  if (scene == "little")
    m.kind = WindowKind::kLittle;
  if (scene == "peek")
    m.peek = true;
  if (scene == "fullscreen")
    m.page_fullscreen = true;
  if (scene == "newtab") {
    m.modal = true;
    state.command = "new-tab";
  }
  if (scene == "find") {
    m.find = true;
    state.find_text = "design";
    state.match = 1;
    state.matches = 5;
  }
  if (scene == "quit") {
    m.modal = true;
    state.quitting = true;
  }
  if (scene == "toast") {
    m.toast = true;
    state.toast = "Copied URL";
  }
  if (scene == "editor") {
    m.modal = true;
    state.editing_theme = true;
  }
  if (scene == "extensions" || scene == "installed") {
    state.extensions.push_back({"a", "Ad blocker", "", true, false, true});
    state.extensions.push_back({"b", "Notes", "", true, false, false});
    state.extensions_open = scene == "extensions";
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
  if (scene == "hovered")
    state.hovered = "example.com/news";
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
  if (scene == "notice") {
    state.notices.push_back(
        {1, "Permission required", "Allow", "Cancel", "Learn more", true});
    m.notices = 1;
  }
  return state;
}
}  // namespace
}  // namespace yozora

int main(int argc, char** argv) {
  int width = 1200, height = 800;
  if (argc != 1 && (argc != 3 || !base::StringToInt(argv[1], &width) ||
                    !base::StringToInt(argv[2], &height) || width < 320 ||
                    width > 16384 || height < 240 || height > 16384))
    return 1;
  base::DictValue output;
  for (std::string_view name :
       {"default",      "tabs",     "theme",      "compact",    "private",
        "little",       "split",    "loading",    "fullscreen", "work",
        "floating",     "peek",     "newtab",     "quit",       "find",
        "toast",        "editor",   "extensions", "installed",  "notice",
        "folder",       "closed",   "edit",       "busy",       "capture",
        "splitcommand", "detached", "hovered"}) {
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
