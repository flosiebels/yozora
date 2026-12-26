// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include <algorithm>
#include <string>
#include <string_view>

#include "base/strings/string_number_conversions.h"
#include "chrome/browser/ui/yozora/frame_controls.h"
#include "chrome/browser/ui/yozora/wording.h"

namespace yozora {
namespace {
using base::NumberToString;

const FrameSpace* CurrentSpace(const FrameState& s) {
  const auto found = std::ranges::find(s.spaces, s.current, &FrameSpace::id);
  return found == s.spaces.end() ? nullptr : &*found;
}

const Shortcut* FolderIn(const std::vector<Shortcut>& items,
                         std::string_view id) {
  const auto found = std::ranges::find_if(
      items, [&](const auto& item) { return item.is_folder && item.id == id; });
  return found == items.end() ? nullptr : &*found;
}

const FrameTab* SelectedIn(const FrameState& s, const Shortcut& folder) {
  for (const auto& item : folder.children) {
    const auto* tab = item.is_folder          ? SelectedIn(s, item)
                      : item.id == s.selected ? s.Find(item.id)
                                              : nullptr;
    if (tab)
      return tab;
  }
  return nullptr;
}

// The button for the current space, which opens the list of spaces.
void SpaceButton(Control& row, const FrameState& s, const FrameSpace& space) {
  if (s.editing == space.id && s.panel.empty()) {
    auto& name = row.Add("bar-space no-drag").Flag("data-editing", true);
    name.Span("bar-space-icon", space.icon);
    AddLabel(name, s, {}, space.id, space.name, Say("Space name"));
    return;
  }
  auto& button =
      row.Button("bar-space no-drag", Say("Spaces"), "spaces", {}, space.id)
          .Tooltip(space.name)
          .Attr("aria-haspopup", "menu")
          .Aria("aria-expanded", s.panel == kSpacesPanel)
          .Attr("data-context", "space-menu");
  button.Span("bar-space-icon", space.icon);
  button.Span("bar-space-name", space.name).Attr("dir", "auto");
  button.Icon("ChevronDown");
}

// A favorite or a pinned tab, shown as an icon with the title as tooltip.
void Tile(Control& list, const FrameState& s, const FrameTab& tab) {
  auto& tile =
      AddTab(list, "bar-tile no-drag", s, tab).Attr("aria-label", tab.title);
  if (tab.muted || tab.audible)
    tile.Span("favorite-badge").Icon(tab.muted ? "VolumeX" : "Volume2");
  if (s.editing == tab.id)
    AddLabel(tile, s, {}, tab.id, tab.title, Say("Tab name"));
}

void Folder(Control& list, const FrameState& s, const Shortcut& folder) {
  const bool open = s.panel == folder.id;
  auto& group = list.Add("folder").Key(folder.id);
  auto& button = group.Add("bar-folder no-drag")
                     .Attr("role", "button")
                     .Attr("tabindex", "0")
                     .Attr("aria-haspopup", "menu")
                     .Aria("aria-expanded", open)
                     .Attr("data-node-id", folder.id)
                     .Action("folder", folder.id)
                     .Attr("data-context", "folder-menu");
  button.Span("folder-icon").Icon(open ? "FolderOpen" : "Folder");
  if (s.editing == folder.id && !open)
    AddLabel(button, s, {}, folder.id, folder.title, Say("Folder name"));
  else
    button.Span("bar-folder-name", folder.title).Attr("dir", "auto");
  // If the selected tab is in this folder, show it next to the folder's button.
  if (const auto* tab = SelectedIn(s, folder))
    AddStripTab(group, s, *tab, /*pinned=*/true);
}

void Divider(Control& row) {
  row.Add("bar-divider").Attr("aria-hidden", "true");
}

// Favorites, then pinned tabs and folders. Empty lists are added too, because
// they show an icon as the drop target while a tab is dragged.
void Shortcuts(Control& row, const FrameState& s, const FrameSpace& space) {
  auto& favorites = row.Add("bar-list")
                        .Key("favorites")
                        .Attr("data-drop-list", "favorites")
                        .Attr("data-space-id", space.id);
  for (const auto& item : s.favorites) {
    if (const auto* tab = s.Find(item.id))
      Tile(favorites, s, *tab);
  }
  if (s.favorites.empty())
    favorites.Span("bar-empty").Icon("Star");
  if (!s.favorites.empty() && !space.pinned.empty())
    Divider(row);
  auto& pinned = row.Add("bar-list")
                     .Key("pinned")
                     .Attr("data-drop-list", "pinned")
                     .Attr("data-space-id", space.id);
  for (const auto& item : space.pinned) {
    if (item.is_folder)
      Folder(pinned, s, item);
    else if (const auto* tab = s.Find(item.id))
      Tile(pinned, s, *tab);
  }
  if (space.pinned.empty())
    pinned.Span("bar-empty").Icon("Pin");
}

// Each space has its own element, so that its tabs are not animated as opened
// and closed when the space changes.
Control& TabList(Control& row, const FrameState& s) {
  return row.Add("tab-strip-tabs")
      .Key(s.current)
      .Attr("role", "tablist")
      .Attr("aria-orientation", "horizontal")
      .Attr("data-drop-list", "tabs")
      .Attr("data-drop-axis", "x")
      .Attr("data-space-id", s.current);
}

void NewTab(Control& row, const FrameState& s) {
  row.Button("tab-strip-new no-drag", Say("New Tab"), "new-tab", "Plus")
      .Tooltip(Say("New Tab (⌘T)"))
      .Attr("data-context", "add")
      .Flag("data-open", s.command == "new-tab");
}

void Room(Control& row) {
  row.Add("tab-strip-room").Attr("data-double", "new-tab");
}

void SpacesPanel(Control& panel, const FrameState& s) {
  panel.Attr("role", "menu").Attr("aria-label", Say("Spaces"));
  for (const auto& space : s.spaces) {
    const bool editing = s.editing == space.id;
    auto& row = panel.Add("bar-panel-row", editing ? "div" : "button")
                    .Key(space.id)
                    .Attr("data-context", "space-menu")
                    .Attr("data-target", space.id);
    row.Span("bar-panel-icon", space.icon);
    if (editing) {
      AddLabel(row, s, {}, space.id, space.name, Say("Space name"));
      continue;
    }
    row.Attr("type", "button")
        .Attr("role", "menuitemradio")
        .Aria("aria-checked", space.id == s.current)
        .Action("space");
    row.Span("bar-panel-name", space.name).Attr("dir", "auto");
    if (space.id == s.current)
      row.Icon("Check");
  }
  panel.Add("bar-panel-divider").Attr("role", "separator");
  auto& add =
      panel.Button("bar-panel-row", {}, "new-space").Attr("role", "menuitem");
  add.Span("bar-panel-icon").Icon("Plus");
  add.Span("bar-panel-name", Say("New Space"));
}
}  // namespace

bool AddStripTabs(Control& strip,
                  const FrameState& s,
                  const FrameSpace& space) {
  bool any = false;
  for (size_t i = 0; i < space.tabs.size();) {
    const auto* tab = s.Find(space.tabs[i++]);
    if (!tab)
      continue;
    any = true;
    if (tab->split.empty()) {
      AddStripTab(strip, s, *tab);
      continue;
    }
    auto& group = strip.Add("tab-strip-split").Key(tab->split);
    const size_t start = i - 1;
    bool selected = false;
    for (;;) {
      selected |= tab->id == s.selected;
      AddStripTab(group, s, *tab);
      const auto* next =
          i < space.tabs.size() ? s.Find(space.tabs[i]) : nullptr;
      if (!next || next->split != tab->split)
        break;
      tab = next;
      ++i;
    }
    group.Flag("data-selected", selected)
        .Style("--tab-strip-parts", NumberToString(i - start));
  }
  return any;
}

void AddBars(Control& shell, const FrameState& s, const WindowLayout& layout) {
  const TabLayout tabs = s.metrics.tabs;
  const auto* space = CurrentSpace(s);
  auto& bars = shell.Add("bars drag", "header")
                   .Px("height", layout.top_bar)
                   .Attr("data-layout", NameOf(tabs))
                   .Attr("data-context", "layout-menu");
  auto& first = bars.Add("bar").Px(
      "padding-left",
      s.metrics.fullscreen ? 8 : WindowLayout::kPastWindowControls);
  AddNavigation(first.Add("bar-navigation"), s);
  if (tabs == TabLayout::kCompact)
    AddAddress(first.Add("bar-address"), s);
  if (space) {
    SpaceButton(first, s, *space);
    Shortcuts(first, s, *space);
  }
  if (tabs == TabLayout::kDynamic) {
    AddAddress(first.Add("bar-address"), s);
    AddUpdate(first, s);
    AddPlayer(first, s);
    NewTab(first, s);
    AddLibrary(first, s);
    if (s.metrics.tab_row && space) {
      auto& second = bars.Add("bar bar-tabs");
      AddStripTabs(TabList(second, s), s, *space);
      Room(second);
    }
    return;
  }
  if (space) {
    if ((!s.favorites.empty() || !space->pinned.empty()) &&
        !space->tabs.empty())
      Divider(first);
    AddStripTabs(TabList(first, s), s, *space);
  }
  NewTab(first, s);
  Room(first);
  if (tabs == TabLayout::kCompact) {
    AddUpdate(first, s);
    AddPlayer(first, s);
    AddLibrary(first, s);
    return;
  }
  AddLibrary(first, s);
  auto& second = bars.Add("bar bar-second");
  AddUpdate(second.Add("bar-side"), s);
  AddAddress(second.Add("bar-address"), s);
  AddPlayer(second.Add("bar-side"), s);
}

int SpaceButtonX(const FrameState& s) {
  // The navigation buttons and, in kCompact, the address field and the pinned
  // extensions, each with the gap after it. The sizes are those in shell.css.
  int x = s.metrics.fullscreen ? 8 : WindowLayout::kPastWindowControls;
  x += 3 * 29 + 2 * 2 + 4 + 2;
  if (s.metrics.tabs == TabLayout::kCompact) {
    const int pinned =
        s.extensions.size() > 1
            ? std::ranges::count(s.extensions, true, &Extension::pinned)
            : 0;
    x += 220 + 4 + (pinned ? pinned * 30 + 2 : 0);
  }
  return x;
}

void AddBarPanel(Control& root,
                 const FrameState& s,
                 const WindowLayout& layout) {
  if (!layout.bars || (s.panel.empty() && !s.extensions_open))
    return;
  const auto* space = CurrentSpace(s);
  const auto* folder = space ? FolderIn(space->pinned, s.panel) : nullptr;
  const bool spaces = s.panel == kSpacesPanel;
  if (!spaces && !folder && !s.extensions_open)
    return;
  // Place the panel below its button and inside the window.
  constexpr int kMargin = 8;
  const int width = spaces ? 220 : folder ? 240 : 184;
  // The extension grid is aligned to the right edge of its button.
  const int start =
      spaces || folder ? s.panel_anchor.x() : s.panel_anchor.right() - width;
  const int x = std::max(
      kMargin, std::min(start, layout.window.width() - width - kMargin));
  const int y =
      s.panel_anchor.IsEmpty() ? kBarPanelTop : s.panel_anchor.bottom() + 4;
  auto& backdrop = root.Add("bar-panel-backdrop");
  // gestures.js already closes the extension grid on a press outside it.
  if (!s.panel.empty())
    backdrop.Action("dismiss");
  auto& panel =
      backdrop.Add("bar-panel")
          .Key(s.panel)
          .Attr("tabindex", "-1")
          .Px("left", x)
          .Px("top", y)
          .Px("width", width)
          .Px("max-height", std::max(0, layout.window.height() - y - kMargin));
  if (spaces) {
    SpacesPanel(panel, s);
  } else if (folder) {
    // The position for tabs that are dragged out of the folder.
    const auto after = folder - space->pinned.data() + 1;
    panel.Attr("role", "group")
        .Attr("aria-label", folder->title)
        .Attr("data-after", NumberToString(after));
    AddPins(panel.Add("tab-list-section")
                .Attr("data-drop-list", "pinned")
                .Attr("data-space-id", space->id)
                .Attr("data-folder-id", folder->id),
            s, folder->children);
    if (folder->children.empty())
      panel.Add("bar-panel-empty", "p").Text(Say("This folder is empty"));
  } else {
    AddExtensionTiles(
        panel.Add("extensions").Add("extension-menu").Attr("tabindex", "-1"),
        s);
  }
}
}  // namespace yozora
