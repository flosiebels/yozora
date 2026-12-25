// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/address.h"

#include <algorithm>
#include <utility>
#include "base/i18n/case_conversion.h"
#include "base/strings/escape.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "url/url_constants.h"

namespace yozora {
namespace {
constexpr std::string_view kOwnPage = "chrome://yozora-shell/tab.html?";

constexpr BuiltInPage kPages[] = {
    {"yozora://settings", "Settings", "⌘,", "preferences options"},
    {"yozora://settings/appearance", "Appearance", "", "change themes"},
    {"yozora://settings/help", "About Yozora", "", "version updates"},
    {"yozora://changelog", "What’s New", "",
     "what's whats show changelog changes release notes"},
    {"yozora://welcome", "Welcome", "", "show page"},
    {"yozora://library", "Library", "", "show files captures"},
    {"yozora://archive", "Archived Tabs", "", "show"},
    {"yozora://whiteboards", "Whiteboards", "⌥⌘E", "show boards"},
    {"yozora://history", "History", "⌘Y", "show"},
    {"yozora://bookmarks", "Bookmarks", "⌥⌘B", "show"},
    {"yozora://downloads", "Downloads", "⇧⌘J", "show all"},
    {"yozora://extensions", "Extensions", "", "show add-ons addons"},
    {"yozora://password-manager/passwords", "Passwords", "", "show manager"},
};

std::string OwnTitle(std::string_view name) {
  if (name == "library")
    return Say("Library");
  if (name == "archive")
    return Say("Archived Tabs");
  if (name == "downloads")
    return Say("Downloads");
  if (name == "changelog")
    return Say("What’s New");
  if (name == "welcome")
    return Say("Welcome");
  if (name == "whiteboards")
    return Say("Whiteboards");
  return {};
}

// A board id in the fragment selects content within the Whiteboards page.
// Keep the address of the page stable while switching boards.
std::string OwnName(const GURL& url) {
  if (url.spec().starts_with(kOwnPage)) {
    for (auto part :
         base::SplitStringPiece(url.query(), "&", base::KEEP_WHITESPACE,
                                base::SPLIT_WANT_NONEMPTY)) {
      if (part.starts_with("page=")) {
        auto name = base::UnescapeURLComponent(part.substr(5),
                                               base::UnescapeRule::NORMAL);
        return OwnTitle(name).empty() ? std::string() : name;
      }
    }
  }
  return {};
}

// Preserve the escaped spelling on malformed input. Both controls send the
// resulting text to the renderer as UTF-8.
std::string Readable(std::string_view text, base::UnescapeRule::Type rules) {
  auto decoded = base::UnescapeURLComponent(text, rules);
  if (!base::IsStringUTF8(decoded))
    return std::string(text);
  return decoded;
}
}  // namespace

std::string BuiltInPage::title() const {
  return Say(english);
}

std::string Lowercase(std::string_view text) {
  if (base::IsStringASCII(text))
    return base::ToLowerASCII(text);
  return base::UTF16ToUTF8(base::i18n::ToLower(base::UTF8ToUTF16(text)));
}

bool MatchesWords(std::string_view text,
                  const std::vector<std::string>& words) {
  auto parts = base::SplitString(text, " ", base::TRIM_WHITESPACE,
                                 base::SPLIT_WANT_NONEMPTY);
  // Each by itself: in Turkish, the I of an English word is not a Turkish one.
  for (auto& part : parts)
    part = Lowercase(part);
  return std::ranges::all_of(words, [&](const auto& word) {
    return std::ranges::any_of(parts, [&](const auto& part) {
      return part.starts_with(word) ||
             (!base::IsStringASCII(word) && part.contains(word));
    });
  });
}

std::vector<BuiltInPage> MatchingPages(const std::vector<std::string>& words) {
  std::vector<BuiltInPage> matches;
  if (words.empty() || (words.size() == 1 && words[0].size() < 2))
    return matches;
  for (const auto& page : kPages) {
    // Its English name finds a page in every language.
    if (MatchesWords(page.title() + " " + std::string(page.english) + " " +
                         std::string(page.words),
                     words))
      matches.push_back(page);
  }
  std::ranges::stable_sort(matches, {}, [&](const auto& page) {
    return !Lowercase(page.title()).starts_with(words[0]);
  });
  return matches;
}

bool IsSamePage(const GURL& first, const GURL& second) {
  if (!first.SchemeIs("chrome") || !second.SchemeIs("chrome") ||
      first.host() != second.host())
    return false;
  // Yozora's own pages have one host between them.
  if (const auto name = OwnName(first); !name.empty())
    return name == OwnName(second);
  return std::ranges::any_of(kPages, [&](const auto& page) {
    auto address = page.address.substr(std::string_view("yozora://").size());
    return address.substr(0, address.find('/')) == first.host();
  });
}

bool IsPlaceholder(const GURL& url, bool spare) {
  if (spare && (url.is_empty() || url.IsAboutBlank()))
    return true;
  return url.SchemeIs("chrome") &&
         (url.host() == "newtab" || url.host() == "new-tab-page" ||
          url.host() == "new-tab-page-third-party");
}

std::string EditUrl(const GURL& url) {
  if (!url.is_valid() || url.IsAboutBlank())
    return {};
  if (auto page = OwnName(url); !page.empty())
    return "yozora://" + page;
  std::string text = url.spec();
  if (url.SchemeIs("https"))
    text.erase(0, 8);
  if (url.SchemeIs("chrome") && OwnTitle(url.host()).empty())
    text.replace(0, 6, "yozora");
  if (url.path() == "/" && !url.has_query() && !url.has_ref() &&
      text.ends_with('/'))
    text.pop_back();
  // The old field used decodeURI. Include its unreserved punctuation,
  // while keeping encoded delimiters, controls and spoofing characters
  // protected by Chromium's URL decoder.
  size_t end = 0;
  for (size_t i = 0; i < text.size(); ++i) {
    if (text[i] == '%' && i + 2 < text.size() &&
        base::IsHexDigit(text[i + 1]) && base::IsHexDigit(text[i + 2])) {
      const auto value =
          static_cast<char>(base::HexDigitToInt(text[i + 1]) * 16 +
                            base::HexDigitToInt(text[i + 2]));
      if (std::string_view("!'()*.").contains(value)) {
        text[end++] = value;
        i += 2;
        continue;
      }
    }
    text[end++] = text[i];
  }
  text.resize(end);
  return Readable(text,
                  base::UnescapeRule::NORMAL | base::UnescapeRule::SPACES);
}

std::string LinkPreview(const GURL& url) {
  // The target comes from a page. Bound it before decoding or sending it
  // with every frame, just as the old status label did. The address field
  // and navigation still use the full URL.
  constexpr size_t kMaxLinkLength = 2000;
  if (!url.is_valid() || url.spec().size() <= kMaxLinkLength)
    return EditUrl(url);
  return EditUrl(GURL(url.spec().substr(0, kMaxLinkLength) + "…"));
}

std::string SidebarAddress(const GURL& url) {
  if (!url.is_valid() || url.IsAboutBlank())
    return {};
  if (url.SchemeIs("chrome")) {
    if (auto page = OwnName(url); !page.empty())
      return OwnTitle(page);
    if (url.host() == "settings")
      return Say("Settings");
    return (OwnTitle(url.host()).empty() ? "yozora://" : "chrome://") +
           std::string(url.host());
  }
  if (url.SchemeIsFile()) {
    auto path = url.path();
    auto file = path.substr(path.find_last_of('/') + 1);
    return file.empty()
               ? "file"
               : Readable(file,
                          base::UnescapeRule::NORMAL |
                              base::UnescapeRule::SPACES |
                              base::UnescapeRule::
                                  URL_SPECIAL_CHARS_EXCEPT_PATH_SEPARATORS);
  }
  if (url.SchemeIs("about") || url.SchemeIs("data"))
    return std::string(url.scheme());
  return SiteLabel(url);
}

std::string SiteLabel(const GURL& url) {
  auto host = url.host();
  if (host.starts_with("www."))
    host.remove_prefix(4);
  std::string out(host);
  if (url.has_port())
    out += ":" + std::string(url.port());
  return out;
}

std::string PageIcon(const GURL& url) {
  if (!url.SchemeIsHTTPOrHTTPS() || url.spec().size() > 8192)
    return {};
  return "chrome://favicon2/?size=16&scaleFactor=2x&pageUrl=" +
         base::EscapeQueryParamValue(url.spec(), true) +
         "&allowGoogleServerFallback=0&forceEmptyDefaultFavicon=1";
}

std::string SitePrefix(std::string_view raw) {
  auto text =
      base::ToLowerASCII(base::TrimWhitespaceASCII(raw, base::TRIM_ALL));
  std::string_view site = text;
  if (site.starts_with("https://"))
    site.remove_prefix(8);
  if (site.starts_with("http://"))
    site.remove_prefix(7);
  if (site.starts_with("www."))
    site.remove_prefix(4);
  return std::ranges::all_of(site,
                             [](char c) {
                               return base::IsAsciiAlphaNumeric(c) ||
                                      std::string_view(".:[]-").contains(c);
                             })
             ? std::string(site)
             : std::string();
}

Address ParseAddress(std::string_view raw) {
  auto typed = base::TrimWhitespaceASCII(raw, base::TRIM_ALL);
  if (typed.empty())
    return {};
  if (typed.front() == '?') {
    return {GURL(), std::string(base::TrimWhitespaceASCII(typed.substr(1),
                                                          base::TRIM_ALL))};
  }
  std::string text(typed);
  if (base::StartsWith(typed, "yozora://",
                       base::CompareCase::INSENSITIVE_ASCII)) {
    auto page = base::ToLowerASCII(typed.substr(9));
    if (page.ends_with('/'))
      page.pop_back();
    // Sections of the Library.
    if (page == "archive" || page == "downloads")
      return {GURL(std::string(kOwnPage) + "page=library#" + page), {}};
    if (!OwnTitle(page).empty())
      return {GURL(std::string(kOwnPage) + "page=" + page), {}};
    text.replace(0, 6, "chrome");
  }
  const bool spaces =
      text.find_first_of(base::kWhitespaceASCII) != std::string::npos;
  GURL explicit_url(text);
  if (explicit_url.is_valid() &&
      (explicit_url.SchemeIsHTTPOrHTTPS() || explicit_url.SchemeIsFile() ||
       explicit_url.SchemeIs("about") || explicit_url.SchemeIs("data") ||
       explicit_url.SchemeIs("blob") ||
       (!spaces && (explicit_url.SchemeIs("chrome") ||
                    explicit_url.SchemeIs("chrome-extension") ||
                    (explicit_url.SchemeIs("view-source") &&
                     GURL(explicit_url.path()).SchemeIsHTTPOrHTTPS()))))) {
    return {std::move(explicit_url), {}};
  }
  if (!spaces && !explicit_url.SchemeIs("javascript") &&
      !explicit_url.SchemeIs("vbscript") && !text.contains("://")) {
    const auto end = text.find_first_of("/?#");
    const auto authority = text.substr(0, end);
    GURL site("https://" + text);
    if (!authority.empty() && site.is_valid() && site.has_host()) {
      if (site.DomainIs("localhost") ||
          (site.HostIsIPAddress() &&
           (authority.contains("[") ||
            std::ranges::count(authority, '.') == 3)) ||
          (authority.contains(':') && !authority.contains('@')) ||
          (end != std::string::npos &&
           std::ranges::all_of(authority, [](char c) {
             return base::IsAsciiAlphaNumeric(c) || c == '-';
           }))) {
        GURL local("http://" + text);
        if (local.is_valid())
          return {std::move(local), {}};
      }
      namespace domains = net::registry_controlled_domains;
      if (authority.contains(".") &&
          domains::HostHasRegistryControlledDomain(
              site.host(), domains::EXCLUDE_UNKNOWN_REGISTRIES,
              domains::EXCLUDE_PRIVATE_REGISTRIES))
        return {std::move(site), {}};
    }
  }
  return {GURL(), std::move(text)};
}

GURL Address::Resolve(std::string search_template) const {
  if (url.is_valid())
    return url;
  if (search.empty() || !search_template.contains("%s"))
    return {};
  base::ReplaceFirstSubstringAfterOffset(
      &search_template, 0, "%s", base::EscapeQueryParamValue(search, true));
  GURL destination(search_template);
  return destination.SchemeIsHTTPOrHTTPS() ? destination : GURL();
}
}  // namespace yozora
