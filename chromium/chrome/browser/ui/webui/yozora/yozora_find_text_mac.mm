// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_find_text.h"

#include "base/strings/sys_string_conversions.h"
#import "ui/base/cocoa/find_pasteboard.h"

namespace yozora {

std::string SharedFindText() {
  return base::SysNSStringToUTF8([[FindPasteboard sharedInstance] findText]);
}

void SetSharedFindText(const std::string& text) {
  [[FindPasteboard sharedInstance] setFindText:base::SysUTF8ToNSString(text)];
}

}  // namespace yozora
