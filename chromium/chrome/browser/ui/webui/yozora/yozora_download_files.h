// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOAD_FILES_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOAD_FILES_H_

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/files/file_path.h"
#include "base/time/time.h"

namespace yozora {

// What is in the Downloads folder, whichever app put it there. Everything
// here but the two that make text reads the disk, and has to be run where
// that is allowed.
struct DownloadFile {
  std::string name;
  // A folder, or an app or document that is one inside.
  bool directory = false;
  // In bytes. None for a directory.
  std::optional<int64_t> size;
  // What a folder shows in Finder. None for anything else.
  std::optional<int> items;
  // When it came into the folder, as in Finder's "Date Added".
  base::Time added;

  bool operator==(const DownloadFile&) const = default;
};

struct DownloadListing {
  // False if macOS does not let Yozora see the folder.
  bool allowed = true;
  // Newest first, without hidden files.
  std::vector<DownloadFile> files;
};

DownloadListing ReadDownloadFiles(const base::FilePath& dir);

// Whether `name` can be something in the folder itself: no name leads out of
// it, or to a hidden file.
bool IsDownloadName(std::string_view name);

// The icon Finder shows, as a PNG. By its extension if it is not there yet.
std::optional<std::vector<uint8_t>> ReadDownloadIcon(
    const base::FilePath& path);

// The display name of a folder in Finder, which can be localized.
std::string FolderName(const base::FilePath& dir);

// Finder's Trash, from where it can be put back.
bool MoveDownloadToTrash(const base::FilePath& path);

// "2.4 MB", counted in thousands as Finder does.
std::string DownloadSize(int64_t bytes);
// "269 of 420 MB", or only the received size if the total is unknown.
std::string DownloadProgress(int64_t received, int64_t total);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOAD_FILES_H_
