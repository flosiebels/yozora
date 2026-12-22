// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/window_frame.h"

#include <algorithm>
#include <utility>

#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/third_party/icu/icu_utf.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/frame_controls.h"

namespace yozora {

bool FindSession::Request(std::string_view shared, bool focus) {
  const bool fresh = !open_;
  open_ = true;
  if (fresh || focus)
    ++focus_request_;
  if (!shared.empty() && shared.size() <= 512 && shared != last_shared_) {
    last_shared_ = shared;
    if (text_ != shared) {
      text_ = shared;
      ++replacement_;
      return true;
    }
  }
  return fresh || !focus;
}

bool FindSession::Type(std::string_view text, bool share) {
  if (!open_)
    return false;
  std::string query;
  base::TruncateUTF8ToByteSize(text, 512, &query);
  if (query == text_)
    return false;
  text_.swap(query);
  // Private searches and clearing the bar leave macOS's Find pasteboard
  // unchanged. Its old value must not replace the local query on Next.
  if (share && !text_.empty())
    last_shared_ = text_;
  return true;
}

namespace {

void LittleBar(Control& root,
               const FrameState& state,
               const WindowLayout& layout) {
  const bool priv = state.metrics.kind == WindowKind::kPrivate;
  std::string_view badge;
  auto& bar =
      root.Add("little-bar drag", "header").Px("height", layout.top_bar);
  if (priv) {
    auto& strip = bar.Add("tab-strip")
                      .Px("left", state.metrics.fullscreen ? 8 : 84)
                      .Px("right", 8)
                      .Px("height", 34);
    auto& tabs = strip.Add("tab-strip-tabs")
                     .Attr("role", "tablist")
                     .Attr("aria-orientation", "horizontal")
                     .Attr("data-drop-list", "tabs")
                     .Attr("data-drop-axis", "x")
                     .Attr("data-space-id", state.current);
    bool empty = true;
    for (const auto& space : state.spaces) {
      if (space.id != state.current)
        continue;
      badge = space.icon;
      for (size_t i = 0; i < space.tabs.size();) {
        const auto* tab = state.Find(space.tabs[i++]);
        if (!tab)
          continue;
        empty = false;
        if (tab->split.empty()) {
          AddTabRow(tabs, state, *tab, true);
          continue;
        }
        auto& group = tabs.Add("tab-strip-split").Key(tab->split);
        const size_t start = i - 1;
        bool selected = false;
        for (;;) {
          selected |= tab->id == state.selected;
          AddTabRow(group, state, *tab, true);
          const auto* next =
              i < space.tabs.size() ? state.Find(space.tabs[i]) : nullptr;
          if (!next || next->split != tab->split)
            break;
          tab = next;
          ++i;
        }
        group.Flag("data-selected", selected)
            .Style("--tab-strip-parts", base::NumberToString(i - start));
      }
    }
    if (empty) {
      auto& tab = tabs.Add("tab-strip-tab no-drag")
                      .Attr("role", "tab")
                      .Attr("tabindex", "0")
                      .Aria("aria-selected", true)
                      .Flag("data-selected", true)
                      .Action("new-tab");
      tab.Span("favicon").Icon("Moon", "favicon-fallback");
      tab.Span("tab-strip-title", "New Tab");
      tab.Button("tab-strip-button tab-strip-close", "Close window",
                 "close-empty-window", "X");
    }
    strip.Button("tab-strip-new no-drag", "New Tab", "new-tab", "Plus")
        .Tooltip("New Tab (⌘T)")
        .Flag("data-open", !empty && state.command == "new-tab");
    strip.Add("tab-strip-room").Attr("data-double", "new-tab");
    AddDownloads(strip, state);
  }
  const auto* active = state.Find(state.selected);
  auto& field = bar.Button("little-field little-bar-field no-drag",
                           "Search or enter address", "edit-url")
                    .Bounds(layout.field);
  if (active) {
    field.Tooltip(active->url);
    AddFavicon(field.Span("little-field-icon"), *active);
    field.Span("little-bar-title", active->title);
    field.Span("little-bar-host", EditUrl(GURL(active->url)));
  } else {
    field.Span("little-field-icon").Icon("Search");
    field.Span("little-bar-placeholder", "Search or enter address…");
  }
  if (priv) {
    auto& side = bar.Add("little-bar-side little-bar-private")
                     .Px("top", 54)
                     .Px("right", 8)
                     .Px("max-width", 92);
    side.Span({}, badge).Attr("aria-hidden", "true");
    side.Span({}, "Private");
  } else if (active) {
    bar.Button("little-bar-side little-bar-keep no-drag", {}, "keep",
               "CornerDownLeft")
        .Tooltip("Keep this page as a tab (⌘O)")
        .Px("right", 8)
        .Px("max-width", 200)
        .Span({}, state.little_destination.empty()
                      ? "Open in a Space"
                      : "Open in " + state.little_destination);
  }
}

void Content(Control& root,
             const FrameState& state,
             const WindowLayout& layout) {
  const auto& m = state.metrics;
  if (layout.panes.empty()) {
    auto& message =
        root.Add("content-empty drag").Bounds(layout.content).Add({}, "p");
    message.Text("Press ").Add({}, "kbd").Text("⌘");
    message.Add({}, "kbd").Text("T");
    message.Text(" to open a new tab");
    return;
  }
  const bool split = layout.panes.size() > 1;
  for (size_t i = 0; i < layout.panes.size(); ++i) {
    root.Add("content-card")
        .Bounds(layout.panes[i])
        .Px("border-radius", layout.radius)
        .Flag("data-active", split && (i == 1) == m.second_active);
  }
  if (m.kind == WindowKind::kNormal && !m.fullscreen && !m.page_fullscreen &&
      !m.peek) {
    for (auto pane : layout.panes) {
      pane.set_height(std::min(pane.height(), WindowLayout::kTopBand));
      root.Add("content-drag drag").Bounds(pane);
    }
  }
  if (split) {
    const auto& pane = layout.panes.front();
    root.Add("split-divider no-drag")
        .Bounds(gfx::Rect(pane.right(), pane.y(), WindowLayout::kGap,
                          pane.height()))
        .Action("resize-split")
        .Attr("data-double", "balance");
  }
}

void Frame(Control& root, const FrameState& state, const WindowLayout& layout) {
  auto& shell = root.Add("shell").Aria("data-focused", state.focused);
  shell.Add("background");
  if (!layout.dock.IsEmpty()) {
    AddSidebar(
        shell.Add("shell-sidebar", "aside").Px("width", layout.dock.width()),
        state);
  }
  if (layout.top_bar)
    LittleBar(shell, state, layout);
  Content(shell, state, layout);
  if (!layout.dock.IsEmpty()) {
    shell.Add("sidebar-resizer no-drag")
        .Px("left", layout.dock.width() - 6)
        .Action("resize")
        .Attr("data-double", "reset-width");
  }
  if (state.metrics.compact && state.metrics.kind == WindowKind::kNormal &&
      !state.metrics.page_fullscreen)
    shell.Add("shell-edge");
  if (!layout.overlay.IsEmpty())
    shell.Add("shell-covered no-drag").Bounds(layout.overlay);
}
}  // namespace

void FrameState::PrepareExtensions(std::string_view blocker) {
  // Put the built-in blocker first in both the menu and the pinned row.
  // Keep Chromium's order for all other actions, including toolbar pins.
  auto own = std::ranges::find(extensions, blocker, &Extension::id);
  if (own != extensions.end() && own != extensions.begin())
    std::rotate(extensions.begin(), own, own + 1);
  if (extensions.size() > 40)
    extensions.resize(40);
  for (auto& action : extensions) {
    auto title =
        base::CollapseWhitespace(base::UTF8ToUTF16(action.title), false);
    if (title.size() > 200) {
      title.resize(199);
      if (CBU16_IS_LEAD(title.back()))
        title.pop_back();
      title += u"…";
    }
    action.title = base::UTF16ToUTF8(title);
  }
}

const FrameTab* FrameState::Find(std::string_view id) const {
  const auto found = tabs.find(id);
  return found == tabs.end() ? nullptr : &found->second;
}

SurfacePainter::SurfacePainter(Surface surface) : surface_(surface) {}
SurfacePainter::~SurfacePainter() = default;

std::optional<base::DictValue> SurfacePainter::Paint(
    const FrameState& state,
    const WindowLayout& layout) {
  auto drawing = std::make_unique<Drawing>();
  switch (surface_) {
    case Surface::kFrame:
      Frame(drawing->root(), state, layout);
      break;
    case Surface::kOverlay:
      AddOverlay(drawing->root(), state, layout);
      break;
    case Surface::kScrim:
      AddScrim(drawing->root(), layout);
      break;
  }
  base::DictValue details;
  details.Set("theme", state.theme.Clone());
  details.Set("accent", state.accent);
  details.Set("builtAt", state.built_at);
  details.Set("panelClosedByWindow", state.panel_closed_by_window);
  details.Set("pinned", !state.metrics.page_visible);
  if (surface_ == Surface::kOverlay) {
    if (!state.theme_space.empty() && state.theme_space != state.current)
      details.Set("editorTheme", state.editor_theme.Clone());
    details.Set("query", state.query);
    details.Set("completion", state.completion);
  }
  auto controls = drawing->Since(drawing_.get());
  if (!controls && details == details_)
    return std::nullopt;
  drawing_ = std::move(drawing);
  details_ = details.Clone();
  if (controls)
    details.Set("controls", *std::move(controls));
  return details;
}

base::DictValue PaintWindow(Surface surface,
                            const FrameState& state,
                            const WindowLayout& layout) {
  return *SurfacePainter(surface).Paint(state, layout);
}
}  // namespace yozora
