// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_version.h"

#import <Foundation/Foundation.h>

#include "base/apple/bundle_locations.h"
#include "base/apple/foundation_util.h"
#include "base/strings/strcat.h"
#include "base/strings/sys_string_conversions.h"
#include "components/version_info/version_info.h"

namespace yozora {

std::string PackagedVersion() {
  const std::string version =
      base::SysNSStringToUTF8(base::apple::ObjCCast<NSString>(
          [base::apple::OuterBundle()
              objectForInfoDictionaryKey:@"CFBundleShortVersionString"]));
  // The build writes Chromium's version there; packaging puts Yozora's in
  // its place, and keeps Chromium's under a name of its own.
  return version == version_info::GetVersionNumber() ? std::string() : version;
}

std::string VersionForDisplay() {
  const std::string own = PackagedVersion();
  if (own.empty()) {
    return std::string(version_info::GetVersionNumber());
  }
  return base::StrCat(
      {own, " (Chromium ", version_info::GetVersionNumber(), ")"});
}

}  // namespace yozora
