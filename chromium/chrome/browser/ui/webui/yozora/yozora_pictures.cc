// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_pictures.h"

#include <sys/stat.h>

#include <algorithm>
#include <deque>
#include <utility>

#include "base/base64.h"
#include "base/containers/lru_cache.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/no_destructor.h"
#include "base/strings/string_util.h"
#include "base/task/thread_pool.h"
#include "services/data_decoder/public/cpp/data_decoder.h"
#include "services/data_decoder/public/cpp/decode_image.h"
#include "skia/ext/image_operations.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "third_party/skia/include/core/SkRect.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/geometry/size.h"

namespace yozora {
namespace {

constexpr int kPixels = 72;
// Larger files get no thumbnail.
constexpr off_t kLargestFile = 64 * 1024 * 1024;
// The size limit of the decoded bitmap in bytes. The decoder halves an image
// until it fits, which leaves a few hundred pixels per side.
constexpr uint64_t kLargestDecoded = 512 * 1024;
constexpr size_t kRemembered = 300;

using Bytes = std::optional<std::vector<uint8_t>>;

Bytes ReadImage(const base::FilePath& path) {
  struct stat file;
  // Reading a dataless file would download it from iCloud.
  if (stat(path.value().c_str(), &file) != 0 || !S_ISREG(file.st_mode) ||
      file.st_size <= 0 || file.st_size > kLargestFile ||
      (file.st_flags & SF_DATALESS)) {
    return std::nullopt;
  }
  return base::ReadFileToBytes(path);
}

template <typename Read>
void OffThread(Read read, base::OnceCallback<void(Bytes)> done) {
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      std::move(read), std::move(done));
}

// Decodes one image at a time. Never destroyed.
class Pictures {
 public:
  struct Request {
    base::FilePath path;
    // The cache key. Empty if the result is not cached.
    std::string key;
    base::OnceCallback<void(Bytes)> got;
  };

  static Pictures& Get() {
    static base::NoDestructor<Pictures> pictures;
    return *pictures;
  }

  void Read(Request request, bool first) {
    if (const auto made = made_.Get(request.key); made != made_.end()) {
      std::move(request.got).Run(made->second);
      return;
    }
    if (first) {
      waiting_.push_front(std::move(request));
    } else {
      waiting_.push_back(std::move(request));
    }
    Next();
  }

 private:
  void Next() {
    if (current_ || waiting_.empty()) {
      return;
    }
    current_ = std::move(waiting_.front());
    waiting_.pop_front();
    OffThread(base::BindOnce(&ReadImage, current_->path),
              base::BindOnce(&Pictures::Decode, base::Unretained(this)));
  }

  void Decode(Bytes file) {
    if (!file) {
      Finish(std::nullopt);
      return;
    }
    data_decoder::DecodeImage(
        &decoder_, *file, data_decoder::mojom::ImageCodec::kDefault,
        /*shrink_to_fit=*/true, kLargestDecoded, gfx::Size(),
        base::BindOnce(&Pictures::Shrink, base::Unretained(this)));
  }

  void Shrink(const SkBitmap& image) {
    OffThread(base::BindOnce(&SmallPicture, image),
              base::BindOnce(&Pictures::Finish, base::Unretained(this)));
  }

  void Finish(Bytes picture) {
    Request done = std::move(*current_);
    current_.reset();
    Next();
    if (picture && !done.key.empty()) {
      made_.Put(done.key, *picture);
    }
    std::move(done.got).Run(std::move(picture));
  }

  // Its process exits by itself when idle.
  data_decoder::DataDecoder decoder_;
  std::deque<Request> waiting_;
  std::optional<Request> current_;
  base::LRUCache<std::string, std::vector<uint8_t>> made_{kRemembered};
};

}  // namespace

bool IsPictureName(std::string_view name) {
  constexpr std::string_view kEndings[] = {".jpg",  ".jpeg", ".png", ".gif",
                                           ".webp", ".avif", ".bmp"};
  return std::ranges::any_of(kEndings, [&](std::string_view ending) {
    return base::EndsWith(name, ending, base::CompareCase::INSENSITIVE_ASCII);
  });
}

std::optional<std::vector<uint8_t>> SmallPicture(const SkBitmap& image) {
  const int side = std::min(image.width(), image.height());
  SkBitmap middle;
  if (image.drawsNothing() ||
      !image.extractSubset(
          &middle, SkIRect::MakeXYWH((image.width() - side) / 2,
                                     (image.height() - side) / 2, side, side))) {
    return std::nullopt;
  }
  if (side > kPixels) {
    middle = skia::ImageOperations::Resize(
        middle, skia::ImageOperations::RESIZE_LANCZOS3, kPixels, kPixels);
  }
  return gfx::PNGCodec::EncodeBGRASkBitmap(middle,
                                           /*discard_transparency=*/false);
}

void ReadPicture(
    const base::FilePath& path,
    const std::string& version,
    bool first,
    base::OnceCallback<void(std::optional<std::vector<uint8_t>>)> got) {
  if (!IsPictureName(path.BaseName().AsUTF8Unsafe())) {
    std::move(got).Run(std::nullopt);
    return;
  }
  Pictures::Get().Read({.path = path,
                        .key = version.empty() ? std::string()
                                               : path.value() + "\n" + version,
                        .got = std::move(got)},
                       first);
}

std::string PictureUrl(const std::vector<uint8_t>& png) {
  return "data:image/png;base64," + base::Base64Encode(png);
}

}  // namespace yozora
