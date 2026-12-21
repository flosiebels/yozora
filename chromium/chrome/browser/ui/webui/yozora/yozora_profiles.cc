// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"

#include <string>
#include <utility>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/functional/callback.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_attributes_entry.h"
#include "chrome/browser/profiles/profile_attributes_storage.h"
#include "chrome/browser/profiles/profile_avatar_icon_util.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/browser/profiles/profiles_state.h"

namespace yozora {

namespace {

// The longest name a profile is given from the shell.
constexpr size_t kLongestName = 80;

ProfileManager* Manager() {
  return g_browser_process ? g_browser_process->profile_manager() : nullptr;
}

}  // namespace

std::string ProfileKey(Profile* profile) {
  return profile->GetOriginalProfile()->GetBaseName().AsUTF8Unsafe();
}

base::FilePath ProfilePathOf(const std::string& key) {
  ProfileManager* const manager = Manager();
  const base::FilePath name = base::FilePath::FromUTF8Unsafe(key);
  // A name, and nothing that leads out of the folder the profiles are in.
  if (!manager || key.empty() || name.IsAbsolute() ||
      name.BaseName() != name || name.ReferencesParent()) {
    return base::FilePath();
  }
  const base::FilePath path = manager->user_data_dir().Append(name);
  const ProfileAttributesEntry* const entry =
      manager->GetProfileAttributesStorage().GetProfileAttributesWithPath(
          path);
  return entry && !entry->IsOmitted() ? path : base::FilePath();
}

std::vector<mojom::BrowserProfilePtr> BrowserProfiles() {
  std::vector<mojom::BrowserProfilePtr> profiles;
  ProfileManager* const manager = Manager();
  if (!manager) {
    return profiles;
  }
  for (const ProfileAttributesEntry* entry :
       manager->GetProfileAttributesStorage()
           .GetAllProfilesAttributesSortedByLocalProfileNameWithCheck()) {
    if (entry->IsOmitted()) {
      continue;
    }
    profiles.push_back(mojom::BrowserProfile::New(
        entry->GetPath().BaseName().AsUTF8Unsafe(),
        base::UTF16ToUTF8(entry->GetName())));
  }
  return profiles;
}

void CreateBrowserProfile(const std::string& name,
                          base::OnceCallback<void(const std::string&)> done) {
  ProfileManager* const manager = Manager();
  if (!manager || !profiles::IsProfileCreationAllowed()) {
    std::move(done).Run(std::string());
    return;
  }
  std::u16string wanted = base::UTF8ToUTF16(name);
  base::TrimWhitespace(wanted, base::TRIM_ALL, &wanted);
  if (wanted.size() > kLongestName) {
    wanted.resize(kLongestName);
  }
  if (wanted.empty()) {
    wanted = manager->GetProfileAttributesStorage().ChooseNameForNewProfile();
  }
  ProfileManager::CreateMultiProfileAsync(
      wanted, profiles::GetPlaceholderAvatarIndex(), /*is_hidden=*/false,
      base::BindOnce(
          [](base::OnceCallback<void(const std::string&)> done,
             Profile* profile) {
            std::move(done).Run(profile ? ProfileKey(profile) : std::string());
          },
          std::move(done)));
}

}  // namespace yozora
