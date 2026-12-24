// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_YOZORA_ADDRESS_H_
#define CHROME_BROWSER_UI_YOZORA_ADDRESS_H_

#include <string>
#include <string_view>
#include <vector>

#include "url/gurl.h"

namespace yozora {

// Keep navigation separate from suggestions. An explicit URL, a local address
// or a pasted link must never cause a remote lookup of its text.
struct Address {
  GURL url;
  std::string search;
  GURL Resolve(std::string search_template) const;
};
Address ParseAddress(std::string_view text);
std::string SidebarAddress(const GURL& url);
std::string EditUrl(const GURL& url);
std::string LinkPreview(const GURL& url);
std::string SitePrefix(std::string_view raw);
std::string SiteLabel(const GURL& url);
std::string PageIcon(const GURL& url);

// A page of the browser itself, as the command bar offers it.
struct BuiltInPage {
  std::string_view address;
  std::string_view english;
  std::string_view key;
  // What else it is looked for by.
  std::string_view words;

  std::string title() const;
};
// For matching without regard to case, in names as well as in addresses.
std::string Lowercase(std::string_view text);
// Whether every word, in lower case, begins one of the words in `text`. Not
// every language has spaces between its words, so others than ASCII ones can
// also be inside one.
bool MatchesWords(std::string_view text, const std::vector<std::string>& words);
// The best match comes first.
std::vector<BuiltInPage> MatchingPages(const std::vector<std::string>& words);
// Whether both are the same page of the browser itself, if perhaps different
// parts of it. Never for any other page.
bool IsSamePage(const GURL& first, const GURL& second);

bool IsPlaceholder(const GURL& url, bool spare);

}  // namespace yozora
#endif  // CHROME_BROWSER_UI_YOZORA_ADDRESS_H_
