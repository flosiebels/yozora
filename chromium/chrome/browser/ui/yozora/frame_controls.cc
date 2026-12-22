// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/frame_controls.h"

#include <utility>
#include "base/strings/string_number_conversions.h"

namespace yozora {
Control::Control() = default;
Control::~Control() = default;

Control& Control::Add(std::string_view classes, std::string_view tag) {
  auto& c = *children_.emplace_back(std::make_unique<Control>());
  if (tag != "div")
    c.properties_.Set("tag", tag);
  if (!classes.empty())
    c.properties_.Set("classes", classes);
  return c;
}
Control& Control::Span(std::string_view classes, std::string_view text) {
  return Add(classes, "span").Text(text);
}
Control& Control::Icon(std::string_view glyph, std::string_view classes) {
  auto& icon = Add(classes, "svg");
  icon.properties_.Set("glyph", glyph);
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
    Add({}, "text").properties_.Set("text", label);
  return *this;
}
Control& Control::Key(std::string_view key) {
  properties_.Set("key", key);
  return *this;
}
Control& Control::Attr(std::string_view key, std::string_view value) {
  properties_.EnsureDict("attrs")->Set(key, value);
  return *this;
}
Control& Control::Flag(std::string_view key, bool set) {
  if (set)
    Attr(key, "true");
  return *this;
}
Control& Control::Aria(std::string_view key, bool set) {
  return Attr(key, set ? "true" : "false");
}
Control& Control::Style(std::string_view key, std::string_view value) {
  properties_.EnsureDict("style")->Set(key, value);
  return *this;
}
Control& Control::Px(std::string_view key, int n) {
  return Style(key, base::NumberToString(n) + "px");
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
base::ListValue Control::TakeChildren() {
  base::ListValue result;
  result.reserve(children_.size());
  for (auto& c : children_) {
    if (!c->children_.empty())
      c->properties_.Set("children", c->TakeChildren());
    result.Append(std::move(c->properties_));
  }
  children_.clear();
  return result;
}
}  // namespace yozora
