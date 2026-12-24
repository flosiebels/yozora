// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"

#include "base/files/file_util.h"
#include "base/files/scoped_temp_dir.h"
#include "base/test/icu_test_util.h"
#include "base/threading/platform_thread.h"
#include "base/time/time.h"
#include "testing/gtest/include/gtest/gtest.h"

namespace yozora {
namespace {

const DownloadFile* Find(const DownloadListing& listing,
                         std::string_view name) {
  for (const auto& file : listing.files) {
    if (file.name == name) {
      return &file;
    }
  }
  return nullptr;
}

TEST(DownloadFilesTest, ListsWhatIsInTheFolderByWhenItWasAdded) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto& path = dir.GetPath();
  ASSERT_TRUE(base::WriteFile(path.Append("Übersicht 🌙.pdf"), "12345"));
  base::PlatformThread::Sleep(base::Milliseconds(20));
  // Its own date says nothing about when it came here.
  ASSERT_TRUE(base::WriteFile(path.Append("old.txt"), ""));
  const auto long_ago = base::Time::Now() - base::Days(4000);
  ASSERT_TRUE(base::TouchFile(path.Append("old.txt"), long_ago, long_ago));
  ASSERT_TRUE(base::WriteFile(path.Append(".hidden"), "x"));
  base::PlatformThread::Sleep(base::Milliseconds(20));
  ASSERT_TRUE(base::CreateDirectory(path.Append("Photos")));
  ASSERT_TRUE(base::WriteFile(path.Append("Photos/a.png"), "x"));
  ASSERT_TRUE(base::WriteFile(path.Append("Photos/.DS_Store"), "x"));
  ASSERT_TRUE(base::CreateDirectory(path.Append("Tool.app")));

  auto listing = ReadDownloadFiles(path);
  EXPECT_TRUE(listing.allowed);
  ASSERT_EQ(listing.files.size(), 4u);
  EXPECT_EQ(listing.files[2].name, "old.txt");
  EXPECT_EQ(listing.files[2].size, 0);
  EXPECT_EQ(listing.files[3].name, "Übersicht 🌙.pdf");
  EXPECT_EQ(listing.files[3].size, 5);
  const auto* photos = Find(listing, "Photos");
  ASSERT_TRUE(photos);
  EXPECT_TRUE(photos->directory);
  EXPECT_EQ(photos->items, 1);
  // An app is a folder on the disk, but not to the user.
  const auto* app = Find(listing, "Tool.app");
  ASSERT_TRUE(app);
  EXPECT_TRUE(app->directory);
  EXPECT_FALSE(app->items);
  EXPECT_FALSE(app->size);

  ASSERT_TRUE(base::DeleteFile(path.Append("old.txt")));
  EXPECT_FALSE(Find(ReadDownloadFiles(path), "old.txt"));
}

TEST(DownloadFilesTest, TellsAFolderItMayNotReadFromAMissingOne) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto closed = dir.GetPath().Append("closed");
  ASSERT_TRUE(base::CreateDirectory(closed));
  ASSERT_TRUE(base::SetPosixFilePermissions(closed, 0));
  EXPECT_FALSE(ReadDownloadFiles(closed).allowed);
  ASSERT_TRUE(base::SetPosixFilePermissions(closed, 0700));
  EXPECT_TRUE(ReadDownloadFiles(closed).allowed);
  EXPECT_TRUE(ReadDownloadFiles(dir.GetPath().Append("missing")).allowed);
}

TEST(DownloadFilesTest, NoNameLeadsOutOfTheFolder) {
  EXPECT_TRUE(IsDownloadName("a b.pdf"));
  EXPECT_TRUE(IsDownloadName("a..b"));
  for (const std::string_view name :
       {"", ".", "..", ".hidden", "../a", "a/b", "/etc/passwd"}) {
    EXPECT_FALSE(IsDownloadName(name)) << name;
  }
  EXPECT_FALSE(IsDownloadName(std::string_view("a\0b", 3)));
}

TEST(DownloadFilesTest, HasAnIconForFilesThatAreThereAndThatAreNot) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto there = dir.GetPath().Append("a.txt");
  ASSERT_TRUE(base::WriteFile(there, "x"));
  for (const auto& path : {there, dir.GetPath().Append("b.pdf"),
                           dir.GetPath().Append("no ending")}) {
    const auto png = ReadDownloadIcon(path);
    ASSERT_TRUE(png) << path;
    ASSERT_GT(png->size(), 100u);
    EXPECT_EQ((*png)[1], 'P');
  }
}

TEST(DownloadFilesTest, WritesSizesAsFinderDoes) {
  EXPECT_EQ(DownloadSize(0), "0 bytes");
  EXPECT_EQ(DownloadSize(1), "1 byte");
  EXPECT_EQ(DownloadSize(999), "999 bytes");
  EXPECT_EQ(DownloadSize(2000), "2 KB");
  EXPECT_EQ(DownloadSize(2449000), "2.4 MB");
  EXPECT_EQ(DownloadSize(24400000), "24 MB");
  EXPECT_EQ(DownloadSize(999900), "1 MB");
  EXPECT_EQ(DownloadSize(4300000000), "4.3 GB");
  EXPECT_EQ(DownloadProgress(269000000, 420000000), "64% · 269 of 420 MB");
  EXPECT_EQ(DownloadProgress(420000000, 420000000), "99% · 420 of 420 MB");
  EXPECT_EQ(DownloadProgress(5000000, 0), "5 MB");
}

TEST(DownloadFilesTest, WritesSizesInTheLanguageOfTheBrowser) {
  {
    const base::test::ScopedRestoreICUDefaultLocale german("de");
    EXPECT_EQ(DownloadSize(2000), "2 KB");
    EXPECT_EQ(DownloadSize(2449000), "2,4 MB");
    EXPECT_EQ(DownloadProgress(269000000, 420000000),
              "64\u00a0% · 269 von 420 MB");
  }
  const base::test::ScopedRestoreICUDefaultLocale french("fr");
  EXPECT_EQ(DownloadSize(2449000), "2,4\u202fMo");
}

}  // namespace
}  // namespace yozora
