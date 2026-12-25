// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"

#include <algorithm>
#include <cmath>
#include <limits>
#include <optional>
#include <string>
#include <string_view>
#include <vector>
#include "base/json/json_writer.h"
#include "base/no_destructor.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "base/uuid.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "url/gurl.h"

#include "base/files/file_enumerator.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/files/important_file_writer.h"
#include "base/json/json_reader.h"
#include "base/strings/string_util.h"

namespace yozora {
scoped_refptr<base::SequencedTaskRunner> WhiteboardFiles() {
  static base::NoDestructor<scoped_refptr<base::SequencedTaskRunner>> files(
      base::ThreadPool::CreateSequencedTaskRunner(
          {base::MayBlock(), base::TaskPriority::USER_VISIBLE,
           base::TaskShutdownBehavior::BLOCK_SHUTDOWN}));
  return *files;
}

namespace {

constexpr base::FilePath::CharType kText[] = FILE_PATH_LITERAL(".json");

// The longest name, the most whiteboards read, and the largest file of either
// kind. A whiteboard of two thousand ordinary items is a few hundred
// kilobytes, and one that is all long pencil lines a few megabytes; the
// largest text is well above both, and far below what the shell's own
// limits on items would let a text grow to. A whiteboard that passes it is
// not written, which the shell is told and says. A picture of a whole
// large window is a few megabytes.
constexpr size_t kLongestName = 40;
constexpr size_t kMostWhiteboards = 500;
constexpr size_t kLargestText = 16 * 1024 * 1024;
constexpr size_t kLargestImage = 32 * 1024 * 1024;

bool IsName(std::string_view name) {
  return !name.empty() && name.size() <= kLongestName &&
         std::ranges::all_of(name, [](char c) {
           return base::IsAsciiAlphaNumeric(c) || c == '_' || c == '-';
         });
}

}  // namespace

bool IsWhiteboardId(std::string_view id) {
  return IsName(id);
}

bool IsWhiteboardImage(std::string_view name) {
  constexpr std::string_view kEnding = ".png";
  return name.ends_with(kEnding) &&
         IsName(name.substr(0, name.size() - kEnding.size()));
}

namespace {

std::optional<double> Revision(const std::string& text, const std::string& id) {
  auto value = base::JSONReader::ReadDict(text, base::JSON_PARSE_RFC);
  if (!value || !value->FindString("id") || *value->FindString("id") != id ||
      !value->FindList("items") || !value->FindString("profileId")) {
    return std::nullopt;
  }
  return value->FindDouble("updatedAt").value_or(0);
}

bool Matches(const base::FilePath& dir,
             const std::string& id,
             double expected) {
  const auto path = dir.AppendASCII(id).AddExtension(kText);
  if (!base::PathExists(path)) {
    return expected == 0;
  }
  std::string old;
  return !base::IsLink(path) &&
         base::ReadFileToStringWithMaxSize(path, &old, kLargestText) &&
         Revision(old, id) == expected;
}

// Deletes the pictures in `dir` that no whiteboard has any more: the folder
// of a whiteboard whose text is gone, and in the folder of one that is
// there, each picture whose name its text does not hold. A picture stays
// when its item is deleted, so that undoing brings it back; this is where
// it goes in the end.
void DeleteUnusedImages(const base::FilePath& dir) {
  std::vector<base::FilePath> unused;
  base::FileEnumerator folders(dir, /*recursive=*/false,
                               base::FileEnumerator::DIRECTORIES);
  for (base::FilePath folder = folders.Next(); !folder.empty();
       folder = folders.Next()) {
    const std::string id = folder.BaseName().AsUTF8Unsafe();
    if (!IsWhiteboardId(id) || base::IsLink(folder)) {
      continue;
    }
    std::string text;
    const base::FilePath written = dir.AppendASCII(id).AddExtension(kText);
    if (!base::PathExists(written)) {
      unused.push_back(folder);
      continue;
    }
    // A text that cannot be read says nothing about what it holds.
    if (!base::ReadFileToStringWithMaxSize(written, &text, kLargestText) ||
        !Revision(text, id)) {
      continue;
    }
    base::FileEnumerator images(folder, /*recursive=*/false,
                                base::FileEnumerator::FILES,
                                FILE_PATH_LITERAL("*.png"));
    for (base::FilePath image = images.Next(); !image.empty();
         image = images.Next()) {
      const std::string name = image.BaseName().AsUTF8Unsafe();
      // The name as the text would have it: between quotation marks. A name
      // is letters, digits, "_" and "-", which a text writes as they are.
      if (IsWhiteboardImage(name) &&
          text.find('"' + name + '"') == std::string::npos) {
        unused.push_back(image);
      }
    }
  }
  for (const base::FilePath& path : unused) {
    base::DeletePathRecursively(path);
  }
}

}  // namespace

std::vector<std::string> ReadWhiteboards(const base::FilePath& dir, bool tidy) {
  if (tidy) {
    DeleteUnusedImages(dir);
  }
  std::vector<std::string> texts;
  base::FileEnumerator files(dir, /*recursive=*/false,
                             base::FileEnumerator::FILES,
                             FILE_PATH_LITERAL("*.json"));
  for (base::FilePath path = files.Next();
       !path.empty() && texts.size() < kMostWhiteboards; path = files.Next()) {
    std::string text;
    const auto id = path.BaseName().RemoveExtension().AsUTF8Unsafe();
    if (IsWhiteboardId(id) && !base::IsLink(path) &&
        base::ReadFileToStringWithMaxSize(path, &text, kLargestText) &&
        Revision(text, id)) {
      texts.push_back(std::move(text));
    }
  }
  return texts;
}

bool WriteWhiteboard(const base::FilePath& dir,
                     const std::string& id,
                     const std::string& text,
                     double expected) {
  if (!IsWhiteboardId(id) || text.size() > kLargestText ||
      !base::CreateDirectory(dir) || !Matches(dir, id, expected) ||
      Revision(text, id).value_or(0) <= expected) {
    return false;
  }
  // The whole file or the file as it was: a whiteboard is never left half
  // written.
  return base::ImportantFileWriter::WriteFileAtomically(
      dir.AppendASCII(id).AddExtension(kText), text);
}

bool DeleteWhiteboard(const base::FilePath& dir,
                      const std::string& id,
                      double expected) {
  if (!IsWhiteboardId(id) || !Matches(dir, id, expected)) {
    return false;
  }
  const bool text = base::DeleteFile(dir.AppendASCII(id).AddExtension(kText));
  const bool images = base::DeletePathRecursively(dir.AppendASCII(id));
  return text && images;
}

bool WriteWhiteboardImage(const base::FilePath& dir,
                          const std::string& id,
                          const std::string& name,
                          const std::vector<uint8_t>& png) {
  if (!IsWhiteboardId(id) || !IsWhiteboardImage(name) || png.empty() ||
      png.size() > kLargestImage) {
    return false;
  }
  const base::FilePath folder = dir.AppendASCII(id);
  return !base::IsLink(folder) && base::CreateDirectory(folder) &&
         !base::PathExists(folder.AppendASCII(name)) &&
         base::WriteFile(folder.AppendASCII(name), png);
}

std::optional<std::vector<uint8_t>> ReadWhiteboardImage(
    const base::FilePath& dir,
    const std::string& id,
    const std::string& name) {
  if (!IsWhiteboardId(id) || !IsWhiteboardImage(name)) {
    return std::nullopt;
  }
  const base::FilePath path = dir.AppendASCII(id).AppendASCII(name);
  std::optional<int64_t> size = base::GetFileSize(path);
  if (base::IsLink(path.DirName()) || base::IsLink(path) || !size ||
      *size <= 0 || static_cast<uint64_t>(*size) > kLargestImage) {
    return std::nullopt;
  }
  return base::ReadFileToBytes(path);
}

base::flat_map<std::string, double> WhiteboardImageTimes(
    const base::FilePath& dir) {
  std::vector<std::pair<std::string, double>> times;
  base::FileEnumerator folders(dir, /*recursive=*/false,
                               base::FileEnumerator::DIRECTORIES);
  for (base::FilePath folder = folders.Next(); !folder.empty();
       folder = folders.Next()) {
    const std::string id = folder.BaseName().AsUTF8Unsafe();
    if (!IsWhiteboardId(id) || base::IsLink(folder)) {
      continue;
    }
    base::FileEnumerator images(folder, /*recursive=*/false,
                                base::FileEnumerator::FILES,
                                FILE_PATH_LITERAL("*.png"));
    for (base::FilePath image = images.Next(); !image.empty();
         image = images.Next()) {
      const std::string name = image.BaseName().AsUTF8Unsafe();
      if (IsWhiteboardImage(name)) {
        // Images are never written again, so this is when they were added.
        times.emplace_back(id + "/" + name,
                           images.GetInfo()
                               .GetLastModifiedTime()
                               .InMillisecondsFSinceUnixEpoch());
      }
    }
  }
  return base::flat_map<std::string, double>(std::move(times));
}

std::optional<bool> CopyWhiteboardImage(const base::FilePath& dir,
                                        const std::string& from,
                                        const std::string& name,
                                        const std::string& to,
                                        const std::string& new_name) {
  const auto png = ReadWhiteboardImage(dir, from, name);
  if (!png) {
    return std::nullopt;
  }
  return WriteWhiteboardImage(dir, to, new_name, *png);
}

WhiteboardCard AddToWhiteboard(const base::FilePath& dir,
                               const std::string& profile,
                               const std::string& url,
                               const std::string& title,
                               int width,
                               int height,
                               const std::vector<uint8_t>& png) {
  if (url.size() > 4000 || !GURL(url).SchemeIsHTTPOrHTTPS() ||
      profile.empty() || profile == "private")
    return {};
  const double now = base::Time::Now().InMillisecondsFSinceUnixEpoch();
  double previous = 0;
  base::DictValue board;
  for (const auto& text : ReadWhiteboards(dir, false)) {
    auto entry = base::JSONReader::ReadDict(text, base::JSON_PARSE_RFC);
    if (!entry || !entry->FindString("id") || !entry->FindString("profileId"))
      continue;
    auto revision = entry->FindDouble("updatedAt").value_or(0);
    if (revision > previous ||
        (revision == previous && !board.empty() &&
         *entry->FindString("id") < *board.FindString("id"))) {
      previous = revision;
      board = std::move(*entry);
    }
  }
  auto new_id = []() {
    return base::Uuid::GenerateRandomV4().AsLowercaseString();
  };
  if (board.empty()) {
    board.Set("id", new_id());
    board.Set("profileId", profile);
    board.Set("name", Say("Untitled Whiteboard"));
    board.Set("createdAt", now);
  }
  const auto id = *board.FindString("id");
  auto* items = board.EnsureList("items");
  const auto* name = board.FindString("name");
  const std::string shown =
      name && !name->empty() ? *name : Say("Untitled Whiteboard");
  if (items->size() >= 2000)
    return {.message = Say("“{whiteboard}” is full. Nothing more fits on it.",
                           {{"whiteboard", shown}})};
  // New items go below all others. The board ends at y = 53000 (MIDDLE.y +
  // FARTHEST in whiteboard.ts) and captures are at most 6000 high.
  constexpr double kLowest = 47000;
  double left = std::numeric_limits<double>::infinity();
  double bottom = -left;
  bool empty = true;
  auto include = [&](double x, double y) {
    left = std::min(left, x);
    bottom = std::max(bottom, y);
    empty = false;
  };
  for (const auto& value : *items) {
    auto* entry = value.GetIfDict();
    if (!entry)
      continue;
    if (const auto* points = entry->FindList("points")) {
      for (size_t i = 1; i < points->size(); i += 2)
        include((*points)[i - 1].GetIfDouble().value_or(0),
                (*points)[i].GetIfDouble().value_or(0));
    } else if (entry->Find("x1")) {
      include(entry->FindDouble("x1").value_or(0),
              entry->FindDouble("y1").value_or(0));
      include(entry->FindDouble("x2").value_or(0),
              entry->FindDouble("y2").value_or(0));
    } else if (entry->Find("x")) {
      include(entry->FindDouble("x").value_or(0),
              entry->FindDouble("y").value_or(0) +
                  entry->FindDouble("height").value_or(64));
    }
  }
  base::DictValue item;
  item.Set("id", new_id());
  item.Set("x", empty ? 3680.0 : left);
  item.Set("y", empty ? 2760.0 : std::min(bottom + 32.0, kLowest));
  item.Set("url", url);
  std::string label;
  base::TruncateUTF8ToByteSize(title, 300, &label);
  item.Set("title", label);
  std::string image;
  if (width > 0 && height > 0) {
    image = new_id() + ".png";
    if (png.empty() || !WriteWhiteboardImage(dir, id, image, png))
      return {};
    const double scale = std::min(1.0, 640.0 / width);
    item.Set("width", std::max(1.0, std::round(width * scale)));
    item.Set("height", std::clamp(std::round(height * scale), 1.0, 6000.0));
    item.Set("image", image);
    item.Set("kind", "capture");
  } else {
    item.Set("width", 280);
    item.Set("kind", "link");
  }
  items->Append(std::move(item));
  board.Set("updatedAt", std::max(now, previous + 1));
  auto text = base::WriteJson(board);
  if (!text || !WriteWhiteboard(dir, id, *text, previous))
    return {};
  return {.message = Say("Added to “{whiteboard}”", {{"whiteboard", shown}}),
          .whiteboard = shown,
          .image = std::move(image)};
}

}  // namespace yozora
