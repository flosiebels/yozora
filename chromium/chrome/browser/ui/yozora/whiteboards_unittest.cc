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

TEST(WhiteboardsTest, NativeCardsGoBelowDistantItems) {
  struct {
    std::string item;
    double x, y;
  } const cases[] = {
      {R"({"kind":"note","x":-900,"y":-2000,"height":160})", -900, -1808},
      {R"({"kind":"line","x1":9000,"y1":7000,"x2":9500,"y2":8000})", 9000,
       8032},
      {R"({"kind":"stroke","points":[10,20,-30,40]})", -30, 72},
      {R"({"kind":"note","x":0,"y":52000,"height":160})", 0, 47000},
  };
  for (const auto& [item, x, y] : cases) {
    SCOPED_TRACE(item);
    base::ScopedTempDir dir;
    ASSERT_TRUE(dir.CreateUniqueTempDir());
    const auto& path = dir.GetPath();
    ASSERT_TRUE(WriteWhiteboard(
        path, "b",
        R"({"id":"b","profileId":"default","updatedAt":1,"items":[)" + item +
            "]}",
        0));
    ASSERT_FALSE(AddToWhiteboard(path, "default", "https://example.org/",
                                 "Page", 0, 0, {})
                     .empty());
    const auto boards = ReadWhiteboards(path, false);
    ASSERT_EQ(boards.size(), 1u);
    const auto board =
        base::JSONReader::ReadDict(boards.front(), base::JSON_PARSE_RFC);
    const auto& card = board->FindList("items")->back().GetDict();
    EXPECT_EQ(card.FindDouble("x"), x);
    EXPECT_EQ(card.FindDouble("y"), y);
  }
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

TEST(WhiteboardsTest, CopiesImagesBetweenBoards) {
  base::ScopedTempDir dir;
  ASSERT_TRUE(dir.CreateUniqueTempDir());
  const auto& path = dir.GetPath();
  const std::vector<uint8_t> data{1, 2, 3};
  ASSERT_TRUE(WriteWhiteboardImage(path, "a", "one.png", data));
  EXPECT_EQ(true, CopyWhiteboardImage(path, "a", "one.png", "b", "two.png"));
  EXPECT_EQ(data, ReadWhiteboardImage(path, "a", "one.png"));
  EXPECT_EQ(data, ReadWhiteboardImage(path, "b", "two.png"));
  // Existing pictures are never overwritten.
  EXPECT_EQ(false, CopyWhiteboardImage(path, "a", "one.png", "b", "two.png"));
  EXPECT_EQ(std::nullopt,
            CopyWhiteboardImage(path, "a", "none.png", "b", "three.png"));
  EXPECT_EQ(std::nullopt,
            CopyWhiteboardImage(path, "a", "../a/one.png", "b", "three.png"));
  EXPECT_EQ(false, CopyWhiteboardImage(path, "a", "one.png", "..", "x.png"));
}

}  // namespace
}  // namespace yozora
