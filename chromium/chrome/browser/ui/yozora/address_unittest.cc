// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/address.h"
#include "testing/gtest/include/gtest/gtest.h"
#include "url/url_util.h"

namespace yozora {
namespace {
TEST(Address, KeepsOrdinaryBlankPagesVisible) {
  url::ScopedSchemeRegistryForTests schemes;
  url::AddStandardScheme("chrome", url::SCHEME_WITH_HOST);
  EXPECT_TRUE(IsPlaceholder(GURL(), /*spare=*/true));
  EXPECT_FALSE(IsPlaceholder(GURL(), /*spare=*/false));
  EXPECT_TRUE(IsPlaceholder(GURL("about:blank"), /*spare=*/true));
  EXPECT_FALSE(IsPlaceholder(GURL("about:blank"), /*spare=*/false));
  EXPECT_FALSE(IsPlaceholder(GURL("https://example.org/"), /*spare=*/true));
  EXPECT_TRUE(IsPlaceholder(GURL("chrome://newtab/"), /*spare=*/false));
  EXPECT_TRUE(IsPlaceholder(GURL("chrome://new-tab-page/"), /*spare=*/false));
  EXPECT_TRUE(IsPlaceholder(GURL("chrome://new-tab-page-third-party/"),
                            /*spare=*/false));
}
TEST(Address, TypedAddressesAndQueries) {
  EXPECT_EQ(ParseAddress("  www.example.org/docs  ").url.spec(),
            "https://www.example.org/docs");
  EXPECT_EQ(ParseAddress("localhost:5000").url.spec(),
            "http://localhost:5000/");
  EXPECT_EQ(ParseAddress("dev:8080/a").url.spec(), "http://dev:8080/a");
  EXPECT_EQ(ParseAddress("dev42/").url.spec(), "http://dev42/");
  EXPECT_EQ(ParseAddress("[::1]").url.spec(), "http://[::1]/");
  EXPECT_EQ(ParseAddress("node.js").search, "node.js");
  EXPECT_EQ(ParseAddress("1").search, "1");
  EXPECT_EQ(ParseAddress("foo bar").search, "foo bar");
  EXPECT_EQ(ParseAddress("? example.org").search, "example.org");
  EXPECT_EQ(ParseAddress("? ").Resolve("https://example.org/?q=%s"), GURL());
  EXPECT_EQ(ParseAddress("x & y").Resolve("https://example.org/?q=%s").spec(),
            "https://example.org/?q=x+%26+y");
  EXPECT_FALSE(ParseAddress("javascript:alert(1)").url.is_valid());
  EXPECT_FALSE(ParseAddress("vbscript:alert(1)").url.is_valid());
  EXPECT_FALSE(ParseAddress("query").Resolve("javascript:%s").is_valid());
}
TEST(Address, SettingsAliasesShareOnePageAndPreserveDeepLinks) {
  url::ScopedSchemeRegistryForTests schemes;
  url::AddStandardScheme("chrome", url::SCHEME_WITH_HOST);
  for (const auto* path : {"", "/privacy", "/appearance", "/importData",
                           "/?search=archive+tabs", "/help#updates"}) {
    const std::string shown = std::string("yozora://settings") + path;
    const auto url = GURL(std::string("chrome://settings") + path);
    EXPECT_EQ(ParseAddress(shown).url, url);
    EXPECT_EQ(ParseAddress(url.spec()).url, url);
    EXPECT_EQ(SidebarAddress(url), "Settings");
    EXPECT_EQ(EditUrl(url), shown);
  }
}

TEST(Address, KeepsBoardUrlsShort) {
  url::ScopedSchemeRegistryForTests schemes;
  url::AddStandardScheme("chrome", url::SCHEME_WITH_HOST);
  EXPECT_EQ(SidebarAddress(GURL("chrome://history/")), "yozora://history");
  for (const auto* query :
       {"page=whiteboards#board-123", "id=123&page=whiteboards",
        "page=whiteboards&view=canvas"}) {
    const GURL board(std::string("chrome://yozora-shell/tab.html?") + query);
    EXPECT_EQ(SidebarAddress(board), "Whiteboards");
    EXPECT_EQ(EditUrl(board), "yozora://whiteboards");
  }
  const GURL changelog("chrome://yozora-shell/tab.html?page=changelog");
  EXPECT_EQ(ParseAddress("yozora://changelog").url, changelog);
  EXPECT_EQ(SidebarAddress(changelog), "What’s New");
  EXPECT_EQ(EditUrl(changelog), "yozora://changelog");
}

TEST(Address, DownloadsAndArchiveOpenInTheLibrary) {
  url::ScopedSchemeRegistryForTests schemes;
  url::AddStandardScheme("chrome", url::SCHEME_WITH_HOST);
  const std::string own = "chrome://yozora-shell/tab.html?page=";
  const GURL library(own + "library");
  EXPECT_EQ(ParseAddress("yozora://library").url, library);
  for (const std::string part : {"downloads", "archive"}) {
    const auto url = ParseAddress("yozora://" + part).url;
    EXPECT_EQ(url.spec(), own + "library#" + part);
    EXPECT_TRUE(IsSamePage(url, library));
    EXPECT_EQ(SidebarAddress(url), "Library");
    EXPECT_EQ(EditUrl(url), "yozora://library");
  }
  // The downloads page of private windows, which have no Library.
  EXPECT_EQ(SidebarAddress(GURL(own + "downloads")), "Downloads");
}

TEST(Address, KnowsTheSameBuiltInPageInAllItsParts) {
  url::ScopedSchemeRegistryForTests schemes;
  url::AddStandardScheme("chrome", url::SCHEME_WITH_HOST);
  const auto same = [](const char* first, const char* second) {
    return IsSamePage(ParseAddress(first).url, ParseAddress(second).url);
  };
  EXPECT_TRUE(same("yozora://settings", "yozora://settings/appearance"));
  EXPECT_TRUE(same("yozora://settings/help", "yozora://settings"));
  EXPECT_TRUE(same("yozora://history", "yozora://history/?q=tea"));
  EXPECT_TRUE(same("yozora://password-manager/passwords",
                   "yozora://password-manager/checkup"));
  EXPECT_FALSE(same("yozora://settings", "yozora://history"));
  // Yozora's own pages differ only in the name.
  const std::string own = "chrome://yozora-shell/tab.html";
  const GURL boards(own + "?page=whiteboards");
  EXPECT_TRUE(IsSamePage(boards, GURL(own + "?page=whiteboards#board-123")));
  EXPECT_TRUE(IsSamePage(GURL(own + "?id=123&page=whiteboards"), boards));
  EXPECT_FALSE(IsSamePage(boards, GURL(own + "?page=changelog")));
  EXPECT_FALSE(IsSamePage(GURL(own), GURL(own)));
  // Any other page can be open as often as one likes.
  EXPECT_FALSE(same("https://example.org/", "https://example.org/"));
  EXPECT_FALSE(same("yozora://version", "yozora://version"));
  EXPECT_FALSE(IsSamePage(GURL("chrome://newtab/"), GURL("chrome://newtab/")));
  EXPECT_FALSE(IsSamePage(GURL(), GURL()));
}

TEST(Address, ShowsReadableFilenamesAndKeepsEscapedUrlDelimiters) {
  const GURL file("file:///tmp/Planning%20%E2%80%93%20M%C3%A1laga%202026.html");
  EXPECT_EQ(SidebarAddress(file), "Planning – Málaga 2026.html");
  EXPECT_EQ(SidebarAddress(GURL("file:///tmp/")), "file");
  EXPECT_EQ(SidebarAddress(GURL("file:///tmp/A%26B.txt")), "A&B.txt");
  EXPECT_EQ(SidebarAddress(GURL("file:///tmp/%FF.txt")), "%FF.txt");
  EXPECT_EQ(SidebarAddress(GURL("about:blank")), "");
  EXPECT_EQ(SidebarAddress(GURL("http://www.example.org:3000/path")),
            "example.org:3000");
  EXPECT_EQ(
      EditUrl(
          GURL("https://example.org/?q=Nord%20%26%20S%C3%BCd#%C4%8Desk%C3%BD")),
      "example.org/?q=Nord %26 Süd#český");
}

TEST(Address, KeepsPathsAndEncodedDelimitersInTheWindowBar) {
  const GURL page(
      "http://www.example.org:8080/"
      "today%27s%20sky%2Ejpg?q=%28%C3%A1%29%21%2a%26%2F#sun");
  EXPECT_EQ(EditUrl(page),
            "http://www.example.org:8080/today's sky.jpg?q=(á)!*%26%2F#sun");
  EXPECT_EQ(SidebarAddress(page), "example.org:8080");
  EXPECT_EQ(EditUrl(GURL("https://example.org/a%2527b")),
            "example.org/a%2527b");
  EXPECT_EQ(EditUrl(GURL("https://example.org/a%0Ab")), "example.org/a%0Ab");
}

TEST(Address, ShortensOnlyTheHoveredLinkBeforeDecoding) {
  EXPECT_TRUE(LinkPreview(GURL()).empty());
  EXPECT_EQ(LinkPreview(GURL("https://example.org/a%20b")), "example.org/a b");
  const std::string prefix = "https://example.org/a%20b?q=";
  const std::string at_limit = prefix + std::string(2000 - prefix.size(), 'a');
  EXPECT_EQ(LinkPreview(GURL(at_limit)), EditUrl(GURL(at_limit)));
  const GURL longer(at_limit + "last");
  EXPECT_EQ(LinkPreview(longer), EditUrl(GURL(at_limit)) + "…");
  EXPECT_TRUE(EditUrl(longer).ends_with("last"));
}

TEST(Address, EditingAndCompleting) {
  EXPECT_EQ(EditUrl(ParseAddress("yozora://settings/").url),
            "yozora://settings");
  EXPECT_EQ(ParseAddress("yozora://whiteboards").url.spec(),
            "chrome://yozora-shell/tab.html?page=whiteboards");
  EXPECT_EQ(ParseAddress("yozora://history").url, GURL("chrome://history"));
  EXPECT_EQ(EditUrl(GURL("https://foo.org/a%20b")), "foo.org/a b");
  EXPECT_EQ(SitePrefix("https://www.Foo"), "foo");
  EXPECT_EQ(SitePrefix("hello world"), "");
  EXPECT_EQ(SitePrefix("foo.org/path"), "");
  EXPECT_TRUE(PageIcon(GURL("https://example.org/"))
                  .contains("allowGoogleServerFallback=0"));
  EXPECT_TRUE(PageIcon(GURL("file:///private.txt")).empty());
}

TEST(Address, FindsBuiltInPages) {
  url::ScopedSchemeRegistryForTests schemes;
  url::AddStandardScheme("chrome", url::SCHEME_WITH_HOST);
  const auto first = [](const std::vector<std::string>& words) {
    const auto pages = MatchingPages(words);
    return pages.empty() ? std::string() : std::string(pages.front().address);
  };
  EXPECT_EQ(first({"changelog"}), "yozora://changelog");
  EXPECT_EQ(first({"what's", "new"}), "yozora://changelog");
  EXPECT_EQ(first({"what’s", "new"}), "yozora://changelog");
  EXPECT_EQ(first({"show", "history"}), "yozora://history");
  EXPECT_EQ(first({"theme"}), "yozora://settings/appearance");
  EXPECT_EQ(first({"set"}), "yozora://settings");
  EXPECT_EQ(first({"c"}), "");
  EXPECT_EQ(first({"changelog", "react"}), "");
  EXPECT_EQ(first({}), "");
  EXPECT_EQ(first({"library"}), "yozora://library");
  EXPECT_EQ(first({"downloads"}), "yozora://downloads");
  // Every page opens and shows its own address, or the Library's if it is a
  // section of it.
  for (const auto& page : MatchingPages({"show"})) {
    const auto url = ParseAddress(page.address).url;
    EXPECT_TRUE(url.SchemeIs("chrome")) << page.address;
    EXPECT_EQ(EditUrl(url), url.has_ref() ? "yozora://library" : page.address);
  }
}
}  // namespace
}  // namespace yozora
