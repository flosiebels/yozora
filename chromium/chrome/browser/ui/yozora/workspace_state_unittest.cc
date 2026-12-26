// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/workspace_state.h"

#include "testing/gtest/include/gtest/gtest.h"

namespace yozora {
namespace {

constexpr char kSaved[] = R"({
  "version":2,
  "spaces":[
    {"id":"p","name":"Home","icon":"🌙","pinned":["f_a"],
     "theme":{"colors":["#eacffe"],"opacity":0.5,"grain":0.2}},
    {"id":"w","name":"Work","icon":"💼","pinned":[]},
    {"id":"o","name":"Other","profile":"Profile 1","pinned":[]}
  ],
  "unknown":23,
  "favorites":["t_star"],
  "favoritesOf":{"Profile 1":["t_other"]},
  "tabs":{
    "t_pin":{"placement":"pinned","home":{"title":"Inbox","url":"https://mail.example/"}},
    "t_star":{"placement":"favorite","home":{"title":null,"pageTitle":"Read","url":"https://read.example/"}},
    "t_other":{"placement":"favorite","home":{"url":"https://example.net/"}}
  },
  "folders":[
    {"id":"f_a","spaceId":"p","name":"Projects","children":["f_b"]},
    {"id":"f_b","spaceId":"p","name":"Resources","children":["t_pin","f_a"]}
  ],
  "settings":{"archiveAfterHours":24,"linkRoutes":[
    {"pattern":"example.com","spaceId":"p"},
    {"pattern":"example.com/a","spaceId":"w"},
    {"pattern":"localhost:8080","spaceId":"o"}
  ]}
})";

TEST(WorkspaceStateTest, PausedMediaAndDismissedPlayersFollowTheirOwnTabs) {
  TabPlayback media;
  const GURL page("https://example.com/song");
  const auto now = base::TimeTicks() + base::Seconds(100);
  media.Observe(page, false, now);
  EXPECT_FALSE(media.visible());
  media.Observe(page, true, now);
  EXPECT_TRUE(media.playing());
  media.Toggle(now);
  media.Observe(page, true, now + base::Seconds(1));
  EXPECT_TRUE(media.visible());
  EXPECT_FALSE(media.playing());
  media.Observe(GURL("https://example.com/song#chorus"), false,
                now + base::Seconds(4));
  EXPECT_TRUE(media.visible());
  media.Toggle(now + base::Seconds(5));
  EXPECT_TRUE(media.playing());
  media.Observe(page, true, now + base::Seconds(9));
  media.Dismiss();
  media.Observe(page, true, now + base::Seconds(10));
  EXPECT_FALSE(media.visible());
  media.Observe(page, false, now + base::Seconds(11));
  media.Observe(page, true, now + base::Seconds(12));
  EXPECT_TRUE(media.playing());
  media.Observe(page, false, now + base::Seconds(13));
  EXPECT_TRUE(media.visible());
  EXPECT_FALSE(media.playing());
  media.Observe(GURL("https://example.com/other"), false,
                now + base::Seconds(14));
  EXPECT_FALSE(media.visible());
}

TEST(WorkspaceStateTest, SidebarFollowsPaneOrderAfterSplitOrRestore) {
  std::vector<std::string> ids{"recent", "second", "other", "first", "end"};
  EXPECT_TRUE(OrderAdjacent(ids, "first", "second"));
  EXPECT_EQ(ids, (std::vector<std::string>{"recent", "other", "first", "second",
                                           "end"}));
  EXPECT_FALSE(OrderAdjacent(ids, "first", "second"));
  EXPECT_TRUE(OrderAdjacent(ids, "recent", "end"));
  EXPECT_EQ(ids, (std::vector<std::string>{"recent", "end", "other", "first",
                                           "second"}));
  EXPECT_FALSE(OrderAdjacent(ids, "first", "missing"));
  EXPECT_FALSE(OrderAdjacent(ids, "first", "first"));
  EXPECT_TRUE(OrderAdjacent(ids, "second", "first"));
  EXPECT_EQ(ids, (std::vector<std::string>{"recent", "end", "other", "second",
                                           "first"}));
}

TEST(WorkspaceStateTest, NameOfAThemeSaysWhetherItIsDark) {
  EXPECT_EQ(ThemeMode::kSystem, ModeOf("system"));
  EXPECT_EQ(ThemeMode::kSystem, ModeOf("system-blue"));
  EXPECT_EQ(ThemeMode::kLight, ModeOf("light"));
  EXPECT_EQ(ThemeMode::kLight, ModeOf("light-pink"));
  EXPECT_EQ(ThemeMode::kDark, ModeOf("dark"));
  EXPECT_EQ(ThemeMode::kDark, ModeOf("dark-blue"));
  for (const char* name : {"", "lightning", "darkness", "blue", "Dark",
                           "private", "systems", "#152547"}) {
    EXPECT_FALSE(ModeOf(name)) << name;
  }
}

TEST(WorkspaceStateTest, OneThemeForAllSpacesAndProfiles) {
  WorkspaceState state("default");
  state.Load(kSaved);
  EXPECT_EQ("", state.Theme());
  EXPECT_TRUE(state.SetTheme("dark-blue"));
  EXPECT_FALSE(state.SetTheme("blue"));
  EXPECT_FALSE(state.SetTheme("private"));
  EXPECT_FALSE(state.SetTheme("light-" + std::string(40, 'x')));
  EXPECT_EQ("dark-blue", state.Theme());
  const auto saved = state.Serialize();
  ASSERT_TRUE(saved);
  WorkspaceState other("Profile 1");
  other.Load(*saved);
  EXPECT_EQ("dark-blue", other.Theme());
  // The colours a space had before there were themes stay in the file, unused.
  const auto& space = other.data().FindList("spaces")->front().GetDict();
  EXPECT_TRUE(space.FindListByDottedPath("theme.colors"));
  // A theme from a newer version keeps its mode. Anything else is ignored.
  state.data().EnsureDict("settings")->Set("theme", "light-coral");
  EXPECT_EQ("light-coral", state.Theme());
  state.data().EnsureDict("settings")->Set("theme", "coral");
  EXPECT_EQ("", state.Theme());
  state.data().EnsureDict("settings")->Set("theme", 7);
  EXPECT_EQ("", state.Theme());
  // An unreadable document is never written over, not for a theme either.
  state.Load(R"({"version":3,"spaces":[]})");
  EXPECT_FALSE(state.SetTheme("dark"));
}

TEST(WorkspaceStateTest, SidebarIsOnTheLeftUntilMoved) {
  WorkspaceState state("default");
  state.Load(kSaved);
  EXPECT_FALSE(state.SidebarRight());
  EXPECT_TRUE(state.SetSidebarRight(true));
  const auto saved = state.Serialize();
  ASSERT_TRUE(saved);
  WorkspaceState other("Profile 1");
  other.Load(*saved);
  EXPECT_TRUE(other.SidebarRight());
  EXPECT_TRUE(other.SetSidebarRight(false));
  EXPECT_FALSE(other.SidebarRight());
  state.data().EnsureDict("settings")->Set("sidebarRight", "yes");
  EXPECT_FALSE(state.SidebarRight());
  // An unreadable document is never written over.
  state.Load(R"({"version":3,"spaces":[]})");
  EXPECT_FALSE(state.SetSidebarRight(true));
}

TEST(WorkspaceStateTest, TabsAreVerticalUntilAnotherLayoutIsChosen) {
  WorkspaceState state("default");
  state.Load(kSaved);
  EXPECT_EQ(TabLayout::kVertical, state.Layout());
  for (const TabLayout layout : kTabLayouts) {
    EXPECT_TRUE(state.SetLayout(layout));
    const auto saved = state.Serialize();
    ASSERT_TRUE(saved);
    WorkspaceState other("Profile 1");
    other.Load(*saved);
    EXPECT_EQ(layout, other.Layout());
  }
  // Unknown names, as from a later version, and invalid types.
  state.data().EnsureDict("settings")->Set("tabLayout", "diagonal");
  EXPECT_EQ(TabLayout::kVertical, state.Layout());
  state.data().EnsureDict("settings")->Set("tabLayout", 3);
  EXPECT_EQ(TabLayout::kVertical, state.Layout());
  // Saved data that cannot be read is never overwritten.
  state.Load(R"({"version":3,"spaces":[]})");
  EXPECT_FALSE(state.SetLayout(TabLayout::kClassic));
}

TEST(WorkspaceStateTest, ChangingAnotherSpaceLeavesProfilesAndTabsAlone) {
  WorkspaceState state("default");
  state.Load(kSaved);
  const auto shortcuts = state.data().FindDict("tabs")->Clone();
  EXPECT_FALSE(state.Owns("o"));
  ASSERT_TRUE(state.SetIcon("o", "⭐️"));
  ASSERT_TRUE(state.Rename("o", "Studio"));
  ASSERT_TRUE(state.Find("o"));
  EXPECT_EQ("Studio", state.Find("o")->name);
  EXPECT_EQ("⭐️", state.Find("o")->icon);
  EXPECT_FALSE(state.Owns("o"));
  EXPECT_FALSE(state.Rename("t_other", "No"));
  EXPECT_FALSE(state.SetIcon("unknown", "⭐️"));
  EXPECT_FALSE(state.SetIcon("o", ""));
  EXPECT_EQ(shortcuts, *state.data().FindDict("tabs"));
  WorkspaceState incognito("private");
  const auto id = incognito.First().id;
  EXPECT_FALSE(incognito.SetIcon(id, "⭐️"));
  EXPECT_FALSE(incognito.Rename(id, "Other"));
}

TEST(WorkspaceStateTest, DragPreservesOrderNameAndOriginalHome) {
  WorkspaceState state("default");
  state.Load(kSaved);
  EXPECT_TRUE(state.Rename("t_pin", "  My Inbox  "));
  ASSERT_TRUE(state.SaveShortcut("t_pin", GURL("https://elsewhere.org"),
                                 "Elsewhere", "p", true, {}, 0));
  auto favorites = state.Favorites();
  ASSERT_EQ(favorites.size(), 2u);
  EXPECT_EQ(favorites.front().title, "My Inbox");
  EXPECT_EQ(favorites.front().url, GURL("https://mail.example/"));
  EXPECT_FALSE(state.Rename("t_other", "Cross-profile"));
  EXPECT_FALSE(state.SaveShortcut("t_other", GURL("https://foo.org"), "Other",
                                  "p", true));
  state.RemoveShortcut("t_other");
  ASSERT_TRUE(state.data().FindDict("tabs")->FindDict("t_other"));
  EXPECT_FALSE(state.MoveFolder("f_a", "p", "f_b", 0));
}

TEST(WorkspaceStateTest, DragMovesNestedFoldersAndUngroupKeepsChildren) {
  WorkspaceState state("default");
  state.Load("");
  std::string here = state.First().id;
  auto away = state.Add("Second");
  auto box = state.AddFolder(here, "Parent");
  auto nested = state.AddFolder(here, "Nested");
  ASSERT_TRUE(state.SaveShortcut("t_a", GURL("https://example.org/"), "A", here,
                                 false, nested));
  ASSERT_TRUE(state.MoveFolder(nested, here, box, 0));
  EXPECT_FALSE(state.MoveFolder(box, here, nested, 0));
  ASSERT_TRUE(state.MoveFolder(box, away, {}, 0));
  EXPECT_TRUE(state.Pinned(here).empty());
  EXPECT_EQ(state.SpaceForShortcut("t_a"), away);
  EXPECT_TRUE(state.Collapse(box));
  EXPECT_TRUE(state.Pinned(away).front().collapsed);
  ASSERT_TRUE(state.Ungroup(nested));
  ASSERT_TRUE(state.Ungroup(box));
  ASSERT_EQ(state.Pinned(away).size(), 1u);
  EXPECT_EQ(state.Pinned(away).front().id, "t_a");
}

TEST(WorkspaceStateTest, MovingLastSpaceKeepsTheSourceProfileUsable) {
  WorkspaceState state("default");
  state.Load("");
  const auto id = state.First().id;
  const auto changed = state.AfterSpaceChange(id, "Profile 2");
  ASSERT_TRUE(changed);
  EXPECT_EQ(id, state.First().id);
  state.Load(*changed);
  EXPECT_NE(state.First().id, id);
  EXPECT_EQ(state.First().profile, "default");
  WorkspaceState target("Profile 2");
  target.Load(*changed);
  EXPECT_EQ(target.First().id, id);
  EXPECT_EQ(target.spaces().size(), 1u);
}
TEST(WorkspaceStateTest, FindsTheNearestSurvivingSpace) {
  WorkspaceState state("default");
  state.Load(kSaved);
  EXPECT_EQ(state.Neighbour("p", true)->id, "w");
  EXPECT_EQ(state.Neighbour("w", true)->id, "p");
  EXPECT_EQ(state.Neighbour("w", false)->id, "o");
  EXPECT_FALSE(state.Neighbour("o", true));
  EXPECT_EQ(state.Neighbour("o", false)->id, "w");
  EXPECT_FALSE(state.Neighbour("unknown", false));
}

TEST(WorkspaceStateTest, ReassignsPinsWithoutMovingLiveTabsOrFavorites) {
  WorkspaceState state("default");
  state.Load(kSaved);
  const auto changed = state.AfterSpaceChange("p", "Profile 1");
  ASSERT_TRUE(changed);
  WorkspaceState target("Profile 1");
  target.Load(*changed);
  EXPECT_TRUE(target.Owns("p"));
  EXPECT_EQ(target.Pinned("p").front().children.front().children.front().id,
            "t_pin");
  EXPECT_EQ(target.Favorites().front().id, "t_other");
  state.Load(*changed);
  EXPECT_FALSE(state.Owns("p"));
  EXPECT_EQ(state.Favorites().front().id, "t_star");
  EXPECT_TRUE(state.Pinned("p").empty());
  const auto moved_back = state.AfterSpaceChange("p", "default");
  ASSERT_TRUE(moved_back);
  state.Load(*moved_back);
  EXPECT_TRUE(state.Owns("p"));
  EXPECT_EQ(state.Pinned("p").size(), 1u);
}

TEST(WorkspaceStateTest, DeletionKeepsPinsStillReferencedElsewhere) {
  WorkspaceState state("default");
  state.Load(kSaved);
  (*state.data().FindList("spaces"))[1].GetDict().EnsureList("pinned")->Append(
      "t_pin");
  const auto changed = state.AfterSpaceChange("p", std::nullopt);
  ASSERT_TRUE(changed);
  state.Load(*changed);
  const auto kept = state.Pinned("w");
  ASSERT_EQ(kept.size(), 1u);
  EXPECT_EQ(kept.front().id, "t_pin");
  EXPECT_EQ(kept.front().title, "Inbox");
  EXPECT_EQ(state.Favorites().front().id, "t_star");
  EXPECT_FALSE(state.Find("p"));
  EXPECT_EQ(state.First().id, "w");
}

TEST(WorkspaceStateTest, RejectsInvalidAndDestructiveSpaceEdits) {
  WorkspaceState state("default");
  state.Load("");
  const auto id = state.First().id;
  EXPECT_FALSE(state.AfterSpaceChange(id, std::nullopt));
  EXPECT_FALSE(state.AfterSpaceChange("missing", "Profile 2"));
  EXPECT_FALSE(state.AfterSpaceChange(id, "default"));
  EXPECT_FALSE(state.AfterSpaceChange(id, "private"));
  EXPECT_FALSE(state.AfterSpaceChange(id, ""));
  state.Load(R"({"version":3,"spaces":[]})");
  EXPECT_FALSE(state.AfterSpaceChange(state.First().id, "Profile 2"));
  WorkspaceState private_state("private");
  private_state.Load(kSaved);
  EXPECT_FALSE(private_state.AfterSpaceChange("p", std::nullopt));
}

TEST(WorkspaceStateTest, KeepsOlderSpacesAndUnknownFields) {
  WorkspaceState state("default");
  state.Load(R"({"version":1,"spaces":[{"id":"a","name":"Old"}]})");
  EXPECT_EQ("a", state.First().id);
  state.Load(kSaved);
  EXPECT_EQ("p", state.SpaceForShortcut("t_pin"));
  auto pins = state.Pinned("p");
  ASSERT_EQ(1u, pins.size());
  ASSERT_EQ(1u, pins.front().children.size());
  const auto& nested = pins.front().children[0].children;
  ASSERT_EQ(1u, nested.size());
  EXPECT_EQ("Inbox", nested.front().title);
  EXPECT_EQ("Read", state.Favorites().at(0).title);
  auto removed = state.AfterSpaceChange("p", std::nullopt);
  ASSERT_TRUE(removed);
  state.Load(*removed);
  EXPECT_TRUE(state.SpaceForShortcut("t_pin").empty());
  EXPECT_TRUE(state.Pinned("w").empty());
  EXPECT_TRUE(state.data().FindList("folders")->empty());
  EXPECT_FALSE(state.data().FindByDottedPath("tabs.t_pin"));
  EXPECT_EQ(state.Favorites().front().id, "t_star");
  ASSERT_TRUE(state.Serialize());
  WorkspaceState restored("Profile 1");
  restored.Load(*state.Serialize());
  EXPECT_EQ("o", restored.First().id);
  EXPECT_EQ(23, restored.data().FindInt("unknown"));
  EXPECT_EQ("t_other", restored.Favorites().at(0).id);
  EXPECT_TRUE(restored.Pinned("w").empty());
}

TEST(WorkspaceStateTest, NeverOverwritesUnreadableOrNewerDocuments) {
  WorkspaceState state("default");
  for (const char* text : {"{", "null", "[]", R"({"version":2})",
                           R"({"version":3,"spaces":[]})"}) {
    state.Load(text);
    EXPECT_FALSE(state.First().id.empty());
    state.Add("Local");
    EXPECT_FALSE(state.Serialize());
  }
  state.Load(std::string(1024 * 1024 + 1, 'x'));
  EXPECT_FALSE(state.Serialize());
}

TEST(WorkspaceStateTest, HomeIconsSurviveMoveAndRestart) {
  WorkspaceState state("default");
  const auto id = state.First().id;
  const GURL url("https://example.org/");
  constexpr char kImage[] = "data:image/png;base64,iVBORw0KGgo=";
  ASSERT_TRUE(state.SaveShortcut("t_a", url, "Site", id, true, {}, 0, kImage));
  ASSERT_TRUE(state.SaveShortcut("t_a", url, "Site", id, false));
  ASSERT_TRUE(state.SaveShortcut("t_b", url, "Untrusted", id, true, {}, 0,
                                 "https://example.net/image.png"));
  auto saved = state.Serialize();
  ASSERT_TRUE(saved);
  WorkspaceState restored("default");
  restored.Load(*saved);
  auto pinned = restored.Pinned(id);
  ASSERT_EQ(pinned.size(), 1u);
  EXPECT_EQ(pinned.front().icon, kImage);
  auto favorites = restored.Favorites();
  ASSERT_EQ(favorites.size(), 1u);
  EXPECT_TRUE(favorites.front().icon.empty());
}

TEST(WorkspaceStateTest, ShortcutMovesAreExclusive) {
  WorkspaceState state("default");
  const auto id = state.First().id;
  auto folder = state.AddFolder(id, "News");
  const GURL url("https://example.com");
  EXPECT_TRUE(state.SaveShortcut("t_1", url, "Site", id, false, folder));
  EXPECT_EQ(1u, state.Pinned(id).at(0).children.size());
  EXPECT_TRUE(state.SaveShortcut("t_1", url, "Site", id, true));
  EXPECT_TRUE(state.Pinned(id).at(0).children.empty());
  EXPECT_TRUE(state.IsFavorite("t_1"));
  EXPECT_FALSE(
      state.SaveShortcut("t_1", GURL("javascript:alert(1)"), "?", id, false));
  EXPECT_FALSE(state.SaveShortcut("t_1", url, "Site", id, false, "f_missing"));
  EXPECT_TRUE(state.IsFavorite("t_1"));
  state.RemoveShortcut("t_1");
  EXPECT_TRUE(state.Favorites().empty());
  EXPECT_TRUE(state.SpaceForShortcut("t_1").empty());
}

TEST(WorkspaceStateTest, SpecificRoutesMatchCompleteSegmentsAndPorts) {
  WorkspaceState state("default");
  state.Load(kSaved);
  EXPECT_EQ("w", state.RouteFor(GURL("https://docs.example.com/a/b?c")));
  EXPECT_EQ("p", state.RouteFor(GURL("https://www.example.com/ab/")));
  EXPECT_EQ("o", state.RouteFor(GURL("http://localhost:8080/")));
  EXPECT_TRUE(state.RouteFor(GURL("https://notexample.com/a")).empty());
  EXPECT_TRUE(state.RouteFor(GURL("https://example.com:1234/a")).empty());
  EXPECT_TRUE(state.RouteFor(GURL("file:///example.com/a")).empty());
  auto removed = state.AfterSpaceChange("w", std::nullopt);
  ASSERT_TRUE(removed);
  state.Load(*removed);
  EXPECT_EQ("p", state.RouteFor(GURL("https://example.com/a")));
}

TEST(WorkspaceStateTest, PrivateSpaceIsIndependentOfSavedSpacesAndThemes) {
  WorkspaceState saved("default");
  saved.Load(kSaved);
  ASSERT_TRUE(saved.SetTheme("light-pink"));
  WorkspaceState state("private");
  state.Load(*saved.Serialize());
  EXPECT_FALSE(state.Serialize());
  EXPECT_TRUE(state.Favorites().empty());
  ASSERT_EQ(1u, state.spaces().size());
  const auto& space = state.First();
  EXPECT_EQ("Private", space.name);
  EXPECT_EQ("🕶️", space.icon);
  EXPECT_EQ("private", state.Theme());
  EXPECT_FALSE(state.SetTheme("light"));
  EXPECT_EQ("private", state.Theme());
}

TEST(WorkspaceStateTest, ArchiveSkipsPrivateAndNonWebPagesAndDeduplicates) {
  WorkspaceState state("default");
  state.Load(kSaved);
  EXPECT_EQ(24, state.ArchiveHours());
  const GURL url("https://example.com/");
  state.Archive(url, "first", "p", 11, "t_1");
  state.Archive(GURL("chrome://flags/"), "internal", "p", 12);
  state.Archive(url, "again", "w", 13, "t_2");
  const auto* archive = state.data().FindList("archived");
  ASSERT_TRUE(archive);
  ASSERT_EQ(1u, archive->size());
  EXPECT_EQ("t_2", StringOr(archive->front().GetDict(), "id"));
  EXPECT_EQ("again", StringOr(archive->front().GetDict(), "title"));
  WorkspaceState incognito("private");
  incognito.Archive(url, "secret", incognito.First().id, 14);
  EXPECT_FALSE(incognito.data().FindList("archived"));
}

}  // namespace

TEST(WorkspaceStateSettingsTest, KeepsUniqueExtensionPinsOutOfPrivateWindows) {
  WorkspaceState state("default");
  const std::string first(32, 'a'), second(32, 'p');
  EXPECT_FALSE(state.ToggleExtensionPin("notes"));
  EXPECT_FALSE(state.ToggleExtensionPin(std::string(32, 'q')));
  EXPECT_TRUE(state.ToggleExtensionPin(first));
  auto* pins = state.data().FindListByDottedPath("settings.pinnedExtensions");
  ASSERT_TRUE(pins);
  pins->Append(first);
  pins->Append(false);
  pins->Append("bad");
  pins->Append(second);
  auto saved = state.Serialize();
  ASSERT_TRUE(saved);
  state.Load(*saved);
  pins = state.data().FindListByDottedPath("settings.pinnedExtensions");
  ASSERT_TRUE(pins);
  ASSERT_EQ(2u, pins->size());
  EXPECT_EQ(first, (*pins)[0].GetString());
  EXPECT_EQ(second, (*pins)[1].GetString());
  EXPECT_TRUE(state.ToggleExtensionPin(first));
  ASSERT_EQ(1u, pins->size());
  EXPECT_EQ(second, (*pins)[0].GetString());
  WorkspaceState incognito("private");
  incognito.Load(*saved);
  EXPECT_FALSE(incognito.ToggleExtensionPin(first));
  EXPECT_FALSE(
      incognito.data().FindListByDottedPath("settings.pinnedExtensions"));
}

TEST(WorkspaceStateSettingsTest, NotesEachUpdateOnce) {
  WorkspaceState state("default");
  EXPECT_FALSE(state.NoteVersion("0.3.0"));
  EXPECT_FALSE(state.NoteVersion("0.3.0"));
  EXPECT_TRUE(state.NoteVersion("0.10.0"));
  EXPECT_FALSE(state.NoteVersion("0.10.0"));
  // Neither an older version nor a build that was not packaged counts.
  EXPECT_FALSE(state.NoteVersion("0.9.1"));
  EXPECT_FALSE(state.NoteVersion(""));
  auto saved = state.Serialize();
  ASSERT_TRUE(saved);
  state.Load(*saved);
  EXPECT_FALSE(state.NoteVersion("0.10.0"));
  EXPECT_TRUE(state.NoteVersion("0.10.1"));

  // In use before versions were noted.
  state.Load(R"({"version":2,"spaces":[],"settings":{"welcomed":true}})");
  EXPECT_TRUE(state.NoteVersion("0.3.0"));
  EXPECT_FALSE(state.NoteVersion("0.3.0"));
}

TEST(WorkspaceStateSettingsTest, ValidatesChangesBeforePersisting) {
  WorkspaceState state("default");
  auto id = state.First().id;
  EXPECT_TRUE(state.SetRoute(" https://WWW.Example.com/blog/?a=1 ", id));
  EXPECT_EQ(id, state.RouteFor(GURL("https://example.com/blog/test")));
  EXPECT_FALSE(state.SetRoute("https://u:pass@example.com/", id));
  EXPECT_FALSE(state.SetRoute("javascript:alert(1)", id));
  EXPECT_FALSE(state.SetRoute("example.com", "missing"));
  EXPECT_TRUE(state.SetRoute("example.com/blog", ""));
  EXPECT_TRUE(state.RouteFor(GURL("https://example.com/blog/test")).empty());
  EXPECT_TRUE(state.SetArchiveHours(168));
  EXPECT_FALSE(state.SetArchiveHours(1));
  EXPECT_EQ(168, state.ArchiveHours());
}

}  // namespace yozora
