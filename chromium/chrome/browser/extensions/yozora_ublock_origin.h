// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_EXTENSIONS_YOZORA_UBLOCK_ORIGIN_H_
#define CHROME_BROWSER_EXTENSIONS_YOZORA_UBLOCK_ORIGIN_H_

// The id that the key below gives: yozora::kUBlockOriginId.
#include "extensions/common/yozora_ublock_origin_id.h"

// uBlock Origin comes with Yozora. It is the extension as its author
// publishes it, unchanged, and the browser loads it as one of its own: a
// component extension, there from the first start, which the user did not
// install and cannot remove. It is listed with the extensions the user
// installed all the same (see ui_util::ShouldDisplayInExtensionSettings). Its files lie in a folder of the app's
// resources (see ComponentLoader::AddUBlockOrigin).

namespace yozora {

// The folder, within the app's resources.
inline constexpr char kUBlockOriginFolder[] = "ublock_origin";

// An extension's id is worked out from its public key, and one that comes
// with the browser has to have a key. This one was made for Yozora's copy of
// uBlock Origin, so that the copy has an id of its own: not the id of the
// uBlock Origin in the Chrome Web Store, which a user may install beside it.
// Nothing is signed with it, and no private key is kept.
inline constexpr char kUBlockOriginPublicKey[] =
    "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArqi4nvUxthUQhJ09suzl"
    "C2ldCsG1+/bkM9w7s04ypc8HIGRpVdSnh4SgFgH1H0sEiC8JnpzUCBGZ1ombENLy"
    "0bQ7+yVr3VNZ0kTvPtJYRfP6xXIj7FRxz4cyxRhyYjFJgezEoSBWTP+bmjbBTS7K"
    "lJlxreUEU+1GGCMwJ/dlPO9hJ0YxAMRz3QhHj7gzwabffp1t9ldsWsWQBbqNWsuR"
    "WdeKNXgHCL+INPh0Ztzka3tzmZbbnZZoBpkvekt7/gNOVFT6WqOTfrVYle4vRu07"
    "VynecQQn7N/Sj7OlNtVsu0OcAJlb8t5fBe7XzlHjapYXiqTUDJ94LVYjmonpevc+"
    "TwIDAQAB";

}  // namespace yozora

#endif  // CHROME_BROWSER_EXTENSIONS_YOZORA_UBLOCK_ORIGIN_H_
