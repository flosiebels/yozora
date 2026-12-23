// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_WORDING_H_
#define CHROME_BROWSER_UI_YOZORA_WORDING_H_

#include <stddef.h>

#include <initializer_list>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace yozora {

// Yozora's own texts are written in English where they are used. The folder
// translations has a file for every other language of the browser, which finds
// them by the English text. Chromium's texts have their own translations.
//
// A text is always a whole one, never a piece to put together, as the order of
// words differs between languages. What is filled in has a {name}.
using Values =
    std::initializer_list<std::pair<std::string_view, std::string_view>>;

// The text in the language of the browser, which is the one it started with.
std::string Say(std::string_view english, Values values = {});

// The same for a text with a {count} in it, which many languages have more than
// two forms of. The translations find it by the English text for many.
std::string SayCount(std::string_view one,
                     std::string_view many,
                     size_t count,
                     Values values = {});

// 12 as "12%", the way it is written in the language of the browser.
std::string Percent(int number);

// A text in the order it is read in, for one that has more than words in it.
struct Piece {
  std::string text;
  // Whether this is the name of something to fill in.
  bool placeholder = false;
};
std::vector<Piece> Pieces(std::string_view text);

// The language of the browser, such as "pt-BR", and all of its texts as JSON.
// For the pages, whose language.ts does the same as the above.
std::string Language();
std::string Translations();

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_YOZORA_WORDING_H_
