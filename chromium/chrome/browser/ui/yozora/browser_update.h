// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_BROWSER_UPDATE_H_
#define CHROME_BROWSER_UI_YOZORA_BROWSER_UPDATE_H_

#include <string>

namespace yozora {

// Shared by all windows. Sparkle can find an update before it can present it.
struct BrowserUpdate {
  enum class Stage {
    kAvailable,
    kDownloading,
    kUnpacking,
    kPreparing,
    kReady,
    kInstalling,
  };

  std::string version;  // Empty until Sparkle finds a compatible release.
  Stage stage = Stage::kAvailable;
  std::string download_size;  // Formatted archive size, if known.
  bool can_show = false;
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_YOZORA_BROWSER_UPDATE_H_
