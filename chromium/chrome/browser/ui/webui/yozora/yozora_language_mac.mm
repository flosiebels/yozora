// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_language.h"

#import <Foundation/Foundation.h>

#include <algorithm>

#include "base/apple/bundle_locations.h"
#include "base/no_destructor.h"
#include "base/strings/string_util.h"
#include "base/strings/sys_string_conversions.h"
#include "ui/base/l10n/l10n_util.h"

namespace yozora {

namespace {

NSString* const kLanguages = @"AppleLanguages";

// What l10n_util::OverrideLocaleWithCocoaLocale() makes of these languages
// when the browser starts.
std::string Pick(NSArray<NSString*>* languages) {
  NSArray<NSString*>* const found = [NSBundle
      preferredLocalizationsFromArray:base::apple::OuterBundle().localizations
                       forPreferences:languages];
  std::string locale = base::SysNSStringToUTF8([found.firstObject
      stringByReplacingOccurrencesOfString:@"_"
                                withString:@"-"]);
  if (locale == "en") {
    locale = "en-US";
  }
  return l10n_util::CheckAndResolveLocale(locale).value_or("en-US");
}

}  // namespace

std::string Language() {
  return Pick([NSUserDefaults.standardUserDefaults arrayForKey:kLanguages]);
}

const std::vector<std::string>& Languages() {
  static const base::NoDestructor<std::vector<std::string>> languages([] {
    std::vector<std::string> own;
    // The list has regional variants that come to the same texts as well.
    for (const std::string& locale : l10n_util::GetUserFacingUILocaleList()) {
      if (Pick(@[ base::SysUTF8ToNSString(locale) ]) == locale) {
        own.push_back(locale);
      }
    }
    return own;
  }());
  return *languages;
}

std::string WebsiteLanguages(const std::string& locale) {
  std::vector<std::string> languages = {locale};
  // The same order as in Chromium's own lists, which have English last.
  const std::string language = locale.substr(0, locale.find('-'));
  for (const std::string& next :
       {language == "en" ? locale : language, std::string("en-US"), std::string("en")}) {
    if (!std::ranges::contains(languages, next)) {
      languages.push_back(next);
    }
  }
  return base::JoinString(languages, ",");
}

bool SetLanguage(const std::string& locale) {
  if (!std::ranges::contains(Languages(), locale)) {
    return false;
  }
  NSArray<NSString*>* const chosen = @[ base::SysUTF8ToNSString(locale) ];
  NSUserDefaults* const defaults = NSUserDefaults.standardUserDefaults;
  NSArray<NSString*>* const system =
      [defaults persistentDomainForName:NSGlobalDomain][kLanguages];
  // Keep following the Mac if that comes to the same.
  if (system && Pick(system) == locale) {
    [defaults removeObjectForKey:kLanguages];
  } else {
    [defaults setObject:chosen forKey:kLanguages];
  }
  return true;
}

}  // namespace yozora
