// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/frame_controls.h"

#include <algorithm>
#include <map>
#include <utility>

#include "base/strings/string_number_conversions.h"

namespace yozora {
Control::Control(Drawing& drawing) : drawing_(drawing) {}

Control& Control::Add(std::string_view classes, Name tag) {
  auto& c = drawing_.controls_.emplace_back(drawing_);
  c.tag_ = tag.text();
  c.classes_ = drawing_.Keep(classes);
  c.previous_ = last_child_;
  (last_child_ ? last_child_->next_ : first_child_) = &c;
  last_child_ = &c;
  ++children_;
  return c;
}
Control& Control::Span(std::string_view classes, std::string_view text) {
  return Add(classes, "span").Text(text);
}
Control& Control::Icon(std::string_view glyph, std::string_view classes) {
  auto& icon = Add(classes, "svg");
  icon.glyph_ = drawing_.Keep(glyph);
  return icon;
}
Control& Control::Button(std::string_view classes,
                         std::string_view label,
                         std::string_view action,
                         std::string_view icon,
                         std::string_view target) {
  auto& button =
      Add(classes, "button").Attr("type", "button").Action(action, target);
  if (!label.empty())
    button.Attr("aria-label", label);
  if (!icon.empty())
    button.Icon(icon);
  return button;
}
Control& Control::Input(std::string_view action,
                        std::string_view placeholder,
                        std::string_view initial) {
  return Add({}, "input")
      .Action(action)
      .Attr("spellcheck", "false")
      .Attr("autocomplete", "off")
      .Attr("placeholder", placeholder)
      .Attr("aria-label", placeholder)
      .Attr("value", initial);
}
Control& Control::Text(std::string_view label) {
  if (!label.empty())
    Add({}, "text").text_ = drawing_.Keep(label);
  return *this;
}
Control& Control::Key(std::string_view key) {
  key_ = drawing_.Keep(key);
  return *this;
}
Control& Control::Attr(Name name, std::string_view value) {
  return Set(false, name, value);
}
Control& Control::Flag(Name name, bool set) {
  if (set)
    Attr(name, "true");
  return *this;
}
Control& Control::Aria(Name name, bool set) {
  return Attr(name, set ? "true" : "false");
}
Control& Control::Style(Name name, std::string_view value) {
  return Set(true, name, value);
}
Control& Control::Px(Name name, int n) {
  return Style(name, base::NumberToString(n) + "px");
}
Control& Control::Bounds(const gfx::Rect& rect) {
  return Px("left", rect.x())
      .Px("top", rect.y())
      .Px("width", rect.width())
      .Px("height", rect.height());
}
Control& Control::Action(std::string_view name, std::string_view id) {
  if (!name.empty())
    Attr("data-action", name);
  if (!id.empty())
    Attr("data-target", id);
  return *this;
}
Control& Control::Tooltip(std::string_view label) {
  return Attr("title", label);
}

Control& Control::Set(bool style, Name name, std::string_view value) {
  auto& field = drawing_.fields_.emplace_back(name.text(), drawing_.Keep(value),
                                              style);
  (last_field_ ? last_field_->next : first_field_) = &field;
  last_field_ = &field;
  return *this;
}

bool Control::SameFields(const Control& other) const {
  const Field* a = first_field_;
  const Field* b = other.first_field_;
  for (; a && b; a = a->next, b = b->next) {
    if (a->style != b->style || a->name != b->name || a->value != b->value)
      return false;
  }
  return a == b;
}

// A name can be set twice, as for an input with a label of its own. The last
// value counts.
base::DictValue Control::Fields(bool style) const {
  base::DictValue result;
  for (const Field* field = first_field_; field; field = field->next) {
    if (field->style == style)
      result.Set(field->name, field->value);
  }
  return result;
}

bool Control::Continues(const Control& before) const {
  return key_ == before.key_ && tag_ == before.tag_ &&
         classes_ == before.classes_ && glyph_ == before.glyph_;
}

base::DictValue Control::Whole() const {
  base::DictValue result;
  if (tag_ != "div")
    result.Set("tag", tag_);
  if (!classes_.empty())
    result.Set("classes", classes_);
  if (!glyph_.empty())
    result.Set("glyph", glyph_);
  if (!text_.empty())
    result.Set("text", text_);
  if (!key_.empty())
    result.Set("key", key_);
  if (auto attrs = Fields(false); !attrs.empty())
    result.Set("attrs", std::move(attrs));
  if (auto style = Fields(true); !style.empty())
    result.Set("style", std::move(style));
  if (children_) {
    base::ListValue children;
    children.reserve(children_);
    for (const Control* c = first_child_; c; c = c->next_)
      children.Append(c->Whole());
    result.Set("children", std::move(children));
  }
  return result;
}

std::optional<base::DictValue> Control::Since(const Control& before) const {
  base::DictValue result;
  if (text_ != before.text_)
    result.Set("text", text_);
  if (!SameFields(before)) {
    result.Set("attrs", Fields(false));
    result.Set("style", Fields(true));
  }
  if (auto children = ChildrenSince(before))
    result.Set("children", *std::move(children));
  if (result.empty())
    return std::nullopt;
  return result;
}

std::optional<base::ListValue> Control::ChildrenSince(
    const Control& before) const {
  base::ListValue result;
  int first = 0;
  int count = 0;
  auto refer = [&] {
    if (count)
      result.Append(base::ListValue().Append(first).Append(count));
    count = 0;
  };
  auto keep = [&](int index, const Control& was, const Control& now) {
    if (auto changes = now.Since(was)) {
      refer();
      result.Append(
          base::ListValue().Append(index).Append(*std::move(changes)));
      return;
    }
    if (first + count != index)
      refer();
    if (!count)
      first = index;
    ++count;
  };

  // A list mostly stays as it is, or gains or loses something in one place.
  const Control* was = before.first_child_;
  const Control* now = first_child_;
  int index = 0;
  for (; was && now && now->Continues(*was); was = was->next_, now = now->next_)
    keep(index++, *was, *now);
  const Control* was_end = nullptr;
  const Control* now_end = nullptr;
  int end = before.children_;
  if (was && now) {
    const Control* a = before.last_child_;
    const Control* b = last_child_;
    for (; a != was->previous_ && b != now->previous_ && b->Continues(*a);
         a = a->previous_, b = b->previous_) {
      was_end = a;
      now_end = b;
      --end;
    }
  }
  // What moved in between is known by its key.
  std::map<std::string_view, std::pair<int, const Control*>> moved;
  if (now != now_end) {
    for (; was != was_end; was = was->next_, ++index) {
      if (!was->key_.empty())
        moved.try_emplace(was->key_, index, was);
    }
  }
  for (; now != now_end; now = now->next_) {
    const auto found = moved.find(now->key_);
    if (found != moved.end() && now->Continues(*found->second.second)) {
      keep(found->second.first, *found->second.second, *now);
    } else {
      refer();
      result.Append(now->Whole());
    }
  }
  for (; now_end; now_end = now_end->next_, was_end = was_end->next_)
    keep(end++, *was_end, *now_end);

  if (result.empty() && first == 0 && count == before.children_)
    return std::nullopt;
  refer();
  return result;
}

Drawing::Drawing() = default;
Drawing::~Drawing() = default;

std::optional<base::ListValue> Drawing::Since(const Drawing* before) const {
  if (before)
    return root_.ChildrenSince(before->root_);
  base::ListValue result;
  for (const Control* c = root_.first_child_; c; c = c->next_)
    result.Append(c->Whole());
  return result;
}

// Appending within the reserved capacity leaves earlier text where it is.
std::string_view Drawing::Keep(std::string_view text) {
  constexpr size_t kBlock = 32 * 1024;
  if (text.empty())
    return {};
  if (text_.empty() ||
      text_.back().capacity() - text_.back().size() < text.size())
    text_.emplace_back().reserve(std::max(kBlock, text.size()));
  auto& block = text_.back();
  const size_t start = block.size();
  block.append(text);
  return std::string_view(block).substr(start);
}
}  // namespace yozora
