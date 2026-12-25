// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOAD_FILES_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOAD_FILES_H_

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include "base/files/file_path.h"

namespace yozora {

// What is on the disk at the path of a download. Everything here except the two
// functions that format sizes reads the disk, and has to run where that is
// allowed.
struct DownloadFile {
  // The file was deleted, moved or renamed.
  bool missing = false;
  // In bytes. None if the file is missing or cannot be read.
  std::optional<int64_t> size;

  bool operator==(const DownloadFile&) const = default;
};

// One result for each path, in the same order.
std::vector<DownloadFile> ReadDownloadFiles(
    const std::vector<base::FilePath>& paths);

// The icon Finder shows, as a PNG. By its extension if it is not there yet.
std::optional<std::vector<uint8_t>> ReadDownloadIcon(
    const base::FilePath& path);

// "2.4 MB", counted in thousands as Finder does.
std::string DownloadSize(int64_t bytes);
// "269 of 420 MB", or only the received size if the total is unknown.
std::string DownloadProgress(int64_t received, int64_t total);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOAD_FILES_H_
