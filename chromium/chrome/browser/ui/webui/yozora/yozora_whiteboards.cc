// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"

#include <algorithm>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/files/file_enumerator.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/files/important_file_writer.h"
#include "base/strings/string_util.h"
#include "chrome/browser/profiles/profile.h"

namespace yozora {

namespace {

constexpr base::FilePath::CharType kFolder[] =
    FILE_PATH_LITERAL("Yozora Whiteboards");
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

base::FilePath WhiteboardsDir(Profile* profile) {
  return profile->GetOriginalProfile()->GetPath().Append(kFolder);
}

namespace {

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
    if (!IsWhiteboardId(id)) {
      continue;
    }
    std::string text;
    const base::FilePath written = dir.AppendASCII(id).AddExtension(kText);
    if (!base::PathExists(written)) {
      unused.push_back(folder);
      continue;
    }
    // A text that cannot be read says nothing about what it holds.
    if (!base::ReadFileToStringWithMaxSize(written, &text, kLargestText)) {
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
    if (IsWhiteboardId(path.BaseName().RemoveExtension().AsUTF8Unsafe()) &&
        base::ReadFileToStringWithMaxSize(path, &text, kLargestText)) {
      texts.push_back(std::move(text));
    }
  }
  return texts;
}

bool WriteWhiteboard(const base::FilePath& dir,
                const std::string& id,
                const std::string& text) {
  if (!IsWhiteboardId(id) || text.size() > kLargestText ||
      !base::CreateDirectory(dir)) {
    return false;
  }
  // The whole file or the file as it was: a whiteboard is never left half
  // written.
  return base::ImportantFileWriter::WriteFileAtomically(
      dir.AppendASCII(id).AddExtension(kText), text);
}

bool DeleteWhiteboard(const base::FilePath& dir, const std::string& id) {
  if (!IsWhiteboardId(id)) {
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
  return base::CreateDirectory(folder) &&
         base::WriteFile(folder.AppendASCII(name), png);
}

std::optional<std::vector<uint8_t>> ReadWhiteboardImage(const base::FilePath& dir,
                                                   const std::string& id,
                                                   const std::string& name) {
  if (!IsWhiteboardId(id) || !IsWhiteboardImage(name)) {
    return std::nullopt;
  }
  const base::FilePath path = dir.AppendASCII(id).AppendASCII(name);
  std::optional<int64_t> size = base::GetFileSize(path);
  if (!size || *size <= 0 || static_cast<uint64_t>(*size) > kLargestImage) {
    return std::nullopt;
  }
  return base::ReadFileToBytes(path);
}

}  // namespace yozora
