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

void AddFavicon(Control& parent, const FrameTab& tab);
// The downloads button of private windows, which have no Library.
void AddDownloads(Control& parent, const FrameState& state);
void AddLibrary(Control& parent, const FrameState& state);
// The notice for new Library items: above the Library button if `docked`, and
// otherwise floating over the page.
void AddLibraryNews(Control& parent, const FrameState& state, bool docked);
void AddTabRow(Control& parent,
               const FrameState& state,
               const FrameTab& tab,
               bool horizontal = false);
void AddSidebar(Control& root, const FrameState& state);
void AddOverlay(Control& root,
                const FrameState& state,
                const WindowLayout& layout);
void AddScrim(Control& root, const WindowLayout& layout);

}  // namespace yozora
#endif  // CHROME_BROWSER_UI_YOZORA_FRAME_CONTROLS_H_
