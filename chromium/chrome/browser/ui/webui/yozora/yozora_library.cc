// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_library.h"

#include <algorithm>
#include <memory>
#include <utility>

#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/task/thread_pool.h"
#include "chrome/browser/download/download_item_model.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"
#include "chrome/browser/ui/webui/yozora/yozora_downloads.h"
#include "chrome/browser/ui/webui/yozora/yozora_pictures.h"
#include "chrome/common/pref_names.h"
#include "components/download/public/common/download_item.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/download_manager.h"

namespace yozora {
namespace {
using Kind = LibraryNews::Kind;

// Its address is the user data key.
constexpr char kLibraryKey = 0;
}  // namespace

// static
Library* Library::Of(Profile* profile) {
  if (profile->IsOffTheRecord()) {
    return nullptr;
  }
  if (!profile->GetUserData(&kLibraryKey)) {
    profile->SetUserData(&kLibraryKey, std::make_unique<Library>(profile));
  }
  return static_cast<Library*>(profile->GetUserData(&kLibraryKey));
}

Library::Library(Profile* profile)
    : profile_(profile), notifier_(profile->GetDownloadManager(), this) {
  content::DownloadManager::DownloadVector items;
  profile->GetDownloadManager()->GetAllDownloads(&items);
  for (download::DownloadItem* item : items) {
    Look(item);
  }
}

Library::~Library() = default;

base::CallbackListSubscription Library::Observe(
    base::RepeatingClosure changed) {
  return changed_.Add(std::move(changed));
}

bool Library::IsNew(const std::string& id) const {
  return std::ranges::contains(downloads_, id) ||
         std::ranges::contains(captures_, id);
}

std::vector<std::string> Library::UnseenFiles() const {
  std::vector<std::string> files = downloads_;
  std::erase_if(files, [&](const std::string& id) {
    return blocked_.contains(id) || failed_.contains(id);
  });
  return files;
}

void Library::LookedAt(const std::vector<std::string>& ids) {
  const auto seen = [&](const std::string& id) {
    return std::ranges::contains(ids, id);
  };
  if (std::erase_if(downloads_, seen) + std::erase_if(captures_, seen) > 0) {
    changed_.Notify();
  }
}

void Library::OnDownloadCreated(content::DownloadManager* manager,
                                download::DownloadItem* item) {
  Look(item);
}

void Library::OnDownloadUpdated(content::DownloadManager* manager,
                                download::DownloadItem* item) {
  Look(item);
}

void Library::OnDownloadRemoved(content::DownloadManager* manager,
                                download::DownloadItem* item) {
  const std::string& id = item->GetGuid();
  running_.erase(id);
  if (blocked_.erase(id) + failed_.erase(id) > 0) {
    Forget(id);
  }
}

void Library::Look(download::DownloadItem* item) {
  const std::string& id = item->GetGuid();
  const auto state = item->GetState();
  if (state == download::DownloadItem::IN_PROGRESS) {
    running_.insert(id);
    // A failed download was resumed, or a blocked one accepted.
    bool settled = failed_.erase(id) > 0;
    if (!IsBlockedDownload(item)) {
      settled |= blocked_.erase(id) > 0;
    } else if (IsShownDownload(item) && blocked_.insert(id).second) {
      Tell(item, Kind::kBlocked);
    }
    if (settled) {
      Forget(id);
    }
    return;
  }
  const bool ran = running_.erase(id) > 0;
  // Chromium only reports INTERRUPTED after its automatic retries.
  const bool stopped = state == download::DownloadItem::INTERRUPTED;
  if (blocked_.erase(id) + (stopped ? 0 : failed_.erase(id)) > 0) {
    Forget(id);
  }
  if (!ran || !IsShownDownload(item)) {
    return;
  }
  if (stopped) {
    failed_.insert(id);
    changed_.Notify();
    Tell(item, Kind::kFailed);
  } else if (state == download::DownloadItem::COMPLETE &&
             !DownloadItemModel(item).IsExtensionDownload()) {
    Tell(item, item->GetTargetFilePath().DirName() ==
                       DownloadsDir(profile_).StripTrailingSeparators()
                   ? Kind::kDownload
                   : Kind::kSaved);
  }
}

void Library::Tell(download::DownloadItem* item, Kind kind) {
  LibraryNews news;
  news.kind = kind;
  news.path = item->GetTargetFilePath();
  news.name = item->GetFileNameToReportUser().AsUTF8Unsafe();
  news.id = kind == Kind::kDownload ? news.path.BaseName().AsUTF8Unsafe()
                                    : item->GetGuid();
  news.can_retry = kind == Kind::kFailed && item->CanResume();
  if (kind != Kind::kSaved) {
    ReadPictureOf(std::move(news));
    return;
  }
  const base::FilePath folder = news.path.DirName();
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      base::BindOnce(&FolderName, folder),
      base::BindOnce(
          [](base::WeakPtr<Library> self, LibraryNews news, std::string name) {
            if (self) {
              news.place = std::move(name);
              self->ReadPictureOf(std::move(news));
            }
          },
          weak_factory_.GetWeakPtr(), std::move(news)));
}

void Library::ReadPictureOf(LibraryNews news) {
  const base::FilePath path = news.path;
  ReadPicture(path, /*version=*/{}, /*first=*/true,
              base::BindOnce(&Library::OnPictureRead,
                             weak_factory_.GetWeakPtr(), std::move(news)));
}

void Library::OnPictureRead(LibraryNews news,
                            std::optional<std::vector<uint8_t>> picture) {
  if (picture) {
    news.picture = PictureUrl(*picture);
    news.is_image = true;
    Add(std::move(news));
    return;
  }
  const base::FilePath path = news.path;
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      base::BindOnce(&ReadDownloadIcon, path),
      base::BindOnce(
          [](base::WeakPtr<Library> self, LibraryNews news,
             std::optional<std::vector<uint8_t>> icon) {
            if (self) {
              news.picture = icon ? PictureUrl(*icon) : std::string();
              self->Add(std::move(news));
            }
          },
          weak_factory_.GetWeakPtr(), std::move(news)));
}

void Library::Add(LibraryNews news) {
  // Resolved while the thumbnail was being read.
  if ((news.kind == Kind::kBlocked && !blocked_.contains(news.id)) ||
      (news.kind == Kind::kFailed && !failed_.contains(news.id))) {
    return;
  }
  if (news.kind != Kind::kSaved) {
    std::erase(downloads_, news.id);
    downloads_.push_back(news.id);
  }
  // Settings: "Show downloads when they’re done".
  if (profile_->GetPrefs()->GetBoolean(
          prefs::kDownloadBubblePartialViewEnabled)) {
    WindowController::Tell(profile_, std::move(news));
  }
  changed_.Notify();
}

void Library::AddCapture(std::string id) {
  captures_.push_back(std::move(id));
  changed_.Notify();
}

void Library::Forget(const std::string& id) {
  std::erase(downloads_, id);
  changed_.Notify();
}

}  // namespace yozora
