// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_FRAME_CONTROLS_H_
#define CHROME_BROWSER_UI_YOZORA_FRAME_CONTROLS_H_

#include <memory>
#include <string>
#include <string_view>
#include <vector>

#include "chrome/browser/ui/yozora/window_frame.h"

namespace yozora {

// Native controls are data, never HTML. The surface only reconciles keyed
// elements and forwards gestures. In particular a tab title is always text.
class Control {
 public:
  Control();
  ~Control();
  Control(const Control&) = delete;
  Control& operator=(const Control&) = delete;
  Control& Add(std::string_view classes, std::string_view tag = "div");
  Control& Span(std::string_view classes, std::string_view text = {});
  Control& Icon(std::string_view glyph, std::string_view classes = {});
  Control& Button(std::string_view classes,
                  std::string_view label,
                  std::string_view action,
                  std::string_view icon = {},
                  std::string_view target = {});
  Control& Input(std::string_view action,
                 std::string_view placeholder,
                 std::string_view initial);
  Control& Text(std::string_view label);
  Control& Key(std::string_view key);
  Control& Attr(std::string_view key, std::string_view value);
  Control& Flag(std::string_view key, bool set);
  Control& Aria(std::string_view key, bool set);
  Control& Style(std::string_view key, std::string_view value);
  Control& Px(std::string_view key, int n);
  Control& Bounds(const gfx::Rect& rect);
  Control& Action(std::string_view name, std::string_view id = {});
  Control& Tooltip(std::string_view title);
  base::ListValue TakeChildren();

 private:
  base::DictValue properties_;
  std::vector<std::unique_ptr<Control>> children_;
};

// The sidebar and the horizontal tab layouts share the following controls.
//
// Back, Forward and Reload.
void AddNavigation(Control& parent, const FrameState& state);
// The address field, followed by the pinned extensions.
void AddAddress(Control& parent, const FrameState& state);
// All extensions, each with a button to pin it.
void AddExtensionTiles(Control& grid, const FrameState& state);
Control& AddTab(Control& parent,
                std::string_view classes,
                const FrameState& state,
                const FrameTab& tab,
                bool segment = false);
// A label that can be renamed in place.
void AddLabel(Control& parent,
              const FrameState& state,
              std::string_view classes,
              const std::string& id,
              const std::string& title,
              const std::string& label);
void AddPins(Control& parent,
             const FrameState& state,
             const std::vector<Shortcut>& pinned,
             int depth = 0,
             bool collapsed = false);
// The controls for media playing in another tab.
void AddPlayer(Control& parent, const FrameState& state);
// The update card or, if there is no update, the age of an outdated build.
void AddUpdate(Control& parent, const FrameState& state);

void AddFavicon(Control& parent, const FrameTab& tab);
// The downloads button of private windows, which have no Library.
void AddDownloads(Control& parent, const FrameState& state);
void AddLibrary(Control& parent, const FrameState& state);
// The notice for new Library items: above the Library button if `docked`, and
// otherwise floating over the page.
void AddLibraryNews(Control& parent, const FrameState& state, bool docked);
// A tab in a horizontal row.
void AddStripTab(Control& parent,
                 const FrameState& state,
                 const FrameTab& tab,
                 bool pinned = false);
// All open tabs of a space in a horizontal row. Returns false if it has none.
bool AddStripTabs(Control& strip,
                  const FrameState& state,
                  const FrameSpace& space);
void AddSidebar(Control& root, const FrameState& state);
// The rows above the page in a horizontal tab layout.
void AddBars(Control& shell,
             const FrameState& state,
             const WindowLayout& layout);
// The x position of the space button, provided that the window is wide enough
// for the controls before it.
int SpaceButtonX(const FrameState& state);
// The y position of panels below the first row.
inline constexpr int kBarPanelTop = 38;
// The open panel below a button in these rows: the list of spaces, a folder or
// the grid of all extensions.
void AddBarPanel(Control& root,
                 const FrameState& state,
                 const WindowLayout& layout);
void AddOverlay(Control& root,
                const FrameState& state,
                const WindowLayout& layout);
void AddScrim(Control& root, const WindowLayout& layout);

}  // namespace yozora
#endif  // CHROME_BROWSER_UI_YOZORA_FRAME_CONTROLS_H_
