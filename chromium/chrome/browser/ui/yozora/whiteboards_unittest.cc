// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"

#include "base/files/scoped_temp_dir.h"
#include "base/json/json_reader.h"
#include "testing/gtest/include/gtest/gtest.h"

namespace yozora {
namespace {

TEST(WhiteboardsTest, NativeCardsKeepPreviousContentAndChooseTheLatestBoard) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto& path = dir.GetPath();
  const std::string url = "https://example.org/";
  EXPECT_TRUE(AddToWhiteboard(path, "private", url, "Page", 0, 0, {}).empty());
  EXPECT_TRUE(
      AddToWhiteboard(path, "default", "file:///hidden", "Page", 0, 0, {})
          .empty());
  EXPECT_EQ(AddToWhiteboard(path, "default", url, "First", 0, 0, {}),
            "Added to “Untitled Whiteboard”");
  EXPECT_EQ(AddToWhiteboard(path, "default", url, "Second", 0, 0, {}),
            "Added to “Untitled Whiteboard”");
  auto boards = ReadWhiteboards(path, false);
  ASSERT_EQ(boards.size(), 1u);
  EXPECT_TRUE(boards.front().contains("First"));
  EXPECT_TRUE(boards.front().contains("Second"));
  auto value = base::JSONReader::ReadDict(boards.front(), base::JSON_PARSE_RFC);
  ASSERT_TRUE(value);
  ASSERT_TRUE(value->FindList("items"));
  const auto& items = *value->FindList("items");
  ASSERT_EQ(items.size(), 2u);
  EXPECT_EQ(items.back().GetDict().FindDouble("y"), 2760 + 64 + 32);
  EXPECT_TRUE(
      AddToWhiteboard(path, "default", url, "Empty", 400, 300, {}).empty());
}
TEST(WhiteboardsTest, RejectsStaleWindowsAndCorruptUpdates) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto& path = dir.GetPath();
  const std::string first =
      R"({"id":"b","profileId":"default","items":[],"updatedAt":1})";
  const std::string next =
      R"({"id":"b","profileId":"default","items":[],"updatedAt":2})";
  EXPECT_FALSE(WriteWhiteboard(path, "../bad", first, 0));
  EXPECT_FALSE(WriteWhiteboard(path, "wrong", first, 0));
  EXPECT_TRUE(WriteWhiteboard(path, "b", first, 0));
  EXPECT_FALSE(WriteWhiteboard(path, "b", next, 0));
  EXPECT_FALSE(WriteWhiteboard(path, "b", "{", 1));
  EXPECT_TRUE(WriteWhiteboard(path, "b", next, 1));
  EXPECT_FALSE(DeleteWhiteboard(path, "b", 1));
  EXPECT_EQ(std::vector<std::string>{next}, ReadWhiteboards(path, false));
  EXPECT_TRUE(DeleteWhiteboard(path, "b", 2));
  EXPECT_TRUE(ReadWhiteboards(path, false).empty());
}

TEST(WhiteboardsTest, ImagesStayWithinTheirBoard) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto& path = dir.GetPath();
  const std::vector<uint8_t> data{1, 2, 3};
  EXPECT_FALSE(WriteWhiteboardImage(path, "b", "../test.png", data));
  EXPECT_TRUE(WriteWhiteboardImage(path, "b", "test.png", data));
  EXPECT_FALSE(WriteWhiteboardImage(path, "b", "test.png", data));
  EXPECT_FALSE(ReadWhiteboardImage(path, "other", "test.png"));
  EXPECT_EQ(data, ReadWhiteboardImage(path, "b", "test.png"));
}

}  // namespace
}  // namespace yozora
