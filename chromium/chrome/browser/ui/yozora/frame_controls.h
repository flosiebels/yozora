// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_FRAME_CONTROLS_H_
#define CHROME_BROWSER_UI_YOZORA_FRAME_CONTROLS_H_

#include <deque>
#include <optional>
#include <string>
#include <string_view>

#include "base/memory/raw_ptr_exclusion.h"
#include "base/values.h"
#include "chrome/browser/ui/yozora/window_frame.h"

namespace yozora {

class Drawing;

// The name of an attribute or a style. Only a literal turns into one, so that
// a drawing can hold on to it without a copy.
class Name {
 public:
  template <size_t N>
  consteval Name(const char (&text)[N]) : text_(text, N - 1) {}
  std::string_view text() const { return text_; }

 private:
  std::string_view text_;
};

// Native controls are data, never HTML. The surface only reconciles keyed
// elements and forwards gestures. In particular a tab title is always text.
class Control {
 public:
  explicit Control(Drawing& drawing);
  Control(const Control&) = delete;
  Control& operator=(const Control&) = delete;
  Control& Add(std::string_view classes, Name tag = "div");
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
  Control& Attr(Name name, std::string_view value);
  Control& Flag(Name name, bool set);
  Control& Aria(Name name, bool set);
  Control& Style(Name name, std::string_view value);
  Control& Px(Name name, int n);
  Control& Bounds(const gfx::Rect& rect);
  Control& Action(std::string_view name, std::string_view id = {});
  Control& Tooltip(std::string_view title);

 private:
  friend class Drawing;

  struct Field {
    std::string_view name;
    std::string_view value;
    bool style = false;
    RAW_PTR_EXCLUSION Field* next = nullptr;
  };

  Control& Set(bool style, Name name, std::string_view value);
  bool SameFields(const Control& other) const;
  base::DictValue Fields(bool style) const;
  // Whether this can take over what `before` stood for.
  bool Continues(const Control& before) const;
  base::DictValue Whole() const;
  std::optional<base::DictValue> Since(const Control& before) const;
  std::optional<base::ListValue> ChildrenSince(const Control& before) const;

  // All of these point into the drawing, which is thrown away as a whole.
  RAW_PTR_EXCLUSION Drawing& drawing_;
  std::string_view tag_;
  std::string_view classes_;
  std::string_view glyph_;
  std::string_view text_;
  std::string_view key_;
  RAW_PTR_EXCLUSION Field* first_field_ = nullptr;
  RAW_PTR_EXCLUSION Field* last_field_ = nullptr;
  RAW_PTR_EXCLUSION Control* first_child_ = nullptr;
  RAW_PTR_EXCLUSION Control* last_child_ = nullptr;
  RAW_PTR_EXCLUSION Control* previous_ = nullptr;
  RAW_PTR_EXCLUSION Control* next_ = nullptr;
  int children_ = 0;
};

// All controls of one surface at one moment. A window draws them again for
// every change, so they share a few large allocations.
class Drawing {
 public:
  Drawing();
  ~Drawing();
  Drawing(const Drawing&) = delete;
  Drawing& operator=(const Drawing&) = delete;

  Control& root() { return root_; }

  // The top controls as paint.js takes them. A list refers to controls that
  // `before` already had in the same place of the tree: [first, count] for
  // unchanged ones and [index, changes] for one that changed. Empty if this
  // shows the same. Without `before`, everything is new.
  std::optional<base::ListValue> Since(const Drawing* before) const;

 private:
  friend class Control;

  std::string_view Keep(std::string_view text);

  std::deque<Control> controls_;
  std::deque<Control::Field> fields_;
  std::deque<std::string> text_;
  Control root_{*this};
};

void AddFavicon(Control& parent, const FrameTab& tab);
void AddDownloads(Control& parent, const FrameState& state);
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
