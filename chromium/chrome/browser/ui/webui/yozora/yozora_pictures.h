// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PICTURES_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PICTURES_H_

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/callback.h"

class SkBitmap;

namespace yozora {

// Suffix of a file-icon/ URL that requests a thumbnail instead of the Finder
// icon.
inline constexpr char kPictureMark[] = "&picture";

// Whether `name` has the extension of an image format that gets thumbnails.
bool IsPictureName(std::string_view name);

// The center of `image` as a square PNG of up to 72 x 72 pixels, which is 36
// points at 2x.
std::optional<std::vector<uint8_t>> SmallPicture(const SkBitmap& image);

// Runs `got` with a thumbnail of the image at `path`, or with nullopt if there
// is none. Downloaded images are untrusted, so they are decoded in the
// sandboxed data decoder process, one at a time. `first` puts the request at
// the front of the queue. The thumbnail is cached if `version` is not empty,
// which has to change with the file. Must be called on the UI thread.
void ReadPicture(
    const base::FilePath& path,
    const std::string& version,
    bool first,
    base::OnceCallback<void(std::optional<std::vector<uint8_t>>)> got);

// Encodes a PNG as a data: URL.
std::string PictureUrl(const std::vector<uint8_t>& png);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PICTURES_H_
