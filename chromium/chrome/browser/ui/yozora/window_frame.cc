// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/window_frame.h"

#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/frame_controls.h"

namespace yozora {
namespace {

void LittleBar(Control& root,
               const FrameState& state,
               const WindowLayout& layout) {
  const bool priv = state.metrics.kind == WindowKind::kPrivate;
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
    for (const auto& space : state.spaces) {
      if (space.id != state.current)
        continue;
      for (const auto& id : space.tabs) {
        if (auto* tab = state.Find(id))
          AddTabRow(tabs, state, *tab, true);
      }
    }
    strip.Button("tab-strip-new no-drag", "New Tab", "new-tab", "Plus")
        .Tooltip("New Tab (⌘T)");
    strip.Add("tab-strip-room").Attr("data-double", "new-tab");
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
    side.Span({}, "🌙").Attr("aria-hidden", "true");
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

const FrameTab* FrameState::Find(std::string_view id) const {
  const auto found = tabs.find(id);
  return found == tabs.end() ? nullptr : &found->second;
}

base::DictValue PaintWindow(Surface surface,
                            const FrameState& state,
                            const WindowLayout& layout) {
  Control root;
  switch (surface) {
    case Surface::kFrame:
      Frame(root, state, layout);
      break;
    case Surface::kOverlay:
      AddOverlay(root, state, layout);
      break;
    case Surface::kScrim:
      AddScrim(root, layout);
      break;
  }
  base::DictValue result;
  result.Set("controls", root.TakeChildren());
  result.Set("theme", state.theme.Clone());
  result.Set("accent", state.accent);
  result.Set("builtAt", state.built_at);
  result.Set("panelClosedByWindow", state.panel_closed_by_window);
  result.Set("pinned", !state.metrics.page_visible);
  if (surface == Surface::kOverlay) {
    result.Set("query", state.query);
    result.Set("completion", state.completion);
  }
  return result;
}
}  // namespace yozora
