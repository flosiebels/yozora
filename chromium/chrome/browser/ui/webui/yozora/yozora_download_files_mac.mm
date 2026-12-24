// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"

#import <AppKit/AppKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

#include <algorithm>
#include <array>

#include "base/apple/foundation_util.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/stringprintf.h"
#include "base/strings/sys_string_conversions.h"

namespace yozora {
namespace {

constexpr std::array<const char*, 5> kUnits = {"bytes", "KB", "MB", "GB", "TB"};

size_t UnitOf(int64_t bytes) {
  size_t unit = 0;
  // Rounded as it is shown, so that nothing is ever "1000 KB".
  for (double n = bytes; n >= 999.5 && unit + 1 < kUnits.size(); n /= 1000) {
    ++unit;
  }
  return unit;
}

std::string In(int64_t bytes, size_t unit) {
  double n = bytes;
  for (size_t i = 0; i < unit; ++i) {
    n /= 1000;
  }
  // One decimal while it says something: "2.4", but "24" and "2".
  if (unit > 0 && n < 9.95) {
    std::string text = base::StringPrintf("%.1f", n);
    return text.ends_with(".0") ? text.substr(0, text.size() - 2) : text;
  }
  return base::StringPrintf("%.0f", n);
}

bool IsDenied(NSError* error) {
  for (; error; error = error.userInfo[NSUnderlyingErrorKey]) {
    if (([error.domain isEqualToString:NSCocoaErrorDomain] &&
         error.code == NSFileReadNoPermissionError) ||
        ([error.domain isEqualToString:NSPOSIXErrorDomain] &&
         (error.code == EPERM || error.code == EACCES))) {
      return true;
    }
  }
  return false;
}

NSArray<NSURL*>* Contents(NSURL* dir,
                          NSArray<NSURLResourceKey>* keys,
                          NSError** error) {
  return [NSFileManager.defaultManager
        contentsOfDirectoryAtURL:dir
      includingPropertiesForKeys:keys
                         options:NSDirectoryEnumerationSkipsHiddenFiles
                           error:error];
}

}  // namespace

DownloadListing ReadDownloadFiles(const base::FilePath& dir) {
  DownloadListing listing;
  @autoreleasepool {
    NSArray<NSURLResourceKey>* keys = @[
      NSURLIsDirectoryKey, NSURLIsPackageKey, NSURLFileSizeKey,
      NSURLAddedToDirectoryDateKey, NSURLCreationDateKey
    ];
    NSError* error = nil;
    NSURL* folder = base::apple::FilePathToNSURL(dir);
    NSArray<NSURL*>* contents = folder ? Contents(folder, keys, &error) : nil;
    if (!contents) {
      listing.allowed = !IsDenied(error);
      return listing;
    }
    for (NSURL* url in contents) {
      DownloadFile file;
      // As it is on the disk. A path made from the URL has its accents apart.
      file.name = base::SysNSStringToUTF8(url.lastPathComponent);
      NSDictionary<NSURLResourceKey, id>* values =
          [url resourceValuesForKeys:keys error:nil];
      // Gone since the folder was read.
      if (!values || !IsDownloadName(file.name)) {
        continue;
      }
      file.directory = [values[NSURLIsDirectoryKey] boolValue];
      if (!file.directory) {
        file.size = [values[NSURLFileSizeKey] longLongValue];
      } else if (![values[NSURLIsPackageKey] boolValue]) {
        if (NSArray* inside = Contents(url, @[], nil)) {
          file.items = static_cast<int>(inside.count);
        }
      }
      // Not every kind of disk notes when a file was added.
      NSDate* added =
          values[NSURLAddedToDirectoryDateKey] ?: values[NSURLCreationDateKey];
      if (added) {
        file.added = base::Time::FromNSDate(added);
      }
      listing.files.push_back(std::move(file));
    }
  }
  std::ranges::sort(listing.files, [](const auto& a, const auto& b) {
    return a.added != b.added ? a.added > b.added : a.name < b.name;
  });
  return listing;
}

bool IsDownloadName(std::string_view name) {
  return !name.empty() && name.size() <= 1024 && name.front() != '.' &&
         name.find('/') == std::string_view::npos &&
         name.find('\0') == std::string_view::npos;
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
    NSBitmapImageRep* bitmap = [[NSBitmapImageRep alloc]
        initWithBitmapDataPlanes:nullptr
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

bool MoveDownloadToTrash(const base::FilePath& path) {
  @autoreleasepool {
    NSURL* url = base::apple::FilePathToNSURL(path);
    return url && [NSFileManager.defaultManager trashItemAtURL:url
                                              resultingItemURL:nil
                                                         error:nil];
  }
}

std::string DownloadSize(int64_t bytes) {
  bytes = std::max<int64_t>(bytes, 0);
  if (bytes == 1) {
    return "1 byte";
  }
  const size_t unit = UnitOf(bytes);
  return In(bytes, unit) + " " + kUnits[unit];
}

std::string DownloadProgress(int64_t received, int64_t total) {
  if (total <= 0) {
    return DownloadSize(received);
  }
  received = std::clamp<int64_t>(received, 0, total);
  // Not done until the browser says so.
  const int percent = static_cast<int>(
      std::min(99.0, 100.0 * static_cast<double>(received) / total));
  const size_t unit = UnitOf(total);
  return base::NumberToString(percent) + "% · " + In(received, unit) + " of " +
         DownloadSize(total);
}

}  // namespace yozora
