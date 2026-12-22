// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef EXTENSIONS_COMMON_YOZORA_UBLOCK_ORIGIN_ID_H_
#define EXTENSIONS_COMMON_YOZORA_UBLOCK_ORIGIN_ID_H_

// The id of the uBlock Origin that comes with Yozora: the one its public key
// gives (see chrome/browser/extensions/yozora_ublock_origin.h, which has the
// rest). It is here because code under extensions/ asks for it too, and that
// code cannot take a header from chrome/.

namespace yozora {

inline constexpr char kUBlockOriginId[] = "ncmpilanfjcjfimkboaofipndnpjhnii";

}  // namespace yozora

#endif  // EXTENSIONS_COMMON_YOZORA_UBLOCK_ORIGIN_ID_H_
