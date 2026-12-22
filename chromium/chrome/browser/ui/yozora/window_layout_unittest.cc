// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/window_frame.h"

#include <algorithm>
#include <random>
#include <string>
#include <utility>
#include <vector>

#include "base/json/json_writer.h"
#include "base/strings/string_number_conversions.h"
#include "testing/gtest/include/gtest/gtest.h"

namespace yozora {
namespace {
// What applyChanges() in paint.js makes of `changes` to the controls it has.
base::ListValue Apply(const base::ListValue& before,
                      const base::ListValue& changes) {
  base::ListValue now;
  for (const auto& change : changes) {
    if (change.is_dict()) {
      now.Append(change.Clone());
      continue;
    }
    const auto& reference = change.GetList();
    const int index = reference[0].GetInt();
    if (reference[1].is_int()) {
      for (int i = 0; i < reference[1].GetInt(); ++i)
        now.Append(before[index + i].Clone());
      continue;
    }
    const auto& old = before[index].GetDict();
    auto control = old.Clone();
    for (const auto [name, value] : reference[1].GetDict())
      control.Set(name, value.Clone());
    if (const auto* children = reference[1].GetDict().FindList("children")) {
      const base::ListValue none;
      const auto* kept = old.FindList("children");
      control.Set("children", Apply(kept ? *kept : none, *children));
    }
    // A control that is sent whole leaves out what it has none of.
    for (const char* name : {"text", "attrs", "style", "children"}) {
      const auto* value = control.Find(name);
      if (value && ((value->is_string() && value->GetString().empty()) ||
                    (value->is_dict() && value->GetDict().empty()) ||
                    (value->is_list() && value->GetList().empty()))) {
        control.Remove(name);
      }
    }
    now.Append(std::move(control));
  }
  return now;
}

// The window of one surface's page, kept up to date by what it is sent.
class Page {
 public:
  explicit Page(Surface surface) : surface_(surface), painter_(surface) {}

  // How much was sent; nothing if there was nothing to say.
  size_t Paint(const FrameState& state) {
    const WindowLayout layout(state.metrics);
    size_t sent = 0;
    if (const auto changes = painter_.Paint(state, layout)) {
      sent = base::WriteJson(*changes).value().size();
      base::ListValue controls;
      if (const auto* list = changes->FindList("controls"))
        controls = Apply(controls_, *list);
      else
        controls = controls_.Clone();
      shown_ = changes->Clone();
      controls_ = controls.Clone();
      shown_.Set("controls", std::move(controls));
    }
    EXPECT_EQ(PaintWindow(surface_, state, layout), shown_);
    return sent;
  }

 private:
  const Surface surface_;
  SurfacePainter painter_;
  base::ListValue controls_;
  base::DictValue shown_;
};

TEST(WindowLayoutTest, PutsBlockerFirstAndKeepsTheOrderOfOtherExtensions) {
  FrameState frame;
  frame.extensions = {{"notes", "  My  \n Notes ", "", true, false, true},
                      {"walks", "Walks", ""},
                      {"blocker", "Blocker", "", true, false, true}};
  frame.PrepareExtensions("blocker");
  ASSERT_EQ(3u, frame.extensions.size());
  EXPECT_EQ("blocker", frame.extensions[0].id);
  EXPECT_TRUE(frame.extensions[0].pinned);
  EXPECT_EQ("notes", frame.extensions[1].id);
  EXPECT_EQ("My Notes", frame.extensions[1].title);
  EXPECT_TRUE(frame.extensions[1].pinned);
  EXPECT_EQ("walks", frame.extensions[2].id);

  frame.extensions.erase(frame.extensions.begin());
  frame.PrepareExtensions("absent");
  ASSERT_EQ(2u, frame.extensions.size());
  EXPECT_EQ("notes", frame.extensions.front().id);
}

TEST(WindowLayoutTest, LimitsExtensionGridAfterOrderingAndKeepsWholeEmoji) {
  FrameState frame;
  for (int i = 0; i < 44; ++i)
    frame.extensions.push_back({std::to_string(i), "Title", ""});
  const std::string prefix(198, 'X');
  frame.extensions.back().title = prefix + "🌙🌙";
  frame.PrepareExtensions("43");
  ASSERT_EQ(40u, frame.extensions.size());
  EXPECT_EQ("43", frame.extensions.front().id);
  EXPECT_EQ(prefix + "…", frame.extensions.front().title);
  EXPECT_EQ("38", frame.extensions.back().id);
}

TEST(WindowLayoutTest, LongNamesCannotPushWarningsOutOfNotices) {
  const std::string name(1100, 'X');
  const FrameNotice notice(4, name + " \n  Warning", "\t Allow ", name, "",
                           true);
  EXPECT_EQ(std::string(59, 'X') + "…" + std::string(92, 'X') + " Warning",
            notice.message);
  EXPECT_EQ(std::string(999, 'X') + "…", notice.full);
  EXPECT_EQ("Allow", notice.accept);
  EXPECT_EQ(std::string(39, 'X') + "…", notice.cancel);
  EXPECT_TRUE(notice.link.empty());
  const FrameNotice empty(5, "  ", "", "", "", true);
  EXPECT_EQ("The browser has something to ask about this page", empty.message);
  EXPECT_EQ(empty.message, empty.full);
  const FrameNotice emoji(6,
                          std::string(58, 'A') + "🌙🌙" + std::string(99, 'B'),
                          "", "", "", false);
  EXPECT_EQ(std::string(58, 'A') + "…" + std::string(99, 'B'), emoji.message);
}

TEST(WindowLayoutTest, DockedCompactFloatingAndFullscreen) {
  WindowMetrics m;
  m.width = 1200;
  m.height = 800;
  WindowLayout dock(m);
  EXPECT_EQ(dock.content.ToString(), gfx::Rect(230, 8, 962, 784).ToString());
  EXPECT_EQ(dock.radius, 10);
  EXPECT_TRUE(dock.overlay.IsEmpty());
  m.compact = true;
  EXPECT_EQ(WindowLayout(m).content.ToString(),
            gfx::Rect(8, 8, 1184, 784).ToString());
  m.floating = true;
  WindowLayout hover(m);
  EXPECT_EQ(hover.floating.ToString(), gfx::Rect(6, 6, 230, 788).ToString());
  EXPECT_EQ(hover.overlay.ToString(), gfx::Rect(0, 0, 260, 800).ToString());
  m.page_fullscreen = true;
  WindowLayout full(m);
  EXPECT_TRUE(full.overlay.IsEmpty());
  EXPECT_TRUE(full.dock.IsEmpty());
  EXPECT_EQ(full.content.ToString(), gfx::Rect(1200, 800).ToString());
  EXPECT_EQ(full.radius, 0);
}
TEST(WindowLayoutTest, SplitRoundingAndPeek) {
  WindowMetrics m;
  m.width = 1201;
  m.height = 780;
  m.split = 0.5;
  m.peek = true;
  WindowLayout layout(m);
  ASSERT_EQ(layout.panes.size(), 2u);
  EXPECT_EQ(layout.panes[0].width(), 478);
  EXPECT_EQ(layout.panes[1].width(), 477);
  EXPECT_EQ(layout.panes[0].right() + 8, layout.panes[1].x());
  EXPECT_EQ(layout.panes[1].right(), layout.content.right());
  EXPECT_EQ(layout.peek.width(), 770);
  EXPECT_EQ(layout.peek.height(), layout.content.height());
  m.split = 0.12;
  EXPECT_EQ(WindowLayout(m).panes[0].width(), 115);
  m.split = -1;
  EXPECT_EQ(WindowLayout(m).panes[0].width(), 96);
}
TEST(WindowLayoutTest, LittleAndPrivateFieldAvoidsWindowControls) {
  WindowMetrics m;
  m.width = 520;
  m.height = 600;
  m.kind = WindowKind::kLittle;
  EXPECT_EQ(WindowLayout(m).field.ToString(),
            gfx::Rect(84, 6, 218, 28).ToString());
  m.kind = WindowKind::kPrivate;
  EXPECT_EQ(WindowLayout(m).field.ToString(),
            gfx::Rect(84, 40, 326, 28).ToString());
  EXPECT_EQ(WindowLayout(m).content.y(), 74);
  m.page_fullscreen = true;
  EXPECT_EQ(WindowLayout(m).content.y(), 0);
}
TEST(WindowLayoutTest, SmallOverlaysDoNotSwallowTheWholePage) {
  WindowMetrics m;
  m.width = 1200;
  m.height = 800;
  m.find = true;
  m.toast = true;
  m.notices = 5;
  WindowLayout l(m);
  EXPECT_EQ(l.find.ToString(), gfx::Rect(808, 20, 372, 44).ToString());
  EXPECT_EQ(l.notices.ToString(), gfx::Rect(431, 72, 560, 248).ToString());
  EXPECT_EQ(l.toasts.ToString(), gfx::Rect(491, 330, 440, 48).ToString());
  EXPECT_FALSE(l.overlay.Contains(gfx::Point(760, 560)));
  m.modal = true;
  EXPECT_TRUE(WindowLayout(m).notices.IsEmpty());
  EXPECT_EQ(WindowLayout(m).overlay.ToString(),
            gfx::Rect(1200, 800).ToString());
}
TEST(FindSessionTest, RefocusAndReplacingWithSameTextKeepCurrentMatch) {
  FindSession find;
  EXPECT_FALSE(find.Type("hidden", true));
  EXPECT_TRUE(find.Request("page", true));
  EXPECT_EQ("page", find.text());
  const int initial = find.focus_request();
  EXPECT_FALSE(find.Type("page", true));
  EXPECT_FALSE(find.Request("page", true));
  EXPECT_GT(find.focus_request(), initial);
  const int refocus = find.focus_request();
  const int replacement = find.replacement();
  EXPECT_TRUE(find.Request("page", false));
  EXPECT_EQ(find.focus_request(), refocus);
  EXPECT_EQ(find.replacement(), replacement);
  EXPECT_TRUE(find.Request("selected elsewhere", false));
  EXPECT_EQ("selected elsewhere", find.text());
  EXPECT_GT(find.replacement(), replacement);
  EXPECT_EQ(find.focus_request(), refocus);
  find.Close();
  EXPECT_FALSE(find.open());
}

TEST(FindSessionTest, ClearingAndReopeningDoesNotRestoreSharedText) {
  FindSession find;
  EXPECT_TRUE(find.Request("", true));
  EXPECT_TRUE(find.Type("page", true));
  EXPECT_TRUE(find.Type("", true));
  find.Close();
  EXPECT_TRUE(find.Request("page", true));
  EXPECT_TRUE(find.text().empty());
  EXPECT_TRUE(find.Request("moon", true));
  EXPECT_EQ("moon", find.text());
  const std::string prefix(511, 'x');
  EXPECT_TRUE(find.Type(prefix + "🌙", true));
  EXPECT_EQ(prefix, find.text());
}

TEST(FindSessionTest, PrivateTermsSurviveStepsWithoutOverwritingSharedFind) {
  FindSession find;
  EXPECT_TRUE(find.Request("shared", true));
  EXPECT_EQ("shared", find.text());
  EXPECT_TRUE(find.Type("private", false));
  EXPECT_TRUE(find.Request("shared", false));
  EXPECT_EQ("private", find.text());
  find.Close();
  EXPECT_TRUE(find.Request("shared", true));
  EXPECT_EQ("private", find.text());
  EXPECT_TRUE(find.Request("new selection", true));
  EXPECT_EQ("new selection", find.text());
}

TEST(WindowFrameTest, UpdateReplacesBuildAgeAboveTheFooter) {
  FrameState s;
  s.metrics.width = 820;
  s.metrics.height = 620;
  s.built_at = 1;
  auto render = [&](Surface surface = Surface::kFrame) {
    return base::WriteJson(PaintWindow(surface, s, WindowLayout(s.metrics)))
        .value();
  };
  const auto original = render();
  EXPECT_FALSE(original.contains("update-card"));
  EXPECT_TRUE(original.contains("build-note"));

  s.update.version = "0.2.2";
  s.update.stage = BrowserUpdate::Stage::kAvailable;
  s.update.can_act = true;
  const auto available = render();
  EXPECT_TRUE(available.contains("Update available"));
  EXPECT_TRUE(available.contains("Click to install"));
  EXPECT_TRUE(available.contains("Yozora 0.2.2"));
  EXPECT_FALSE(available.contains("build-note"));
  EXPECT_FALSE(available.contains("progressbar"));
  EXPECT_TRUE(available.contains("install-update"));
  EXPECT_FALSE(available.contains("restart-to-update"));
  EXPECT_LT(available.find("space-strip"), available.find("update-card"));
  EXPECT_LT(available.find("update-card"), available.find("sidebar-footer"));

  s.update.stage = BrowserUpdate::Stage::kReady;
  s.metrics.compact = s.metrics.floating = true;
  EXPECT_FALSE(render().contains("update-card"));
  const auto floating = render(Surface::kOverlay);
  EXPECT_TRUE(floating.contains("Update ready"));
  EXPECT_TRUE(floating.contains("Click to restart"));
  EXPECT_TRUE(floating.contains("Restart now to install Yozora 0.2.2."));
  EXPECT_TRUE(floating.contains("restart-to-update"));
  EXPECT_FALSE(floating.contains("install-update"));
  EXPECT_FALSE(floating.contains("progressbar"));
  s.update = {};
  EXPECT_FALSE(render(Surface::kOverlay).contains("update-card"));
  EXPECT_TRUE(render(Surface::kOverlay).contains("build-note"));
}

TEST(WindowFrameTest, UpdateProgressFollowsSparkleStages) {
  using Stage = BrowserUpdate::Stage;
  FrameState s;
  s.metrics.width = 820;
  s.metrics.height = 620;
  s.update.version = "0.2.2";
  auto render = [&](Stage stage) {
    s.update.stage = stage;
    return base::WriteJson(
               PaintWindow(Surface::kFrame, s, WindowLayout(s.metrics)))
        .value();
  };
  // How many of the three parts are finished, and how many are under way.
  auto count = [](std::string_view view, std::string_view mark) {
    int found = 0;
    for (size_t at = view.find(mark); at != view.npos;
         at = view.find(mark, at + mark.size())) {
      ++found;
    }
    return found;
  };
  const auto available = render(Stage::kAvailable);
  EXPECT_EQ(0, count(available, "data-done"));
  EXPECT_EQ(0, count(available, "data-current"));
  EXPECT_FALSE(available.contains("data-busy"));

  EXPECT_FALSE(render(Stage::kDownloading).contains("update-size"));
  s.update.download_size = "184 MB";
  const auto downloading = render(Stage::kDownloading);
  EXPECT_TRUE(downloading.contains("Downloading…"));
  EXPECT_TRUE(downloading.contains("184 MB"));
  EXPECT_TRUE(downloading.contains("data-busy"));
  EXPECT_TRUE(downloading.contains("progressbar"));
  EXPECT_FALSE(downloading.contains("aria-valuenow"));
  EXPECT_EQ(0, count(downloading, "data-done"));
  EXPECT_EQ(1, count(downloading, "data-current"));
  EXPECT_FALSE(downloading.contains("update-cue"));

  const auto unpacking = render(Stage::kUnpacking);
  EXPECT_TRUE(unpacking.contains("Unpacking…"));
  EXPECT_FALSE(unpacking.contains("184 MB"));
  EXPECT_EQ(1, count(unpacking, "data-done"));
  EXPECT_EQ(1, count(unpacking, "data-current"));
  const auto preparing = render(Stage::kPreparing);
  EXPECT_TRUE(preparing.contains("Preparing…"));
  EXPECT_EQ(2, count(preparing, "data-done"));
  EXPECT_EQ(1, count(preparing, "data-current"));

  const auto ready = render(Stage::kReady);
  EXPECT_EQ(3, count(ready, "data-done"));
  EXPECT_EQ(0, count(ready, "data-current"));
  EXPECT_FALSE(ready.contains("data-busy"));
  EXPECT_FALSE(ready.contains("progressbar"));

  const auto installing = render(Stage::kInstalling);
  EXPECT_TRUE(installing.contains("Installing…"));
  EXPECT_TRUE(installing.contains("progressbar"));
  EXPECT_EQ(0, count(installing, "data-done"));
  EXPECT_EQ(3, count(installing, "data-current"));
  EXPECT_FALSE(installing.contains("update-cue"));
}

TEST(WindowFrameTest, UpdateCardAnswersACheck) {
  using Stage = BrowserUpdate::Stage;
  FrameState s;
  s.metrics.width = 820;
  s.metrics.height = 620;
  auto render = [&](BrowserUpdate update) {
    s.update = std::move(update);
    return base::WriteJson(
               PaintWindow(Surface::kFrame, s, WindowLayout(s.metrics)))
        .value();
  };
  const auto checking = render({.stage = Stage::kChecking});
  EXPECT_TRUE(checking.contains("Checking…"));
  EXPECT_TRUE(checking.contains("progressbar"));
  const auto current = render({.version = "0.2.2", .stage = Stage::kCurrent});
  EXPECT_TRUE(current.contains("Up to date"));
  EXPECT_TRUE(current.contains("Yozora 0.2.2"));
  EXPECT_FALSE(current.contains("progressbar"));
  EXPECT_FALSE(current.contains("update-cue"));
  const auto offline = render(
      {.stage = Stage::kFailed, .problem = "You are offline.", .can_act = true});
  EXPECT_TRUE(offline.contains("Couldn’t check"));
  EXPECT_TRUE(offline.contains("Click to try again"));
  EXPECT_TRUE(offline.contains("You are offline."));
  EXPECT_TRUE(offline.contains("check-for-update"));
  const auto failed =
      render({.version = "0.2.2", .stage = Stage::kFailed, .can_act = true});
  EXPECT_TRUE(failed.contains("Update failed"));
}

TEST(WindowFrameTest, PrivateBarShowsThePrivateSpaceBadge) {
  const WorkspaceState incognito("private");
  const auto& space = incognito.First();
  FrameState s;
  s.metrics.width = 820;
  s.metrics.height = 620;
  s.metrics.kind = WindowKind::kPrivate;
  s.current = space.id;
  s.spaces.push_back({space.id, space.name, space.icon, {}, {}});
  const auto view =
      base::WriteJson(PaintWindow(Surface::kFrame, s, WindowLayout(s.metrics)));
  ASSERT_TRUE(view);
  EXPECT_TRUE(view->contains("🕶️"));
  EXPECT_FALSE(view->contains("🌙"));
}

TEST(WindowFrameTest, KeepBothPanesMountedDuringSlide) {
  FrameState s;
  s.metrics.width = 820;
  s.metrics.height = 620;
  s.spaces = {{"first", "One", "1", {}, {}}, {"second", "Two", "2", {}, {}}};
  s.current = "first";
  const WindowLayout layout(s.metrics);
  auto render = [&]() {
    return base::WriteJson(PaintWindow(Surface::kFrame, s, layout)).value();
  };
  const auto before = render();
  s.current = "second";
  const auto after = render();
  for (const auto* html : {&before, &after}) {
    EXPECT_NE(html->find("\"key\":\"first\""), std::string::npos);
    EXPECT_NE(html->find("\"key\":\"second\""), std::string::npos);
  }
  EXPECT_NE(before.find("\"translate\":\"100% 0\""), std::string::npos);
  EXPECT_NE(after.find("\"translate\":\"-100% 0\""), std::string::npos);
}

TEST(WindowFrameTest, SendsOnlyWhatChanged) {
  FrameState s;
  s.metrics.width = 1200;
  s.metrics.height = 800;
  s.spaces = {{"home", "Home", "1", {}, {}}};
  s.current = "home";
  for (int i = 0; i < 100; ++i) {
    const auto id = base::NumberToString(i);
    s.tabs[id] = {id, "Tab " + id, "https://example.com/" + id, "example.com",
                  "data:image/png;base64," + std::string(3000, 'A')};
    s.spaces[0].tabs.push_back(id);
  }
  s.selected = "3";
  Page page(Surface::kFrame);
  EXPECT_GT(page.Paint(s), 300000u);
  EXPECT_EQ(page.Paint(s), 0u);
  s.selected = "70";
  EXPECT_LT(page.Paint(s), 2000u);
  s.tabs["50"].title = "Another title";
  EXPECT_LT(page.Paint(s), 1000u);
  auto& tabs = s.spaces[0].tabs;
  std::rotate(tabs.begin() + 10, tabs.begin() + 11, tabs.begin() + 60);
  EXPECT_LT(page.Paint(s), 1000u);
  tabs.erase(tabs.begin() + 20);
  EXPECT_LT(page.Paint(s), 1000u);
  s.accent = "#ff0000";
  EXPECT_LT(page.Paint(s), 1000u);
}

TEST(WindowFrameTest, ChangesAddUpToTheWholeFrame) {
  // Always the same walk, so that a failure can be repeated.
  std::minstd_rand random(7);
  auto below = [&](size_t n) { return static_cast<size_t>(random() % n); };
  auto coin = [&] { return below(2) == 0; };
  FrameState s;
  s.metrics.width = 1200;
  s.metrics.height = 800;
  s.spaces = {{"one", "One", "1", {}, {}},
              {"two", "Two", "2", {}, {}},
              {"three", "Three", "3", {}, {}}};
  s.current = "one";
  int last = 0;
  auto add = [&] {
    const auto id = "t" + base::NumberToString(++last);
    s.tabs[id] = {id, "Tab " + id, "https://example.com/" + id, "example.com"};
    return id;
  };
  // In and out of a list, and from place to place within it.
  auto shuffle = [&](auto& list, auto make) {
    const size_t at = below(list.size() + 1);
    switch (below(4)) {
      case 0:
      case 1:
        list.insert(list.begin() + at, make());
        break;
      case 2:
        if (at < list.size())
          list.erase(list.begin() + at);
        break;
      case 3:
        if (at < list.size())
          std::rotate(list.begin() + std::min(at, below(list.size())),
                      list.begin() + at, list.end());
        break;
    }
    if (list.size() > 12)
      list.erase(list.begin() + 3, list.begin() + 7);
  };
  auto shortcut = [&]() -> Shortcut {
    if (below(3))
      return {add(), "Saved", GURL("https://example.com/")};
    Shortcut folder{"f" + base::NumberToString(++last), "Folder", GURL()};
    folder.is_folder = true;
    folder.collapsed = coin();
    folder.children.push_back({add(), "Inside", GURL("https://example.com/")});
    return folder;
  };
  const std::vector<std::string> commands = {"", "", "new-tab", "edit-url"};
  Page pages[] = {Page(Surface::kFrame), Page(Surface::kOverlay),
                  Page(Surface::kScrim)};
  for (int step = 0; step < 1500; ++step) {
    SCOPED_TRACE(step);
    for (size_t many = below(3); many < 3; ++many) {
      auto& space = s.spaces[below(s.spaces.size())];
      switch (below(20)) {
        case 0:
        case 1:
        case 2:
          shuffle(space.tabs, add);
          break;
        case 3:
          shuffle(space.pinned, shortcut);
          break;
        case 4:
          shuffle(s.favorites, [&]() -> Shortcut {
            return {add(), "Kept", GURL("https://example.com/")};
          });
          break;
        case 5:
          s.current = space.id;
          break;
        case 6:
        case 7:
          if (!space.tabs.empty())
            s.selected = space.tabs[below(space.tabs.size())];
          break;
        case 8:
        case 9:
          if (!s.tabs.empty()) {
            auto& tab = std::next(s.tabs.begin(), below(s.tabs.size()))->second;
            tab.title = "Title " + base::NumberToString(below(9));
            tab.loading = coin();
            tab.audible = coin();
            tab.awake = coin();
            tab.icon = coin() ? "data:image/png;base64,AAAA" : "";
          }
          break;
        case 10:
          s.hovered = coin() ? "example.com/" + base::NumberToString(step) : "";
          break;
        case 11:
          s.metrics.compact = coin();
          s.metrics.floating = coin();
          s.metrics.sidebar = 169 + static_cast<int>(below(300));
          break;
        case 12:
          s.command = commands[below(commands.size())];
          s.metrics.modal = !s.command.empty();
          break;
        case 13:
        case 14:
          s.query = std::string(below(4), 'q');
          shuffle(s.suggestions, [&]() -> Suggestion {
            const auto id = "s" + base::NumberToString(++last);
            return {id, coin() ? "history" : "tab", "Row " + id, "Detail", ""};
          });
          break;
        case 15:
          shuffle(s.notices, [&] {
            return FrameNotice(++last, "Something", "Allow", "Block", "",
                               coin());
          });
          s.metrics.notices = static_cast<int>(s.notices.size());
          break;
        case 16:
          s.toast = coin() ? "Said something" : "";
          s.metrics.toast = !s.toast.empty();
          s.toast_id = step;
          break;
        case 17:
          s.downloads = coin();
          s.download_progress = coin() ? 0.5 : -1;
          s.media = coin() ? s.selected : "";
          break;
        case 18:
          s.metrics.find = coin();
          s.find_text = std::string(below(3), 'f');
          s.matches = static_cast<int>(below(5));
          break;
        case 19:
          s.theme.Set("opacity", static_cast<double>(below(10)) / 10);
          s.editing = coin() ? s.selected : "";
          break;
      }
    }
    for (auto& page : pages)
      page.Paint(s);
    if (HasFailure())
      return;
  }
}

TEST(WindowFrameTest, DeepestFoldersCanBeWritten) {
  FrameState s;
  s.metrics.width = 1200;
  s.metrics.height = 800;
  s.spaces = {{"home", "Home", "1", {}, {}}};
  s.current = "home";
  // As deep as Workspace lets folders be put into each other.
  std::vector<Shortcut>* inside = &s.spaces[0].pinned;
  for (int depth = 0; depth <= 13; ++depth) {
    Shortcut folder{"f" + base::NumberToString(depth), "Folder", GURL()};
    folder.is_folder = true;
    inside->push_back(std::move(folder));
    inside = &inside->back().children;
  }
  Page page(Surface::kFrame);
  EXPECT_GT(page.Paint(s), 0u);
  inside->push_back({"t", "Tab", GURL("https://example.com/")});
  s.tabs["t"] = {"t", "Tab", "https://example.com/", "example.com"};
  EXPECT_GT(page.Paint(s), 0u);
  s.tabs["t"].title = "Changed";
  EXPECT_GT(page.Paint(s), 0u);
}
}  // namespace
}  // namespace yozora
