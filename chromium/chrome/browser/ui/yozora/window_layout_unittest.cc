// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/window_frame.h"

#include <optional>
#include <utility>

#include "base/json/json_writer.h"
#include "testing/gtest/include/gtest/gtest.h"

namespace yozora {
namespace {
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
  EXPECT_TRUE(dock.hidden.IsEmpty());
  m.compact = true;
  WindowLayout away(m);
  EXPECT_EQ(away.content.ToString(), gfx::Rect(8, 8, 1184, 784).ToString());
  EXPECT_TRUE(away.floating.IsEmpty());
  m.floating = true;
  WindowLayout hover(m);
  EXPECT_EQ(hover.floating.ToString(), gfx::Rect(6, 6, 230, 788).ToString());
  // Its place is known before it comes in.
  EXPECT_EQ(away.hidden.ToString(), hover.floating.ToString());
  EXPECT_EQ(hover.hidden.ToString(), hover.floating.ToString());
  EXPECT_EQ(hover.overlay.ToString(), gfx::Rect(0, 0, 260, 800).ToString());
  m.page_fullscreen = true;
  WindowLayout full(m);
  EXPECT_TRUE(full.overlay.IsEmpty());
  EXPECT_TRUE(full.dock.IsEmpty());
  EXPECT_TRUE(full.hidden.IsEmpty());
  EXPECT_EQ(full.content.ToString(), gfx::Rect(1200, 800).ToString());
  EXPECT_EQ(full.radius, 0);
}
TEST(WindowLayoutTest, SidebarOnTheRight) {
  WindowMetrics m;
  m.width = 1200;
  m.height = 800;
  m.sidebar_right = true;
  m.find = true;
  WindowLayout dock(m);
  EXPECT_TRUE(dock.right);
  EXPECT_EQ(dock.dock.ToString(), gfx::Rect(970, 0, 230, 800).ToString());
  EXPECT_EQ(dock.content.ToString(), gfx::Rect(8, 8, 962, 784).ToString());
  EXPECT_EQ(dock.find.ToString(), gfx::Rect(586, 20, 372, 44).ToString());
  m.compact = m.floating = m.toast = true;
  WindowLayout hover(m);
  EXPECT_EQ(hover.content.ToString(), gfx::Rect(8, 8, 1184, 784).ToString());
  EXPECT_EQ(hover.floating.ToString(), gfx::Rect(964, 6, 230, 788).ToString());
  EXPECT_EQ(hover.hidden.ToString(), hover.floating.ToString());
  // The sidebar comes in over the page where these would be otherwise.
  EXPECT_FALSE(hover.find.Intersects(hover.floating));
  EXPECT_FALSE(hover.toasts.Intersects(hover.floating));
  m.find = m.toast = false;
  EXPECT_EQ(WindowLayout(m).overlay.ToString(),
            gfx::Rect(940, 0, 260, 800).ToString());
  // Windows without a sidebar stay as they are.
  m = {.width = 520, .height = 600, .kind = WindowKind::kLittle};
  const WindowLayout left(m);
  m.sidebar_right = true;
  const WindowLayout little(m);
  EXPECT_FALSE(little.right);
  m.compact = true;
  EXPECT_TRUE(WindowLayout(m).hidden.IsEmpty());
  EXPECT_EQ(little.content.ToString(), left.content.ToString());
  EXPECT_EQ(little.field.ToString(), left.field.ToString());
}
TEST(WindowLayoutTest, TabLayoutsHaveNames) {
  for (const TabLayout layout : kTabLayouts) {
    EXPECT_EQ(layout, TabLayoutNamed(NameOf(layout)));
  }
  EXPECT_EQ(std::nullopt, TabLayoutNamed("diagonal"));
  EXPECT_EQ(std::nullopt, TabLayoutNamed(""));
}

TEST(WindowLayoutTest, RowsOfTabsReplaceTheSidebar) {
  WindowMetrics m;
  m.width = 1200;
  m.height = 800;
  // Saved sidebar settings have no effect in a horizontal tab layout.
  m.sidebar_right = m.compact = m.floating = true;
  const std::pair<TabLayout, int> rows[] = {{TabLayout::kCompact, 40},
                                            {TabLayout::kDynamic, 40},
                                            {TabLayout::kClassic, 74}};
  for (const auto& [tabs, height] : rows) {
    SCOPED_TRACE(NameOf(tabs));
    m.tabs = tabs;
    const WindowLayout layout(m);
    EXPECT_TRUE(layout.bars);
    EXPECT_FALSE(layout.right);
    EXPECT_TRUE(layout.dock.IsEmpty());
    EXPECT_TRUE(layout.hidden.IsEmpty());
    EXPECT_TRUE(layout.floating.IsEmpty());
    EXPECT_TRUE(layout.overlay.IsEmpty());
    EXPECT_TRUE(layout.field.IsEmpty());
    EXPECT_EQ(height, layout.top_bar);
    EXPECT_EQ(gfx::Rect(8, height, 1184, 800 - height - 8).ToString(),
              layout.content.ToString());
  }
  m.tabs = TabLayout::kDynamic;
  m.tab_row = true;
  EXPECT_EQ(74, WindowLayout(m).top_bar);
  m.page_fullscreen = true;
  EXPECT_EQ(0, WindowLayout(m).top_bar);
  EXPECT_EQ(gfx::Rect(1200, 800).ToString(),
            WindowLayout(m).content.ToString());
  m.page_fullscreen = false;
  // The setting has no effect in private and little windows.
  m.kind = WindowKind::kPrivate;
  EXPECT_FALSE(WindowLayout(m).bars);
  EXPECT_EQ(74, WindowLayout(m).top_bar);
  EXPECT_FALSE(WindowLayout(m).field.IsEmpty());
  m.kind = WindowKind::kLittle;
  EXPECT_FALSE(WindowLayout(m).bars);
  EXPECT_EQ(40, WindowLayout(m).top_bar);
}

TEST(WindowLayoutTest, LibraryNoticeIsBelowTheLibraryButtonInRowsOfTabs) {
  WindowMetrics m;
  m.width = 1200;
  m.height = 800;
  m.tabs = TabLayout::kClassic;
  m.news = true;
  const gfx::Rect corner(1200 - 8 - 12 - 214, 74 + 12, 214, 63);
  EXPECT_EQ(corner.ToString(), WindowLayout(m).news.ToString());
  // The overlay does not cover the page below the notice, even with a toast.
  m.toast = true;
  EXPECT_EQ(corner.ToString(), WindowLayout(m).news.ToString());
  EXPECT_EQ(gfx::Rect(740, corner.bottom() + 10, 440, 48).ToString(),
            WindowLayout(m).toasts.ToString());
  EXPECT_LT(WindowLayout(m).overlay.bottom(), 260);
  m.toast = false;
  m.find = true;
  const WindowLayout finding(m);
  EXPECT_EQ(finding.find.bottom() + 10, finding.news.y());
  EXPECT_EQ(finding.find.right(), finding.news.right());
  m.page_fullscreen = true;
  EXPECT_TRUE(WindowLayout(m).news.IsEmpty());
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

class OverlayKeyboardTest : public testing::Test {
 protected:
  using Turn = OverlayKeyboard::Turn;
  OverlayKeyboardTest() {
    s.metrics.width = 1200;
    s.metrics.height = 800;
  }
  Turn Paint(bool held) {
    return keyboard.Next(s, WindowLayout(s.metrics), held);
  }
  void Find() {
    s.metrics.find = true;
    ++s.find_focus;
  }
  void OpenBar() {
    s.command = "new-tab";
    ++s.edit_id;
    s.metrics.modal = true;
  }
  void CloseBar() {
    s.command.clear();
    s.metrics.modal = false;
  }
  FrameState s;
  OverlayKeyboard keyboard;
};

TEST_F(OverlayKeyboardTest, OpeningTakesItOnceAndClosingGivesItBack) {
  EXPECT_EQ(Turn::kNone, Paint(false));
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  s.query = "moon";
  EXPECT_EQ(Turn::kNone, Paint(true));
  // The question whether to quit can come up over the bar.
  s.quitting = true;
  EXPECT_EQ(Turn::kOverlay, Paint(true));
  s.quitting = false;
  EXPECT_EQ(Turn::kOverlay, Paint(true));
  CloseBar();
  EXPECT_EQ(Turn::kPage, Paint(true));
  EXPECT_EQ(Turn::kNone, Paint(false));
  EXPECT_FALSE(keyboard.Reset());
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  EXPECT_TRUE(keyboard.Reset());
  EXPECT_EQ(Turn::kOverlay, Paint(false));
}

TEST_F(OverlayKeyboardTest, FindBarLeavesItWithThePageUntilAskedForAgain) {
  Find();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  // The user goes on typing in the page while results arrive.
  s.find_text = "moon";
  s.matches = 3;
  EXPECT_EQ(Turn::kNone, Paint(false));
  s.metrics.toast = true;
  EXPECT_EQ(Turn::kNone, Paint(false));
  Find();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  s.metrics.find = false;
  EXPECT_EQ(Turn::kPage, Paint(true));
}

TEST_F(OverlayKeyboardTest, WhatOpensOverTheFindBarReturnsItToWhoHadIt) {
  Find();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(true));
  CloseBar();
  EXPECT_EQ(Turn::kPage, Paint(true));
  // Asking for the find bar can be what closes the other.
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  CloseBar();
  Find();
  EXPECT_EQ(Turn::kOverlay, Paint(true));
  EXPECT_EQ(Turn::kNone, Paint(true));
  // Not to the page if the user was in the find bar, or went there since.
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(true));
  CloseBar();
  EXPECT_EQ(Turn::kNone, Paint(true));
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  Find();
  EXPECT_EQ(Turn::kOverlay, Paint(true));
  CloseBar();
  EXPECT_EQ(Turn::kNone, Paint(true));
  // Nor while a new folder waits for its name in the sidebar.
  OpenBar();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  CloseBar();
  s.editing = "folder";
  EXPECT_EQ(Turn::kNone, Paint(true));
}

TEST_F(OverlayKeyboardTest, RenameTakesItWhereTheSidebarFloats) {
  s.editing = "folder";
  EXPECT_EQ(Turn::kNone, Paint(false));
  s.metrics.compact = true;
  EXPECT_EQ(Turn::kNone, Paint(false));
  s.metrics.floating = true;
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  s.editing.clear();
  EXPECT_EQ(Turn::kPage, Paint(true));
  Find();
  EXPECT_EQ(Turn::kOverlay, Paint(false));
  s.editing = "folder";
  EXPECT_EQ(Turn::kOverlay, Paint(false));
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
  const auto offline = render({.stage = Stage::kFailed,
                               .problem = "You are offline.",
                               .can_act = true});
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

TEST(WindowFrameTest, SidebarIsDrawnOnTheChosenSide) {
  FrameState s;
  s.metrics.width = 1200;
  s.metrics.height = 800;
  auto render = [&](Surface surface) {
    return base::WriteJson(PaintWindow(surface, s, WindowLayout(s.metrics)))
        .value();
  };
  EXPECT_FALSE(render(Surface::kFrame).contains("data-right"));
  EXPECT_TRUE(render(Surface::kFrame).contains("PanelLeft"));
  s.metrics.sidebar_right = true;
  EXPECT_TRUE(render(Surface::kFrame).contains("data-right"));
  EXPECT_TRUE(render(Surface::kFrame).contains("PanelRight"));
  EXPECT_TRUE(render(Surface::kFrame).contains("\"right\":\"224px\""));
  s.metrics.compact = s.metrics.floating = true;
  // The sidebar is 14 points in from the zone that keeps it open.
  const auto floating = render(Surface::kOverlay);
  EXPECT_TRUE(floating.contains("\"left\":\"950px\""));
  EXPECT_TRUE(floating.contains("\"left\":\"14px\""));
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

TEST(WindowFrameTest, ClearTooltipSaysWhetherTheCurrentTabStays) {
  FrameState s;
  s.metrics.width = 820;
  s.metrics.height = 620;
  s.spaces = {{"first", "One", "1", {}, {}}};
  s.current = "first";
  const WindowLayout layout(s.metrics);
  auto says = [&](std::string_view text) {
    return base::WriteJson(PaintWindow(Surface::kFrame, s, layout))
        ->contains(text);
  };
  s.spaces.front().tabs = {"a", "b"};
  s.selected = "a";
  EXPECT_TRUE(says("Close other unpinned tabs"));
  s.spaces.front().tabs = {"a"};
  EXPECT_TRUE(says("Close all unpinned tabs"));
  s.spaces.front().tabs = {"a", "b"};
  s.selected = "pin";
  EXPECT_TRUE(says("Close all unpinned tabs"));
}

std::string Painted(Surface surface, const FrameState& state) {
  return base::WriteJson(
             PaintWindow(surface, state, WindowLayout(state.metrics)))
      .value_or("");
}

FrameState WithLibrary() {
  FrameState s;
  s.metrics.width = 1200;
  s.metrics.height = 800;
  s.downloads = true;
  return s;
}

TEST(WindowLayoutTest, LibraryButtonShowsUnseenItems) {
  auto s = WithLibrary();
  auto painted = Painted(Surface::kFrame, s);
  EXPECT_TRUE(painted.contains("library-button"));
  EXPECT_FALSE(painted.contains("library-dot"));
  EXPECT_FALSE(painted.contains("downloads-ring"));
  s.unseen = 2;
  painted = Painted(Surface::kFrame, s);
  EXPECT_TRUE(painted.contains("library-dot"));
  EXPECT_TRUE(painted.contains("Library, 2 new"));
  s.download_progress = 0.64;
  painted = Painted(Surface::kFrame, s);
  EXPECT_TRUE(painted.contains("downloads-ring"));
  EXPECT_TRUE(painted.contains("library-dot"));
  EXPECT_TRUE(painted.contains("Library, 64% downloaded"));
  // The dot appears once the notice is gone.
  s.news = {{.id = "a.pdf", .name = "a.pdf"}};
  EXPECT_FALSE(Painted(Surface::kFrame, s).contains("library-dot"));
  // A private window has no Library.
  s.news.clear();
  s.metrics.kind = WindowKind::kPrivate;
  painted = Painted(Surface::kFrame, s);
  EXPECT_TRUE(painted.contains("downloads-button"));
  EXPECT_FALSE(painted.contains("library"));
}

TEST(WindowLayoutTest, LibraryNoticeShowsTheStateOfADownload) {
  using Kind = LibraryNews::Kind;
  auto s = WithLibrary();
  EXPECT_FALSE(Painted(Surface::kFrame, s).contains("library-news"));
  s.news = {{.id = "a.tar.gz", .name = "a.tar.gz", .place = "Notes"}};
  const auto told = [&](Kind kind) {
    s.news.front().kind = kind;
    return Painted(Surface::kFrame, s);
  };
  auto painted = told(Kind::kDownload);
  EXPECT_TRUE(painted.contains("Added to Library"));
  EXPECT_TRUE(painted.contains("Open in the Library"));
  EXPECT_TRUE(painted.contains("library-show"));
  EXPECT_TRUE(painted.contains("\"Arrived\""));
  EXPECT_TRUE(painted.contains("library-news-pointer"));
  // The file extension is a separate element, which is never truncated.
  EXPECT_TRUE(painted.contains("\"a.tar\""));
  EXPECT_TRUE(painted.contains("\".gz\""));
  painted = told(Kind::kStarted);
  EXPECT_TRUE(painted.contains("Downloading…"));
  EXPECT_TRUE(painted.contains("\"Arrived\""));
  EXPECT_FALSE(painted.contains("library-show"));
  painted = told(Kind::kCapture);
  EXPECT_TRUE(painted.contains("Added to “Notes”"));
  EXPECT_TRUE(painted.contains("\"a.tar.gz\""));
  EXPECT_FALSE(painted.contains("\"Arrived\""));
  EXPECT_FALSE(painted.contains("library-show"));
  painted = told(Kind::kBlocked);
  EXPECT_TRUE(painted.contains("Blocked. Click to review"));
  EXPECT_FALSE(painted.contains("\"Arrived\""));
  EXPECT_FALSE(painted.contains("library-show"));
  EXPECT_FALSE(told(Kind::kFailed).contains("Click to try again"));
  s.news.front().can_retry = true;
  EXPECT_TRUE(told(Kind::kFailed).contains("Failed. Click to try again"));

  // With several files, the notice shows the pictures of the newest two.
  s.news = {{.id = "a", .name = "a", .picture = "data:a"},
            {.id = "b", .name = "b", .picture = "data:b"},
            {.id = "c", .name = "c", .picture = "data:c"}};
  painted = Painted(Surface::kFrame, s);
  EXPECT_TRUE(painted.contains("3 files"));
  EXPECT_FALSE(painted.contains("data:a"));
  EXPECT_TRUE(painted.contains("data:b"));
  EXPECT_TRUE(painted.contains("data:c"));
  EXPECT_FALSE(painted.contains("data-leaving"));
  s.news_leaving = true;
  EXPECT_TRUE(Painted(Surface::kFrame, s).contains("data-leaving"));
}

TEST(WindowLayoutTest, LibraryNoticeFloatsWhileTheSidebarIsHidden) {
  auto s = WithLibrary();
  s.news = {{.id = "a.pdf", .name = "a.pdf"}};
  auto& m = s.metrics;
  m.news = true;
  EXPECT_TRUE(WindowLayout(m).news.IsEmpty());
  EXPECT_FALSE(Painted(Surface::kOverlay, s).contains("library-news"));
  m.compact = true;
  const WindowLayout left(m);
  EXPECT_EQ(left.news.ToString(), gfx::Rect(20, 717, 214, 63).ToString());
  EXPECT_TRUE(left.overlay.Contains(left.news));
  const auto painted = Painted(Surface::kOverlay, s);
  EXPECT_TRUE(painted.contains("library-news"));
  EXPECT_FALSE(painted.contains("library-news-pointer"));
  EXPECT_FALSE(painted.contains("data-below"));
  // The notice is docked in the floating sidebar while that is open.
  m.floating = true;
  EXPECT_TRUE(WindowLayout(m).news.IsEmpty());
  EXPECT_TRUE(Painted(Surface::kOverlay, s).contains("library-news-pointer"));
  m.floating = false;
  m.sidebar_right = true;
  EXPECT_EQ(WindowLayout(m).news.ToString(),
            gfx::Rect(966, 717, 214, 63).ToString());
  m.sidebar_right = false;

  // The overlay is a single rectangle that blocks clicks on the page.
  m.find = true;
  const WindowLayout searching(m);
  EXPECT_EQ(searching.news.ToString(), gfx::Rect(966, 74, 214, 63).ToString());
  EXPECT_TRUE(Painted(Surface::kOverlay, s).contains("data-below"));
  EXPECT_LT(searching.overlay.height(), 200);
  m.toast = true;
  const WindowLayout busy(m);
  EXPECT_GE(busy.news.y(), busy.toasts.bottom());
  EXPECT_LT(busy.overlay.height(), 260);
  m.find = false;
  m.width = 500;
  const WindowLayout narrow(m);
  EXPECT_FALSE(narrow.news.Intersects(narrow.toasts));
  m.toast = false;
  m.page_fullscreen = true;
  EXPECT_TRUE(WindowLayout(m).news.IsEmpty());
}
}  // namespace
}  // namespace yozora
