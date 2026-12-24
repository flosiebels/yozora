// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/frame_controls.h"

#include <algorithm>
#include <cmath>

#include "base/strings/string_number_conversions.h"
#include "chrome/browser/ui/yozora/wording.h"

namespace yozora {
namespace {
using base::NumberToString;
void TopBar(Control& sidebar, const FrameState& s, const FrameTab* tab) {
  auto& bar = sidebar.Add("topbar drag");
  if (!s.metrics.fullscreen)
    bar.Add("topbar-window-buttons");
  auto icon = [&](const std::string& label, const char* action,
                  const char* glyph, bool disabled = false) {
    bar.Button("icon-button no-drag", label, action, glyph)
        .Tooltip(label)
        .Flag("disabled", disabled);
  };
  icon(s.metrics.compact ? Say("Keep sidebar open") : Say("Hide sidebar"),
       "sidebar", s.metrics.sidebar_right ? "PanelRight" : "PanelLeft");
  bar.Add("topbar-space");
  icon(Say("Back"), "back", "ArrowLeft", !tab || !s.back);
  icon(Say("Forward"), "forward", "ArrowRight", !tab || !s.forward);
  if (tab && tab->loading)
    icon(Say("Stop"), "stop", "X");
  else
    icon(Say("Reload"), "reload", "RotateCw", !tab);
}
void ExtensionButton(Control& parent, const Extension& e, bool menu) {
  const std::string title = e.title.empty() ? Say("Extension") : e.title;
  auto& b = parent
                .Button(menu ? "extension-menu-open" : "extension-button",
                        title, "extension", {}, e.id)
                .Key(e.id)
                .Tooltip(title)
                .Attr("data-extension", e.id)
                .Flag("data-idle", !e.enabled)
                .Flag("data-open", e.open)
                .Attr("data-context", "extension-menu");
  if (menu)
    b.Attr("role", "menuitem");
  if (!e.icon.empty()) {
    b.Add("extension-picture", "img")
        .Attr("src", e.icon)
        .Attr("alt", "")
        .Attr("draggable", "false");
  } else {
    b.Span("extension-button-letter", "?").Attr("data-initial", e.title);
  }
}
std::string PinLabel(const Extension& e) {
  const std::string title = e.title.empty() ? Say("Extension") : e.title;
  return e.pinned ? Say("Unpin {extension}", {{"extension", title}})
                  : Say("Pin {extension}", {{"extension", title}});
}
void Extensions(Control& sidebar, Control& field, const FrameState& s) {
  if (s.extensions.empty())
    return;
  if (s.extensions.size() == 1) {
    ExtensionButton(field, s.extensions.front(), false);
    return;
  }
  auto& extensions = field.Add("extensions");
  extensions
      .Button("address-field-star", Say("Extensions"), "extensions",
              "PuzzlePiece")
      .Attr("aria-haspopup", "menu")
      .Aria("aria-expanded", s.extensions_open)
      .Tooltip(Say("Extensions"));
  if (s.extensions_open) {
    auto& grid = extensions.Add("extension-menu")
                     .Attr("role", "menu")
                     .Attr("aria-label", Say("Extensions"));
    for (const auto& item : s.extensions) {
      auto& tile = grid.Add("extension-menu-tile")
                       .Key(item.id)
                       .Flag("data-open", item.open);
      ExtensionButton(tile, item, true);
      tile.Button("extension-menu-pin", PinLabel(item), "pin-extension", "Pin",
                  item.id)
          .Aria("aria-pressed", item.pinned)
          .Tooltip(item.pinned ? Say("Unpin")
                               : Say("Pin under the address field"));
    }
  }
  Control* bar = nullptr;
  for (const auto& item : s.extensions) {
    if (!item.pinned)
      continue;
    if (!bar)
      bar = &sidebar.Add("extension-bar no-drag")
                 .Attr("role", "toolbar")
                 .Attr("aria-label", Say("Pinned extensions"));
    ExtensionButton(*bar, item, false);
  }
}
void Address(Control& sidebar, const FrameState& s, const FrameTab* tab) {
  const bool secure = tab && tab->url.starts_with("https://");
  const bool web = secure || (tab && tab->url.starts_with("http://"));
  auto& field = sidebar.Add("address-field squircle no-drag")
                    .Flag("data-editing", s.command == "edit-url");
  if (web)
    field
        .Button("address-field-star address-field-lock",
                Say("Connection and permissions"), "site",
                secure ? "Lock" : "Insecure")
        .Flag("data-insecure", !secure)
        .Tooltip(secure ? Say("Connection and permissions")
                        : Say("Not encrypted. Connection and permissions"));
  auto& host = field.Button("address-field-text", {}, "edit-url");
  if (tab && !tab->host.empty())
    host.Span("address-field-host", tab->host);
  else
    host.Span("address-field-placeholder", Say("Search or enter address…"));
  constexpr char cls[] = "address-field-star";
  if (s.zoom)
    field
        .Button(cls,
                Say("Shown at {percent}. Back to your usual size",
                    {{"percent", Percent(s.zoom)}}),
                "zoom-reset")
        .Tooltip(Say("Back to your usual size (⌘0)"))
        .Span({}, Percent(s.zoom));
  if (s.camera || s.microphone) {
    const std::string label =
        !s.camera      ? Say("This page is using your microphone")
        : s.microphone ? Say("This page is using your camera and microphone")
                       : Say("This page is using your camera");
    field.Button(cls, label, "site", s.camera ? "Camera" : "Mic")
        .Tooltip(label)
        .Flag("data-live", true);
  }
  if (s.popups)
    field
        .Button(cls, Say("Pop-ups were blocked on this page. Show them"),
                "popups", "PanelTopClose")
        .Tooltip(Say(
            "Pop-ups were blocked on this page: open one, or allow them for "
            "this site"));
  if (web && (s.readable || s.reading))
    field
        .Button(cls, s.reading ? Say("Leave reader view") : Say("Reader view"),
                "reader", "BookOpen")
        .Aria("aria-pressed", s.reading)
        .Tooltip(s.reading ? Say("Back to the page (⌥⌘R)")
                           : Say("Read this without the page around it (⌥⌘R)"));
  if (web)
    field
        .Button(
            cls,
            s.bookmarked ? Say("Remove bookmark") : Say("Bookmark this page"),
            "bookmark", "Star")
        .Aria("aria-pressed", s.bookmarked)
        .Tooltip(s.bookmarked ? Say("Remove bookmark (⇧⌘D)")
                              : Say("Bookmark this page (⇧⌘D)"));
  Extensions(sidebar, field, s);
}

Control& Tab(Control& parent,
             const char* cls,
             const FrameState& s,
             const FrameTab& tab,
             bool segment = false) {
  const bool active = s.selected == tab.id;
  auto& row = parent.Add(cls)
                  .Key(tab.id)
                  .Attr("role", "tab")
                  .Attr("tabindex", active ? "0" : "-1")
                  .Aria("aria-selected", active)
                  .Attr("data-node-id", tab.id)
                  .Flag(segment ? "data-focused" : "data-selected", active)
                  .Flag("data-loading", tab.loading)
                  .Tooltip(tab.title)
                  .Action("activate", tab.id)
                  .Attr("data-context", "tab-menu");
  AddFavicon(row, tab);
  return row;
}
void Favorites(Control& sidebar, const FrameState& s) {
  if (s.favorites.empty())
    return;
  auto& grid =
      sidebar.Add("favorites no-drag").Attr("data-drop-list", "favorites");
  for (const auto& item : s.favorites) {
    const auto* t = s.Find(item.id);
    if (!t)
      continue;
    auto& tile =
        Tab(grid, "favorite squircle", s, *t).Attr("aria-label", t->title);
    if (t->muted)
      tile.Span("favorite-badge").Icon("VolumeX");
  }
}
void Label(Control& parent,
           const FrameState& s,
           std::string_view cls,
           const std::string& id,
           const std::string& title,
           const std::string& label) {
  if (s.editing == id) {
    parent.Add("inline-edit", "input")
        .Key("edit-" + id)
        .Attr("aria-label", label)
        .Attr("value", title)
        .Attr("spellcheck", "false")
        .Action("rename", id);
  } else {
    parent.Span(cls, title)
        .Attr("dir", "auto")
        .Attr("data-double", "edit")
        .Attr("data-target", id);
  }
}
void Row(Control& parent,
         const FrameState& s,
         const FrameTab& t,
         bool horizontal,
         bool pinned,
         int depth) {
  auto& row = Tab(
      parent, horizontal ? "tab-strip-tab no-drag" : "tab-row squircle no-drag",
      s, t);
  if (depth)
    row.Px("margin-left", 2 + depth * 14);
  if (t.audible || t.muted)
    row.Button(horizontal ? "tab-strip-button tab-strip-audio"
                          : "tab-row-button tab-row-audio",
               t.muted ? Say("Unmute tab") : Say("Mute tab"), "mute",
               t.muted ? "VolumeX" : "Volume2", t.id);
  if (horizontal)
    row.Span("tab-strip-title", t.title).Attr("dir", "auto");
  else
    Label(row, s, "tab-row-title", t.id, t.title, Say("Tab name"));
  if (pinned && t.away)
    row.Button("tab-row-button tab-row-hover", Say("Back to pinned page"),
               "home", "CornerUpLeft", t.id)
        .Tooltip(Say("Back to pinned page"));
  if (!pinned || t.awake)
    row.Button(horizontal ? "tab-strip-button tab-strip-close"
                          : "tab-row-button tab-row-hover",
               pinned ? Say("Close and reset tab") : Say("Close tab"), "close",
               pinned ? "Minus" : "X", t.id);
}
void Pins(Control& parent,
          const FrameState& s,
          const std::vector<Shortcut>& pinned,
          int depth = 0,
          bool collapsed = false) {
  for (const auto& item : pinned) {
    if (collapsed && item.id != s.selected)
      continue;
    if (!item.is_folder) {
      if (auto* tab = s.Find(item.id))
        Row(parent, s, *tab, false, true, depth);
      continue;
    }
    auto& folder = parent.Add("folder").Key(item.id).Flag("data-collapsed",
                                                          item.collapsed);
    auto& row = folder.Add("folder-row squircle no-drag")
                    .Attr("role", "button")
                    .Attr("tabindex", "0")
                    .Aria("aria-expanded", !item.collapsed)
                    .Attr("data-node-id", item.id)
                    .Action("collapse", item.id)
                    .Attr("data-context", "folder-menu");
    if (depth)
      row.Px("margin-left", 2 + depth * 14);
    row.Span("folder-icon").Icon(item.collapsed ? "Folder" : "FolderOpen");
    Label(row, s, "folder-name", item.id, item.title, Say("Folder name"));
    row.Icon("ChevronRight", "folder-chevron");
    auto& children = folder.Add("folder-children")
                         .Attr("data-drop-list", "pinned")
                         .Attr("data-folder-id", item.id);
    Pins(children, s, item.children, depth + 1, item.collapsed);
  }
}
void SpacePane(Control& strip,
               const FrameState& s,
               const FrameSpace& space,
               int offset) {
  auto& pane = strip.Add("space-pane", "section")
                   .Key(space.id)
                   .Flag("data-active", !offset)
                   .Flag("inert", offset != 0)
                   .Style("translate", NumberToString(offset * 100) + "% 0");
  auto& header = pane.Add("space-header no-drag")
                     .Attr("data-context", "space-menu")
                     .Attr("data-target", space.id);
  header.Span("space-header-icon", space.icon);
  Label(header, s, "space-header-name", space.id, space.name,
        Say("Space name"));
  header.Button("space-header-more", Say("Space options"), "space-menu",
                "Ellipsis", space.id);
  auto& list = pane.Add("tab-list");
  Pins(list.Add("tab-list-section")
           .Attr("data-drop-list", "pinned")
           .Attr("data-space-id", space.id),
       s, space.pinned);
  auto& divider = list.Add("tab-list-divider");
  divider.Span({});
  if (!space.tabs.empty())
    divider.Button("tab-list-clear no-drag", {}, "clear", "ArrowDown")
        .Tooltip(space.tabs.size() > 1 &&
                         std::ranges::contains(space.tabs, s.selected)
                     ? Say("Close other unpinned tabs")
                     : Say("Close all unpinned tabs"))
        .Text(Say("Clear"));
  auto& new_tab = list.Add("new-tab-row squircle no-drag", "button")
                      .Attr("type", "button")
                      .Action("new-tab")
                      .Flag("data-open", s.command == "new-tab");
  new_tab.Icon("Plus");
  new_tab.Span({}, Say("New Tab"));
  auto& rows = list.Add("tab-list-section")
                   .Attr("role", "tablist")
                   .Attr("aria-orientation", "vertical")
                   .Attr("data-drop-list", "tabs")
                   .Attr("data-space-id", space.id);
  Control* split = nullptr;
  std::string group;
  for (const auto& id : space.tabs) {
    auto* t = s.Find(id);
    if (!t)
      continue;
    if (t->split.empty()) {
      Row(rows, s, *t, false, false, 0);
      group.clear();
      continue;
    }
    if (group != t->split) {
      group = t->split;
      split = &rows.Add("split-row squircle no-drag").Key(group);
    }
    split->Flag("data-selected", s.selected == id);
    auto& segment = Tab(*split, "split-segment", s, *t, true);
    segment.Span("split-segment-title", t->title).Attr("dir", "auto");
    segment.Button({}, Say("Close tab"), "close", "X", id);
  }
}
// The work on an update comes in three parts: how many are finished, and how
// many are under way. They count steps, not elapsed time or bytes.
struct UpdateStep {
  std::string_view stage;
  std::string title;
  int done;
  int working;
};

UpdateStep DescribeUpdate(BrowserUpdate::Stage stage) {
  using Stage = BrowserUpdate::Stage;
  switch (stage) {
    case Stage::kNone:
      return {};
    case Stage::kChecking:
      return {"checking", Say("Checking…"), 0, 3};
    case Stage::kCurrent:
      return {"current", Say("Up to date"), 3, 0};
    case Stage::kFailed:
      return {"failed", Say("Update failed"), 0, 0};
    case Stage::kAvailable:
      return {"available", Say("Update available"), 0, 0};
    case Stage::kDownloading:
      return {"downloading", Say("Downloading…"), 0, 1};
    case Stage::kUnpacking:
      return {"unpacking", Say("Unpacking…"), 1, 1};
    case Stage::kPreparing:
      return {"preparing", Say("Preparing…"), 2, 1};
    case Stage::kReady:
      return {"ready", Say("Update ready"), 3, 0};
    case Stage::kInstalling:
      return {"installing", Say("Installing…"), 0, 3};
  }
}

// The whole of an update happens on this card: it opens no window or dialog.
void UpdateCard(Control& sidebar, const BrowserUpdate& update) {
  using Stage = BrowserUpdate::Stage;
  const auto step = DescribeUpdate(update.stage);
  const bool busy = step.working > 0;
  const bool failed = update.stage == Stage::kFailed;
  const bool current = update.stage == Stage::kCurrent;
  const std::string release = "Yozora " + update.version;
  std::string title = step.title;
  std::string note = release;
  std::string tooltip = release;
  std::string_view action_name = "install-update";
  std::string_view cue = "ArrowDownToLine";
  if (update.stage == Stage::kChecking) {
    note = Say("Looking for an update");
    tooltip = {};
  } else if (failed) {
    if (update.version.empty())
      title = Say("Couldn’t check");
    note = Say("Click to try again");
    tooltip = update.problem;
    action_name = "check-for-update";
    cue = "RotateCw";
  } else if (update.stage == Stage::kReady) {
    note = Say("Click to restart");
    tooltip =
        Say("Restart now to install {version}. It also installs when you quit.",
            {{"version", release}});
    action_name = "restart-to-update";
    cue = "RotateCw";
  } else if (update.stage == Stage::kAvailable && update.can_act) {
    note = Say("Click to install");
    tooltip = Say("Download {version} and get it ready to install",
                  {{"version", release}});
  }
  // The dial is a button while it holds colour, and a ring otherwise.
  auto& card = sidebar.Add("update-card squircle no-drag")
                   .Attr("aria-live", "polite")
                   .Attr("aria-atomic", "true")
                   .Attr("data-stage", step.stage)
                   .Flag("data-busy", busy)
                   .Flag("data-ring", busy || failed || current);
  auto& action = card.Button("update-action squircle", {}, action_name)
                     .Flag("disabled", !update.can_act)
                     .Tooltip(tooltip);
  // Keyed by what they say, so that new words can take over from the old.
  auto& copy = action.Span("update-copy");
  copy.Span("update-title", title).Key(title);
  copy.Span("update-note", note).Key(note);
  if (update.stage == Stage::kDownloading && !update.download_size.empty())
    copy.Span("update-size", update.download_size);
  if (update.can_act)
    action.Icon(cue, "update-cue").Key(cue);

  // Beside the button, which would hide its progress from a screen reader.
  auto& dial = card.Span("update-dial");
  if (busy) {
    dial.Attr("role", "progressbar").Attr("aria-label", title);
  } else {
    dial.Attr("aria-hidden", "true");
  }
  for (int i = 0; i < 3; ++i) {
    dial.Span("update-step")
        .Flag("data-done", i < step.done)
        .Flag("data-current", i >= step.done && i < step.done + step.working);
  }
  if (failed || current)
    dial.Icon(failed ? "X" : "Check", "update-mark").Key(step.stage);
  else
    dial.Icon("ArrowUp", "update-arrow").Key("arrow");
}

// A long name is shortened in front of its ending, which says what it is.
void FileName(Control& parent, const std::string& name) {
  const size_t dot = name.rfind('.');
  const bool ending = dot != std::string::npos && dot > 0 &&
                      name.size() - dot > 1 && name.size() - dot <= 10;
  auto& label = parent.Span("downloads-name");
  label.Span({}, std::string_view(name).substr(0, ending ? dot : name.size()));
  if (ending)
    label.Span({}, std::string_view(name).substr(dot));
}

void DownloadRow(Control& list, const FrameDownload& file, bool running) {
  auto& row = list.Add("downloads-row").Key(file.id).Flag("data-running",
                                                          running);
  // Nothing opens before all of it is there.
  auto& open = running && !file.blocked
                   ? row.Add("downloads-open")
                   : row.Button("downloads-open", {},
                                running ? "review-download" : "download-open",
                                {}, file.id);
  open.Tooltip(file.name);
  open.Span("downloads-icon")
      .Add({}, "img")
      .Attr("alt", "")
      .Attr("draggable", "false")
      .Attr("data-fallback", "File")
      .Attr("src", file.icon);
  auto& copy = open.Span("downloads-copy");
  FileName(copy, file.name);
  if (running && file.progress >= 0 && !file.blocked) {
    const auto percent =
        NumberToString(static_cast<int>(std::round(file.progress * 100)));
    copy.Span("downloads-bar")
        .Attr("role", "progressbar")
        .Attr("aria-label", file.name)
        .Attr("aria-valuenow", percent)
        .Span({})
        .Style("width", percent + "%");
  }
  if (!file.note.empty())
    copy.Span("downloads-note", file.note);
  const std::string label =
      running ? Say("Cancel download") : Say("Show in Finder");
  row.Button("downloads-act", label,
             running ? "download-cancel" : "download-show",
             running ? "X" : "Folder", file.id)
      .Tooltip(label);
}

// What is in the Downloads folder, above the button that opens it. The tabs
// have what is left of the height.
void DownloadsCard(Control& sidebar, const FrameDownloads& downloads) {
  auto& card = sidebar.Add("downloads-card squircle no-drag", "section")
                   .Attr("aria-label", Say("Downloads"));
  auto& header = card.Add("downloads-header");
  header.Add({}, "h2").Text(Say("Downloads"));
  header
      .Button("icon-button", Say("Open Downloads folder in Finder"),
              "download-folder", "Folder")
      .Tooltip(Say("Open Downloads folder in Finder"));
  header
      .Button("icon-button", Say("Open as a page"), "downloads-page",
              "Maximize2")
      .Tooltip(Say("Open as a page"));
  auto& list = card.Add("downloads-list").Flag("data-more", downloads.more);
  if (!downloads.running.empty()) {
    auto& group = list.Add("downloads-group").Key("running");
    for (const auto& file : downloads.running)
      DownloadRow(group, file, true);
  }
  if (!downloads.allowed) {
    auto& note = list.Add("downloads-empty");
    note.Add({}, "p").Text(Say("Yozora can’t see your Downloads folder."));
    note.Button("downloads-access", {}, "download-access")
        .Text(Say("Allow in System Settings"));
    return;
  }
  Control* group = nullptr;
  std::string_view title;
  for (const auto& file : downloads.files) {
    if (!group || title != file.group) {
      title = file.group;
      group = &list.Add("downloads-group").Key(title);
      group->Add("downloads-title", "h2").Text(title);
    }
    DownloadRow(*group, file, false);
  }
  if (downloads.ready && downloads.files.empty() && downloads.running.empty())
    list.Add("downloads-empty").Add({}, "p").Text(Say("No downloads."));
}

void Footer(Control& sidebar, const FrameState& s) {
  auto& bar = sidebar.Add("sidebar-footer no-drag");
  auto& left = bar.Add("sidebar-footer-side");
  AddDownloads(left, s);
  auto& switcher = bar.Add("space-switcher")
                       .Attr("role", "tablist")
                       .Attr("aria-label", Say("Spaces"));
  if (s.spaces.size() > 1) {
    for (const auto& space : s.spaces) {
      switcher.Button("space-button", space.name, "space", {}, space.id)
          .Key(space.id)
          .Tooltip(space.name)
          .Attr("role", "tab")
          .Aria("aria-selected", space.id == s.current)
          .Flag("data-active", space.id == s.current)
          .Attr("data-drop-space", space.id)
          .Attr("data-context", "space-menu")
          .Text(space.icon);
    }
  }
  bar.Add("sidebar-footer-side")
      .Button("icon-button no-drag", Say("New…"), "add", "Plus")
      .Tooltip(Say("New…"));
}
}  // namespace

void AddDownloads(Control& parent, const FrameState& s) {
  if (s.downloads) {
    const bool run = s.download_progress >= 0;
    auto& downloads =
        parent
            .Button("downloads-button no-drag",
                    run ? Say("Downloads, {percent} complete",
                              {{"percent", Percent(static_cast<int>(std::round(
                                               s.download_progress * 100)))}})
                        : Say("Downloads"),
                    "downloads")
            .Tooltip(Say("Downloads"))
            .Flag("data-running", run)
            .Flag("data-open", s.download_list.open);
    if (s.metrics.kind == WindowKind::kNormal)
      downloads.Aria("aria-expanded", s.download_list.open);
    if (run)
      downloads.Icon("Progress", "downloads-ring")
          .Attr("data-progress", NumberToString(s.download_progress));
    downloads.Icon("ArrowDownToLine");
  }
}

void AddFavicon(Control& parent, const FrameTab& tab) {
  auto& icon = parent.Span("favicon").Flag("data-dimmed", !tab.awake);
  if (tab.url.starts_with("chrome://yozora-shell/tab.html?page=downloads")) {
    icon.Icon("ArrowDownToLine", "favicon-fallback");
    return;
  }
  const char* fallback = tab.url.starts_with("chrome://extensions")
                             ? "PuzzlePiece"
                         : tab.url.starts_with("chrome://") ? "Moon"
                                                            : "Globe";
  if (!tab.icon.empty() && !tab.url.starts_with("chrome://extensions")) {
    icon.Add({}, "img")
        .Attr("alt", "")
        .Attr("draggable", "false")
        .Attr("data-fallback", fallback)
        .Attr("src", tab.icon);
  } else {
    icon.Icon(fallback, "favicon-fallback");
  }
}
void AddTabRow(Control& parent,
               const FrameState& state,
               const FrameTab& tab,
               bool horizontal) {
  Row(parent, state, tab, horizontal, false, 0);
}
void AddSidebar(Control& root, const FrameState& s) {
  auto& sidebar = root.Add("sidebar", "nav");
  const auto* tab = s.Find(s.selected);
  TopBar(sidebar, s, tab);
  Address(sidebar, s, tab);
  Favorites(sidebar, s);
  auto& strip = sidebar.Add("space-strip");
  auto found = std::ranges::find(s.spaces, s.current, &FrameSpace::id);
  int offset =
      found == s.spaces.end() ? 0 : static_cast<int>(s.spaces.begin() - found);
  for (const auto& space : s.spaces)
    SpacePane(strip, s, space, offset++);
  if (!s.hovered.empty())
    strip.Add("hovered-link").Attr("aria-hidden", "true").Text(s.hovered);
  if (auto* media = s.Find(s.media)) {
    auto& player = sidebar.Add("media-bar squircle no-drag", "section")
                       .Attr("aria-label", Say("Playing in another tab"));
    const std::string go_to = Say("Go to {tab}", {{"tab", media->title}});
    auto& go = player.Button("media-bar-tab", go_to, "activate", {}, media->id)
                   .Tooltip(go_to);
    AddFavicon(go, *media);
    go.Span("media-bar-title", media->title).Attr("dir", "auto");
    player.Button("media-bar-button",
                  media->playing ? Say("Pause") : Say("Play"), "play",
                  media->playing ? "Pause" : "Play", media->id);
    player.Button("media-bar-button",
                  media->muted ? Say("Unmute") : Say("Mute"), "mute",
                  media->muted ? "VolumeX" : "Volume2", media->id);
    player.Button("media-bar-button media-bar-dismiss", Say("Hide player"),
                  "dismiss-media", "X", media->id);
  }
  if (s.update.stage != BrowserUpdate::Stage::kNone)
    UpdateCard(sidebar, s.update);
  else if (s.built_at > 0)
    sidebar.Button("build-note no-drag", {}, "about").Flag("hidden", true);
  if (s.download_list.open)
    DownloadsCard(sidebar, s.download_list);
  Footer(sidebar, s);
}
}  // namespace yozora
