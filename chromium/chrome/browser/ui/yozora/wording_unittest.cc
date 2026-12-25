// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/wording.h"

#include <optional>

#include "base/json/json_reader.h"
#include "base/test/icu_test_util.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/translations.h"
#include "chrome/browser/ui/yozora/workspace_state.h"
#include "testing/gtest/include/gtest/gtest.h"
#include "url/url_util.h"

namespace yozora {
namespace {

using Locale = base::test::ScopedRestoreICUDefaultLocale;

// The other tests are about texts in English, whatever language the Mac is in.
class English : public testing::Environment {
 public:
  void SetUp() override {
    base::test::InitializeICUForTesting();
    locale_.emplace("en-US");
  }
  void TearDown() override { locale_.reset(); }

 private:
  std::optional<Locale> locale_;
};
[[maybe_unused]] const auto* const kEnglish =
    testing::AddGlobalTestEnvironment(new English);

TEST(Wording, FollowsTheLanguageOfTheBrowser) {
  EXPECT_EQ(Say("Close Tab"), "Close Tab");
  EXPECT_EQ(Translations(), "{}");
  for (const char* locale : {"de", "de-DE", "de-AT"}) {
    const Locale scoped(locale);
    EXPECT_EQ(Say("Close Tab"), "Tab schließen") << locale;
    EXPECT_EQ(Say("Not a text of Yozora"), "Not a text of Yozora");
  }
  // Not every language starting with "de" is German.
  for (const char* locale : {"en-US", "del", "tlh"}) {
    const Locale scoped(locale);
    EXPECT_EQ(Say("Close Tab"), "Close Tab") << locale;
  }
}

TEST(Wording, HasEveryLanguage) {
  EXPECT_EQ(TranslationFiles().size(), 81u);
  for (const auto& file : TranslationFiles()) {
    const Locale scoped((std::string(file.language)));
    EXPECT_EQ(TextLanguage(), file.language);
    EXPECT_TRUE(base::JSONReader::ReadDict(Translations(), 0)) << file.language;
    if (file.language != "en-GB")
      EXPECT_NE(Say("Close Tab"), "Close Tab") << file.language;
  }
}

TEST(Wording, FillsIn) {
  EXPECT_EQ(Say("Open in {space}", {{"space", "🌙 {space}"}}),
            "Open in 🌙 {space}");
  EXPECT_EQ(Percent(110), "110%");
  const auto pieces = Pieces("{a} and {b}");
  ASSERT_EQ(pieces.size(), 3u);
  EXPECT_EQ(pieces[0].text, "a");
  EXPECT_TRUE(pieces[0].placeholder);
  EXPECT_EQ(pieces[1].text, " and ");
  EXPECT_FALSE(pieces[1].placeholder);
  const Locale german("de");
  EXPECT_EQ(Say("Open in {space}", {{"space", "Personal"}}),
            "In Personal öffnen");
  EXPECT_EQ(Percent(110), "110\u00a0%");
}

TEST(Wording, CountsTheWayTheLanguageDoes) {
  const auto pages = [](size_t count) {
    return SayCount("{count} page", "{count} pages", count);
  };
  EXPECT_EQ(pages(1), "1 page");
  EXPECT_EQ(pages(0), "0 pages");
  const Locale polish("pl");
  // One, a few and many.
  EXPECT_NE(pages(1).substr(1), pages(2).substr(1));
  EXPECT_NE(pages(2).substr(1), pages(5).substr(1));
  EXPECT_EQ(pages(5).substr(1), pages(7).substr(1));
}

TEST(Wording, TranslatedNamesKeepTheAddressesOfPages) {
  url::ScopedSchemeRegistryForTests schemes;
  url::AddStandardScheme("chrome", url::SCHEME_WITH_HOST);
  const Locale german("de");
  const auto changelog = ParseAddress("yozora://changelog").url;
  EXPECT_EQ(changelog.spec(), "chrome://yozora-shell/tab.html?page=changelog");
  EXPECT_EQ(SidebarAddress(changelog), "Neu in Yozora");
  EXPECT_EQ(EditUrl(changelog), "yozora://changelog");
  EXPECT_EQ(SidebarAddress(GURL("chrome://settings/")), "Einstellungen");
}

TEST(Wording, PagesAreFoundInTheLanguageAndInEnglish) {
  const auto first = [](const std::string& word) {
    const auto pages = MatchingPages({word});
    return pages.empty() ? std::string() : pages.front().title();
  };
  {
    const Locale german("de");
    EXPECT_EQ(first("verlauf"), "Verlauf");
    EXPECT_EQ(first("history"), "Verlauf");
    EXPECT_EQ(first("erlauf"), "");
  }
  // Without regard to case beyond ASCII, and without spaces between words.
  const Locale russian("ru");
  EXPECT_EQ(first(Lowercase("ИСТОР")), "История");
  const Locale japanese("ja");
  EXPECT_EQ(first("履歴"), "履歴");
  // The I of an English word is not the Turkish one without a dot.
  const Locale turkish("tr");
  EXPECT_TRUE(MatchesWords("Simgeyi Değiştir Change Icon", {"icon"}));
  EXPECT_TRUE(MatchesWords("Işığı Kapat", {"ışığı"}));
}

TEST(Wording, NamesOfSpacesStayAsTheyWereSaved) {
  WorkspaceState state("default");
  state.Load({});
  EXPECT_EQ(state.First().name, "Personal");
  const auto saved = state.Serialize();
  ASSERT_TRUE(saved);
  const Locale german("de");
  WorkspaceState restored("default");
  restored.Load(*saved);
  EXPECT_EQ(restored.First().name, "Personal");
  WorkspaceState fresh("default");
  fresh.Load({});
  EXPECT_EQ(fresh.First().name, "Persönlich");
}

}  // namespace
}  // namespace yozora
