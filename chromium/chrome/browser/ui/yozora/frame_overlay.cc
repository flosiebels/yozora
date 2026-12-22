// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/frame_controls.h"

#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/third_party/icu/icu_utf.h"

namespace yozora {
namespace {
using base::NumberToString;

std::u16string PlainText(std::string_view text) {
  return base::CollapseWhitespace(base::UTF8ToUTF16(text), false);
}

std::u16string_view Prefix(std::u16string_view text, size_t count) {
  if (CBU16_IS_LEAD(text[count - 1]))
    --count;
  return text.substr(0, count);
}

std::string ClipNotice(std::u16string_view text, size_t limit) {
  if (text.size() <= limit)
    return base::UTF16ToUTF8(text);
  return base::UTF16ToUTF8(Prefix(text, limit - 1)) + "…";
}

void CommandBar(Control& root,
                const FrameState& s,
                const WindowLayout& layout) {
  const bool split = s.command == "split";
  const bool little = s.metrics.kind == WindowKind::kLittle;
  const std::string prompt =
      split ? "Open beside this page…" : "Search or enter address…";
  auto& backdrop =
      root.Add(little ? "little-field-backdrop" : "command-bar-backdrop")
          .Key(s.command + NumberToString(s.edit_id))
          .Action("dismiss");
  if (little) {
    backdrop.Add("little-field-bar drag").Px("height", 40).Action("dismiss");
    auto& field = backdrop.Add("little-field little-field-editing no-drag")
                      .Bounds(layout.field);
    field.Span("little-field-icon").Icon("Search");
    field.Input("omnibox", prompt, s.initial_text)
        .Attr("autocapitalize", "off")
        .Attr("aria-label", "Search or enter address");
    return;
  }
  auto& bar = backdrop.Add("command-bar")
                  .Attr("role", "dialog")
                  .Attr("aria-label", split ? "Add split view"
                                      : s.command == "edit-url" ? "Edit address"
                                                                : "New tab");
  auto& field = bar.Add("command-bar-field");
  field.Icon("Search", "command-bar-field-icon");
  field.Input("omnibox", prompt, s.initial_text)
      .Attr("autocapitalize", "off")
      .Attr("aria-label", "Search or enter address")
      .Attr("aria-controls", "command-bar-results");
  if (s.suggestions.empty())
    return;
  auto& results = bar.Add("command-bar-results")
                      .Attr("id", "command-bar-results")
                      .Attr("role", "listbox");
  for (const auto& item : s.suggestions) {
    auto& row = results.Add("command-bar-row")
                    .Key(item.id)
                    .Action("accept", item.id)
                    .Attr("id", "result-" + item.id)
                    .Attr("role", "option")
                    .Attr("tabindex", "-1")
                    .Attr("data-kind", item.kind);
    auto& icon = row.Span("command-bar-row-icon");
    if (item.kind == "action")
      icon.Icon("Command");
    else if (item.kind == "search" || item.kind == "suggestion")
      icon.Icon("Search");
    else if (item.icon.empty())
      icon.Icon("Globe");
    else
      icon.Span("favicon")
          .Add({}, "img")
          .Attr("alt", "")
          .Attr("draggable", "false")
          .Attr("data-fallback", "Globe")
          .Attr("src", item.icon);
    row.Span("command-bar-row-title", item.title);
    if (!item.detail.empty()) {
      if (item.kind == "action")
        row.Add("command-bar-row-key", "kbd").Text(item.detail);
      else {
        auto& detail = row.Span("command-bar-row-detail", item.detail);
        if (item.kind == "tab")
          detail.Icon("ArrowRight");
      }
    }
    if (item.bookmarked)
      row.Span("command-bar-row-mark")
          .Attr("role", "img")
          .Attr("aria-label", "Bookmark")
          .Icon("Star", "command-bar-row-star");
  }
}
void Find(Control& stage, const FrameState& s, const gfx::Rect& rect) {
  auto& bar = stage.Add("find-bar", "search")
                  .Bounds(rect)
                  .Flag("data-nothing", !s.find_text.empty() && !s.matches);
  bar.Icon("Search", "find-bar-icon");
  bar.Input("find", "Find in page", s.find_text)
      .Key("find-" + NumberToString(s.find_focus))
      .Attr("data-replaced", NumberToString(s.find_replacement));
  if (!s.find_text.empty())
    bar.Span("find-bar-count",
             s.matches == 0
                 ? "No results"
                 : NumberToString(s.match) + " of " + NumberToString(s.matches))
        .Attr("aria-live", "polite");
  bar.Button({}, "Previous match", "previous", "ChevronUp")
      .Flag("disabled", s.matches == 0);
  bar.Button({}, "Next match", "next", "ChevronDown")
      .Flag("disabled", s.matches == 0);
  bar.Button({}, "Close find bar", "close-find", "X");
}
void Notices(Control& stage, const FrameState& s, const gfx::Rect& rect) {
  auto& notices = stage.Add("notices").Bounds(rect);
  for (const auto& item : s.notices) {
    const auto id = NumberToString(item.id);
    auto& n =
        notices.Add("notice").Key(id).Attr("role", "alert").Px("height", 64);
    n.Add({}, "p").Tooltip(item.full).Text(item.message);
    if (!item.link.empty())
      n.Button("notice-link", {}, "notice-link", {}, id).Text(item.link);
    if (!item.cancel.empty())
      n.Button({}, {}, "notice-cancel", {}, id).Text(item.cancel);
    if (!item.accept.empty())
      n.Button("notice-primary", {}, "notice-accept", {}, id).Text(item.accept);
    if (item.closeable)
      n.Button("notice-close", "Dismiss", "notice-dismiss", "X", id);
  }
}
void Quit(Control& root, const FrameState& s) {
  auto& modal = root.Add("quit-backdrop")
                    .Action("dismiss")
                    .Add("quit-dialog")
                    .Attr("role", "alertdialog")
                    .Attr("aria-modal", "true")
                    .Attr("aria-labelledby", "quit-title");
  modal.Add("quit-title", "h2")
      .Attr("id", "quit-title")
      .Text("Quit Yozora or close current tab?");
  auto& label = modal.Add("quit-ask", "label");
  label.Add({}, "input")
      .Action("ask-quit")
      .Attr("type", "checkbox")
      .Flag("checked", s.ask_to_quit);
  label.Text("Ask before quitting with ⌘Q");
  auto& buttons = modal.Add("quit-buttons");
  buttons.Button("quit-button", {}, "dismiss")
      .Text("Cancel ")
      .Add("quit-key", "kbd")
      .Text("esc");
  buttons.Button("quit-button", {}, "close-current")
      .Flag("disabled",
            s.selected.empty() || s.metrics.kind == WindowKind::kLittle)
      .Text("Close current tab");
  buttons.Button("quit-button quit-main", {}, "quit")
      .Text("Quit Yozora")
      .Span("quit-return")
      .Icon("Return");
}
void ThemeEditor(Control& root,
                 const FrameState& s,
                 const WindowLayout& layout) {
  auto& panel =
      root.Add("theme-editor-backdrop")
          .Action("dismiss")
          .Add("theme-editor")
          .Key(s.theme_space)
          .Attr("data-space-id", s.theme_space)
          .Attr("role", "dialog")
          .Attr("aria-label", "Space theme")
          .Px("left", layout.dock.IsEmpty() ? 14 : layout.dock.width() + 10);
  panel.Add("theme-pad")
      .Attr("role", "application")
      .Attr("aria-label", "Colour pad");
  auto& row = panel.Add("theme-row");
  row.Button({}, "Fewer colours", "fewer", "Minus");
  row.Button("theme-harmony", {}, "harmony", "Blend")
      .Tooltip("Change colour scheme");
  row.Button({}, "More colours", "more", "Plus");
  panel.Add("theme-presets", "fieldset").Attr("aria-label", "Presets");
  for (bool grain : {false, true}) {
    auto& label = panel.Add("theme-slider", "label");
    label.Span({}, grain ? "Grain" : "Intensity");
    label.Add({}, "input")
        .Attr("type", "range")
        .Attr("min", grain ? "0" : "0.3")
        .Attr("max", grain ? "1" : "0.8")
        .Attr("step", grain ? "0.0625" : "0.005")
        .Action(grain ? "grain" : "opacity");
  }
  auto& icons = panel.Add("theme-icons", "fieldset").Attr("aria-label", "Icon");
  for (const auto& space : s.spaces) {
    if (space.id != s.theme_space)
      continue;
    for (const std::string icon :
         {"🌙", "⭐️", "🪐", "☄️", "🌌", "🔭", "🌊", "🌿", "🔥", "🍊", "🌸", "💼",
          "🏠", "🎧", "📚", "🧪"}) {
      icons.Button({}, "Icon " + icon, "space-icon", {}, icon)
          .Flag("data-selected", icon == space.icon)
          .Text(icon);
    }
  }
}
}  // namespace

FrameNotice::FrameNotice(int id,
                         std::string_view text,
                         std::string_view accept_label,
                         std::string_view cancel_label,
                         std::string_view link_label,
                         bool closeable)
    : id(id),
      accept(ClipNotice(PlainText(accept_label), 40)),
      cancel(ClipNotice(PlainText(cancel_label), 40)),
      link(ClipNotice(PlainText(link_label), 40)),
      closeable(closeable) {
  auto plain = PlainText(text);
  if (plain.empty())
    plain = u"The browser has something to ask about this page";
  full = ClipNotice(plain, 1000);

  // The actual warning often follows an extension or page name. Preserve
  // the last 100 characters so a long name cannot push it off the card.
  if (plain.size() <= 160) {
    message = full;
    return;
  }
  std::u16string_view tail(plain);
  tail.remove_prefix(tail.size() - 100);
  if (CBU16_IS_TRAIL(tail.front()))
    tail.remove_prefix(1);
  message = base::UTF16ToUTF8(
                base::TrimWhitespace(Prefix(plain, 59), base::TRIM_TRAILING)) +
            "…" +
            base::UTF16ToUTF8(base::TrimWhitespace(tail, base::TRIM_LEADING));
}

void AddScrim(Control& root, const WindowLayout& layout) {
  if (layout.peek.IsEmpty())
    return;
  auto& controls =
      root.Add("scrim")
          .Action("peek-close")
          .Add("scrim-controls")
          .Px("left", layout.peek.right() - layout.content.x() + 12)
          .Px("top", 27);
  controls.Button({}, "Close peek", "peek-close", "X").Tooltip("Close (Esc)");
  controls.Button({}, "Open as tab", "peek-open", "Maximize2")
      .Tooltip("Open as tab (⌘O)");
  controls.Button({}, "Open in split view", "peek-split", "Columns2")
      .Tooltip("Open in split view");
}
void AddOverlay(Control& root,
                const FrameState& s,
                const WindowLayout& layout) {
  if (layout.overlay.IsEmpty())
    return;
  if (!s.command.empty())
    CommandBar(root, s, layout);
  if (!s.theme_space.empty())
    ThemeEditor(root, s, layout);
  if (s.quitting)
    Quit(root, s);
  auto& stage =
      root.Add("overlay-stage")
          .Bounds(gfx::Rect(-layout.overlay.x(), -layout.overlay.y(),
                            layout.window.width(), layout.window.height()));
  if (s.capture) {
    const auto& pane = layout.panes.empty()
                           ? layout.content
                           : (s.metrics.second_active ? layout.panes.back()
                                                      : layout.panes.front());
    auto& hint =
        stage.Add("capture-picker")
            .Bounds(pane)
            .Attr("role", "application")
            .Attr("aria-label", "Drag over the part of the page to capture")
            .Add("capture-picker-hint", "p");
    hint.Text("Drag over what you want to keep ").Add({}, "kbd").Text("↩");
    hint.Text(" the whole page ").Add({}, "kbd").Text("esc");
    hint.Text(" cancel");
  }
  const auto& f = layout.floating;
  if (!f.IsEmpty()) {
    auto& zone = stage.Add("floating-sidebar-zone").Px("width", f.right() + 14);
    auto& panel =
        zone.Add("floating-sidebar").Flag("data-instant", s.instant).Bounds(f);
    panel.Add("background");
    AddSidebar(panel, s);
    zone.Add("floating-sidebar-resizer no-drag")
        .Action("resize")
        .Attr("data-double", "reset-width")
        .Px("left", f.right() - 4)
        .Px("top", f.y())
        .Px("height", f.height());
  }
  if (!layout.find.IsEmpty())
    Find(stage, s, layout.find);
  if (!layout.notices.IsEmpty())
    Notices(stage, s, layout.notices);
  if (!layout.toasts.IsEmpty()) {
    stage.Add("toasts")
        .Attr("aria-live", "polite")
        .Bounds(layout.toasts)
        .Add("toast squircle")
        .Key(NumberToString(s.toast_id))
        .Text(s.toast);
  }
}
}  // namespace yozora
