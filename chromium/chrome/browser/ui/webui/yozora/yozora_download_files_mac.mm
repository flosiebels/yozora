// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"

#import <AppKit/AppKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <errno.h>
#include <sys/stat.h>

#include <algorithm>
#include <array>

#include "base/apple/foundation_util.h"
#include "base/strings/string_util.h"
#include "base/strings/sys_string_conversions.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "third_party/icu/source/i18n/unicode/measunit.h"
#include "third_party/icu/source/i18n/unicode/numberformatter.h"

namespace yozora {
namespace {

constexpr size_t kUnits = 5;

size_t UnitOf(int64_t bytes) {
  size_t unit = 0;
  // Rounded as it is shown, so that nothing is ever "1000 KB".
  for (double n = bytes; n >= 999.5 && unit + 1 < kUnits; n /= 1000) {
    ++unit;
  }
  return unit;
}

// A number of a unit, the way it is written in the language of the browser.
std::string In(int64_t bytes, size_t unit, bool with_unit) {
  double n = bytes;
  for (size_t i = 0; i < unit; ++i) {
    n /= 1000;
  }
  // One decimal while it says something: "2.4", but "24" and "2".
  const int decimals = unit > 0 && n < 9.95 ? 1 : 0;
  auto format =
      icu::number::NumberFormatter::withLocale(icu::Locale::getDefault())
          .precision(icu::number::Precision::maxFraction(decimals))
          .roundingMode(UNUM_ROUND_HALFEVEN);
  if (with_unit) {
    const std::array<icu::MeasureUnit, kUnits> units = {
        icu::MeasureUnit::getByte(), icu::MeasureUnit::getKilobyte(),
        icu::MeasureUnit::getMegabyte(), icu::MeasureUnit::getGigabyte(),
        icu::MeasureUnit::getTerabyte()};
    format = format.unit(units[unit])
                 .unitWidth(unit ? UNUM_UNIT_WIDTH_SHORT
                                 : UNUM_UNIT_WIDTH_FULL_NAME);
  }
  UErrorCode status = U_ZERO_ERROR;
  std::string text;
  format.formatDouble(n, status).toString(status).toUTF8String(text);
  // Finder has a large K.
  base::ReplaceSubstringsAfterOffset(&text, 0, "kB", "KB");
  return text;
}

}  // namespace

std::vector<DownloadFile> ReadDownloadFiles(
    const std::vector<base::FilePath>& paths) {
  std::vector<DownloadFile> files;
  files.reserve(paths.size());
  for (const auto& path : paths) {
    DownloadFile file;
    struct stat info;
    if (stat(path.value().c_str(), &info) != 0) {
      // Any other error does not mean that the file is gone.
      file.missing = errno == ENOENT || errno == ENOTDIR;
    } else if (S_ISREG(info.st_mode)) {
      file.size = info.st_size;
    }
    files.push_back(file);
  }
  return files;
}

std::optional<std::vector<uint8_t>> ReadDownloadIcon(
    const base::FilePath& path) {
  // Large enough for 26 points on a Retina display.
  constexpr int kPixels = 64;
  @autoreleasepool {
    NSString* file = base::apple::FilePathToNSString(path);
    NSImage* icon = nil;
    if ([NSFileManager.defaultManager fileExistsAtPath:file]) {
      icon = [NSWorkspace.sharedWorkspace iconForFile:file];
    } else {
      UTType* type =
          [UTType typeWithFilenameExtension:file.pathExtension] ?: UTTypeData;
      icon = [NSWorkspace.sharedWorkspace iconForContentType:type];
    }
    NSBitmapImageRep* bitmap =
        [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:nullptr
                                                pixelsWide:kPixels
                                                pixelsHigh:kPixels
                                             bitsPerSample:8
                                           samplesPerPixel:4
                                                  hasAlpha:YES
                                                  isPlanar:NO
                                            colorSpaceName:NSDeviceRGBColorSpace
                                               bytesPerRow:0
                                              bitsPerPixel:0];
    NSGraphicsContext* context =
        [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
    if (!icon || !context) {
      return std::nullopt;
    }
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = context;
    context.imageInterpolation = NSImageInterpolationHigh;
    [icon drawInRect:NSMakeRect(0, 0, kPixels, kPixels)
            fromRect:NSZeroRect
           operation:NSCompositingOperationCopy
            fraction:1];
    [NSGraphicsContext restoreGraphicsState];
    NSData* png = [bitmap representationUsingType:NSBitmapImageFileTypePNG
                                       properties:@{}];
    if (!png.length) {
      return std::nullopt;
    }
    const auto bytes = base::apple::NSDataToSpan(png);
    return std::vector<uint8_t>(bytes.begin(), bytes.end());
  }
}

std::string DownloadSize(int64_t bytes) {
  bytes = std::max<int64_t>(bytes, 0);
  return In(bytes, UnitOf(bytes), true);
}

std::string DownloadProgress(int64_t received, int64_t total) {
  if (total <= 0) {
    return DownloadSize(received);
  }
  received = std::clamp<int64_t>(received, 0, total);
  return Say("{received} of {size}",
             {{"received", In(received, UnitOf(total), false)},
              {"size", DownloadSize(total)}});
}

}  // namespace yozora
