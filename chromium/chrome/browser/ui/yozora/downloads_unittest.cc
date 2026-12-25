// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"

#include "base/files/file_util.h"
#include "base/files/scoped_temp_dir.h"
#include "base/test/icu_test_util.h"
#include "testing/gtest/include/gtest/gtest.h"

namespace yozora {
namespace {

TEST(DownloadFilesTest, FindsOutWhichFilesAreStillThere) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto there = dir.GetPath().Append("Übersicht 🌙.pdf");
  const auto gone = dir.GetPath().Append("gone.txt");
  const auto closed = dir.GetPath().Append("closed");
  ASSERT_TRUE(base::WriteFile(there, "12345"));
  ASSERT_TRUE(base::CreateDirectory(closed));
  ASSERT_TRUE(base::WriteFile(closed.Append("a.txt"), "x"));
  ASSERT_TRUE(base::SetPosixFilePermissions(closed, 0));
  const auto files = ReadDownloadFiles(
      {there, gone, gone.Append("a.txt"), closed.Append("a.txt")});
  ASSERT_TRUE(base::SetPosixFilePermissions(closed, 0700));
  EXPECT_EQ(files, (std::vector<DownloadFile>{
                       {.size = 5},
                       {.missing = true},
                       {.missing = true},
                       // Not being allowed to look does not make it missing.
                       {},
                   }));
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
  EXPECT_EQ(DownloadProgress(269000000, 420000000), "269 of 420 MB");
  EXPECT_EQ(DownloadProgress(5000000, 0), "5 MB");
}

TEST(DownloadFilesTest, WritesSizesInTheLanguageOfTheBrowser) {
  {
    const base::test::ScopedRestoreICUDefaultLocale german("de");
    EXPECT_EQ(DownloadSize(2000), "2 KB");
    EXPECT_EQ(DownloadSize(2449000), "2,4 MB");
    EXPECT_EQ(DownloadProgress(269000000, 420000000), "269 von 420 MB");
  }
  const base::test::ScopedRestoreICUDefaultLocale french("fr");
  EXPECT_EQ(DownloadSize(2449000), "2,4\u202fMo");
}

}  // namespace
}  // namespace yozora
