// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/address.h"

#include <algorithm>
#include <utility>
#include "base/strings/escape.h"
#include "base/strings/string_util.h"
#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "url/url_constants.h"

namespace yozora {
namespace {
constexpr std::string_view kOwnPage = "chrome://yozora-shell/tab.html?page=";
bool Own(std::string_view page) {
  return page == "settings" || page == "archive" || page == "welcome" ||
         page == "whiteboards";
}
}  // namespace

bool IsPlaceholder(const GURL& url) {
  return url.SchemeIs("chrome") &&
         (url.host() == "newtab" || url.host() == "new-tab-page" ||
          url.host() == "new-tab-page-third-party");
}

std::string EditUrl(const GURL& url) {
  if (!url.is_valid() || url.IsAboutBlank())
    return {};
  std::string text = url.spec();
  if (text.starts_with(kOwnPage)) {
    auto page = text.substr(kOwnPage.size());
    if (Own(page))
      return "yozora://" + page;
  }
  if (url.SchemeIs("https"))
    text.erase(0, 8);
  if (url.SchemeIs("chrome") && !Own(url.host()))
    text.replace(0, 6, "yozora");
  if (url.path() == "/" && !url.has_query() && !url.has_ref() &&
      text.ends_with('/'))
    text.pop_back();
  return base::UnescapeURLComponent(
      text, base::UnescapeRule::NORMAL | base::UnescapeRule::SPACES);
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
    if (Own(page))
      return {GURL(std::string(kOwnPage) + page), {}};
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
