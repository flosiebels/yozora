// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_tab_data.h"

#include <memory>

#include "base/no_destructor.h"
#include "base/supports_user_data.h"
#include "content/public/browser/web_contents.h"

namespace yozora {

namespace {

const char kUserDataKey[] = "yozora_tab_data";

struct TabData : public base::SupportsUserData::Data {
  explicit TabData(const std::string& data) : data(data) {}
  std::string data;
};

}  // namespace

const std::string& GetTabData(content::WebContents* contents) {
  static const base::NoDestructor<std::string> nothing;
  if (!contents) {
    return *nothing;
  }
  const auto* const kept =
      static_cast<const TabData*>(contents->GetUserData(kUserDataKey));
  return kept ? kept->data : *nothing;
}

void SetTabData(content::WebContents* contents, const std::string& data) {
  if (!contents) {
    return;
  }
  if (data.empty()) {
    contents->RemoveUserData(kUserDataKey);
  } else {
    contents->SetUserData(kUserDataKey, std::make_unique<TabData>(data));
  }
}

void PopulateTabExtraData(content::WebContents* contents,
                          std::map<std::string, std::string>* extra_data) {
  const std::string& data = GetTabData(contents);
  if (!data.empty()) {
    (*extra_data)[kTabDataKey] = data;
  }
}

void RestoreTabDataFromExtraData(
    content::WebContents* contents,
    const std::map<std::string, std::string>& extra_data) {
  const auto kept = extra_data.find(kTabDataKey);
  if (kept != extra_data.end()) {
    SetTabData(contents, kept->second);
  }
}

}  // namespace yozora
