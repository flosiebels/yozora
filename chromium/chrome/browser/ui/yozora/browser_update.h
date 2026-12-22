// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_BROWSER_UPDATE_H_
#define CHROME_BROWSER_UI_YOZORA_BROWSER_UPDATE_H_

#include <string>

namespace yozora {

// Shared by all windows.
struct BrowserUpdate {
  enum class Stage {
    kNone,      // Nothing to show.
    kChecking,  // Only for a check that someone asked for, as the next two.
    kCurrent,
    kFailed,
    kAvailable,
    kDownloading,
    kUnpacking,
    kPreparing,
    kReady,
    kInstalling,
  };

  // Of the release that was found. For kCurrent, of this one.
  std::string version;
  Stage stage = Stage::kNone;
  std::string download_size;  // Formatted archive size, if known.
  std::string problem;        // Why it failed, in Sparkle's words.
  bool can_act = false;       // Whether a click does something now.
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_YOZORA_BROWSER_UPDATE_H_
