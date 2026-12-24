// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_TRANSLATIONS_H_
#define CHROME_BROWSER_UI_YOZORA_TRANSLATIONS_H_

#include <stdint.h>

#include <string_view>

#include "base/containers/span.h"

namespace yozora {

// One of the files in the folder translations, packed with gzip.
struct TranslationFile {
  std::string_view language;
  base::span<const uint8_t> json;
};

// Written by pack_translations.py.
base::span<const TranslationFile> TranslationFiles();

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_YOZORA_TRANSLATIONS_H_
