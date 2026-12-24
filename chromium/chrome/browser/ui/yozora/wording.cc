// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/wording.h"

#include <algorithm>
#include <map>
#include <memory>
#include <optional>

#include "base/check.h"
#include "base/i18n/number_formatting.h"
#include "base/i18n/rtl.h"
#include "base/json/json_reader.h"
#include "base/no_destructor.h"
#include "base/strings/utf_string_conversions.h"
#include "base/synchronization/lock.h"
#include "base/values.h"
#include "chrome/browser/ui/yozora/translations.h"
#include "third_party/icu/source/i18n/unicode/plurrule.h"
#include "third_party/zlib/google/compression_utils.h"

namespace yozora {
namespace {

// The file for a locale. One for a region that has none of its own gets that
// of its language. Null for English, and for a language without a file.
const TranslationFile* FileFor(std::string_view locale) {
  while (true) {
    const auto files = TranslationFiles();
    const auto found =
        std::ranges::find(files, locale, &TranslationFile::language);
    if (found != files.end())
      return &*found;
    const size_t dash = locale.rfind('-');
    if (dash == std::string_view::npos)
      return nullptr;
    locale = locale.substr(0, dash);
  }
}

std::string Unpack(const TranslationFile& file) {
  std::string json;
  CHECK(compression::GzipUncompress(file.json, &json));
  return json;
}

// Read when the first text is needed, and kept. Texts are also needed away from
// the main thread, where whiteboards are written.
const base::DictValue* Texts() {
  const auto* file = FileFor(base::i18n::GetConfiguredLocale());
  if (!file)
    return nullptr;
  static base::NoDestructor<base::Lock> lock;
  static base::NoDestructor<
      std::map<std::string_view, std::unique_ptr<base::DictValue>>>
      read;
  base::AutoLock hold(*lock);
  auto& texts = (*read)[file->language];
  if (!texts) {
    auto parsed =
        base::JSONReader::ReadDict(Unpack(*file), base::JSON_PARSE_RFC);
    CHECK(parsed);
    texts = std::make_unique<base::DictValue>(std::move(*parsed));
  }
  return texts.get();
}

std::string Fill(std::string_view text, Values values) {
  std::string filled;
  for (const auto& piece : Pieces(text)) {
    const auto value = std::ranges::find(
        values, std::string_view(piece.text),
        &std::pair<std::string_view, std::string_view>::first);
    if (!piece.placeholder)
      filled += piece.text;
    else if (value != values.end())
      filled += value->second;
    else
      filled += "{" + piece.text + "}";
  }
  return filled;
}

// Which form of a text goes with a number, in the names that Unicode has.
std::string PluralForm(size_t count) {
  UErrorCode status = U_ZERO_ERROR;
  const std::unique_ptr<icu::PluralRules> rules(
      icu::PluralRules::forLocale(icu::Locale::getDefault(), status));
  std::string form;
  if (U_SUCCESS(status))
    rules->select(static_cast<double>(count)).toUTF8String(form);
  return form;
}

}  // namespace

std::string Say(std::string_view english, Values values) {
  const auto* texts = Texts();
  const auto* translated = texts ? texts->FindString(english) : nullptr;
  const std::string_view text = translated ? *translated : english;
  return values.size() ? Fill(text, values) : std::string(text);
}

std::string SayCount(std::string_view one,
                     std::string_view many,
                     size_t count,
                     Values values) {
  std::string text(count == 1 ? one : many);
  const auto* texts = Texts();
  if (const auto* forms = texts ? texts->FindDict(many) : nullptr) {
    const auto* form = forms->FindString(PluralForm(count));
    if (!form)
      form = forms->FindString("other");
    if (form)
      text = *form;
  }
  return Fill(Fill(text, {{"count", base::UTF16ToUTF8(base::FormatNumber(
                                        static_cast<int64_t>(count)))}}),
              values);
}

std::string Percent(int number) {
  return base::UTF16ToUTF8(base::FormatPercent(number));
}

std::vector<Piece> Pieces(std::string_view text) {
  std::vector<Piece> pieces;
  while (!text.empty()) {
    const size_t open = text.find('{');
    const size_t close =
        open == std::string_view::npos ? open : text.find('}', open);
    if (close == std::string_view::npos) {
      pieces.push_back({std::string(text)});
      break;
    }
    if (open)
      pieces.push_back({std::string(text.substr(0, open))});
    pieces.push_back(
        {std::string(text.substr(open + 1, close - open - 1)), true});
    text.remove_prefix(close + 1);
  }
  return pieces;
}

std::string TextLanguage() {
  return base::i18n::GetConfiguredLocale();
}

std::string Translations() {
  const auto* file = FileFor(base::i18n::GetConfiguredLocale());
  return file ? Unpack(*file) : "{}";
}

}  // namespace yozora
