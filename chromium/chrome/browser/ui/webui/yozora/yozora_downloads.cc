// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_downloads.h"

#include <algorithm>
#include <cmath>
#include <optional>
#include <utility>

#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/i18n/icubridge/date_time_formatter.h"
#include "base/i18n/icubridge/icu_bridge.h"
#include "base/i18n/time_formatting.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "chrome/browser/download/download_item_model.h"
#include "chrome/browser/download/download_prefs.h"
#include "chrome/browser/platform_util.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/webui/yozora/yozora_library.h"
#include "chrome/browser/ui/webui/yozora/yozora_pictures.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "components/download/public/common/download_item.h"
#include "content/public/browser/download_manager.h"

namespace yozora {
namespace {

constexpr base::TimeDelta kStill = base::Milliseconds(250);

std::vector<download::DownloadItem*> AllItems(Profile* profile) {
  std::vector<raw_ptr<download::DownloadItem, VectorExperimental>> all;
  profile->GetDownloadManager()->GetAllDownloads(&all);
  return {all.begin(), all.end()};
}

bool IsRunning(const download::DownloadItem* item) {
  return item->GetState() == download::DownloadItem::IN_PROGRESS;
}

// Running downloads, newest first. With `failed`, also those that were
// interrupted since the browser started.
std::vector<download::DownloadItem*> Unfinished(Profile* profile, bool failed) {
  const Library* const library = failed ? Library::Of(profile) : nullptr;
  auto items = AllItems(profile);
  std::erase_if(items, [&](download::DownloadItem* item) {
    return !(IsRunning(item) ||
             (library && library->HasFailed(item->GetGuid()))) ||
           !IsShownDownload(item);
  });
  std::ranges::sort(items, std::ranges::greater(),
                    &download::DownloadItem::GetStartTime);
  return items;
}

// Finished downloads, newest first.
std::vector<download::DownloadItem*> Finished(Profile* profile) {
  auto items = AllItems(profile);
  std::erase_if(items, [](download::DownloadItem* item) {
    return !IsListedDownload(item);
  });
  std::ranges::sort(items, std::ranges::greater(),
                    &download::DownloadItem::GetEndTime);
  return items;
}

std::string IconUrl(const std::string& id, const std::string& version) {
  return "file-icon/" + id + "?" + version;
}

std::string Format(base::Time time,
                   const base::i18n::DateTimeFormatterOptions& options) {
  return base::UTF16ToUTF8(
      base::i18n::IcuBridge::GetInstance().date_time_formatter().Format(
          time, options));
}

}  // namespace

bool IsShownDownload(download::DownloadItem* item) {
  return !item->IsTransient() && !item->IsTemporary() &&
         DownloadItemModel(item).ShouldShowInUi() &&
         !item->GetFileNameToReportUser().empty();
}

bool IsBlockedDownload(const download::DownloadItem* item) {
  return item->IsDangerous() || item->IsInsecure();
}

bool IsListedDownload(download::DownloadItem* item) {
  return item->GetState() == download::DownloadItem::COMPLETE &&
         IsShownDownload(item) &&
         !DownloadItemModel(item).IsExtensionDownload();
}

Downloads::Downloads(Profile* profile, base::RepeatingClosure changed)
    : profile_(profile),
      changed_(std::move(changed)),
      // A file can be on a slow disk, which must not keep the browser from
      // quitting.
      files_(base::ThreadPool::CreateSequencedTaskRunner(
          {base::MayBlock(), base::TaskPriority::USER_VISIBLE,
           base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN})),
      notifier_(profile->GetDownloadManager(), this) {}

Downloads::~Downloads() = default;

void Downloads::Show() {
  shown_ = true;
  Read();
}

void Downloads::Refresh() {
  if (shown_) {
    Read();
  }
}

void Downloads::Read() {
  if (reading_) {
    again_ = true;
    return;
  }
  reading_ = true;
  again_ = false;
  std::vector<std::string> ids;
  std::vector<base::FilePath> paths;
  for (const auto* item : Finished(profile_)) {
    ids.push_back(item->GetGuid());
    paths.push_back(item->GetTargetFilePath());
  }
  files_->PostTaskAndReplyWithResult(
      FROM_HERE, base::BindOnce(&ReadDownloadFiles, std::move(paths)),
      base::BindOnce(&Downloads::OnRead, weak_factory_.GetWeakPtr(),
                     std::move(ids)));
}

void Downloads::OnRead(std::vector<std::string> ids,
                       std::vector<DownloadFile> files) {
  reading_ = false;
  ready_ = true;
  on_disk_.clear();
  for (size_t i = 0; i < ids.size(); ++i) {
    on_disk_.emplace(std::move(ids[i]), files[i]);
  }
  if (again_) {
    Read();
  }
  changed_.Run();
}

void Downloads::OnItemsChanged() {
  // Look up a download that has just finished, or was loaded from the history.
  if (shown_ && std::ranges::any_of(Finished(profile_), [&](const auto* item) {
        return !on_disk_.contains(item->GetGuid());
      })) {
    Read();
    return;
  }
  changed_.Run();
}

std::vector<Downloads::File> Downloads::Files() const {
  const base::Time today = base::Time::Now().LocalMidnight();
  const base::Time yesterday = today.LocalMidnightWithOffset(-1);
  base::Time::Exploded now;
  today.LocalExplode(&now);
  std::vector<File> files;
  for (const auto* item : Finished(profile_)) {
    File row;
    row.id = item->GetGuid();
    row.name = item->GetFileNameToReportUser().AsUTF8Unsafe();
    const auto file = on_disk_.find(row.id);
    row.missing = file != on_disk_.end() && file->second.missing;
    const int64_t size = file != on_disk_.end() && file->second.size
                             ? *file->second.size
                             : item->GetReceivedBytes();
    if (!row.missing) {
      row.size = DownloadSize(size);
    }
    const base::Time ended = item->GetEndTime();
    if (ended >= yesterday) {
      row.group = ended >= today ? Say("Today") : Say("Yesterday");
      row.when = base::UTF16ToUTF8(base::TimeFormatTimeOfDay(ended));
    } else if (ended.is_null()) {
      row.group = Say("Earlier");
    } else {
      base::Time::Exploded then;
      ended.LocalExplode(&then);
      namespace options = base::i18n::datetime_options;
      row.group = then.year == now.year ? Format(ended, options::M::Long())
                                        : Format(ended, options::YM::Long());
      row.when = Format(ended, options::MD::Medium());
    }
    row.icon = IconUrl(
        row.id, base::NumberToString(size) + (row.missing ? "-missing" : ""));
    if (!row.missing && IsPictureName(row.name)) {
      // The size is part of the URL because an image can be edited in place.
      row.icon += kPictureMark;
    }
    files.push_back(std::move(row));
  }
  return files;
}

std::vector<Downloads::Running> Downloads::InProgress() const {
  std::vector<Running> running;
  for (auto* item : Unfinished(profile_, /*failed=*/true)) {
    Running row;
    row.id = item->GetGuid();
    row.name = item->GetFileNameToReportUser().AsUTF8Unsafe();
    row.icon = IconUrl(row.id, {});
    if (!IsRunning(item)) {
      row.failed = item->CanResume();
      row.note = row.failed ? Say("Failed. Click to try again") : Say("Failed");
    } else if (IsBlockedDownload(item)) {
      row.blocked = true;
      row.note = Say("Blocked. Click to review");
    } else {
      row.note =
          DownloadProgress(item->GetReceivedBytes(), item->GetTotalBytes());
      if (item->IsPaused()) {
        row.note = Say("Paused") + " · " + row.note;
      }
      if (item->GetTotalBytes() > 0) {
        row.progress =
            std::clamp(static_cast<double>(item->GetReceivedBytes()) /
                           static_cast<double>(item->GetTotalBytes()),
                       0.0, 1.0);
      }
    }
    running.push_back(std::move(row));
  }
  return running;
}

double Downloads::Progress() const {
  double received = 0, total = 0;
  auto items = Unfinished(profile_, /*failed=*/false);
  // Blocked downloads get a Library notice instead of progress. Private windows
  // have no Library.
  if (!profile_->IsOffTheRecord()) {
    std::erase_if(items, &IsBlockedDownload);
  }
  for (auto* item : items) {
    if (item->GetTotalBytes() > 0) {
      received += item->GetReceivedBytes();
      total += item->GetTotalBytes();
    }
  }
  if (items.empty()) {
    return -1;
  }
  return total > 0 ? std::min(1.0, std::round(received / total * 50) / 50) : 0;
}

void Downloads::Act(std::string_view action,
                    const std::string& id,
                    base::OnceCallback<void(bool)> done) {
  if (action == "cancel" || action == "retry") {
    const auto items = Unfinished(profile_, /*failed=*/true);
    const auto found =
        std::ranges::find(items, id, &download::DownloadItem::GetGuid);
    const bool there =
        found != items.end() && (action == "cancel" || (*found)->CanResume());
    if (there && action == "cancel") {
      (*found)->Cancel(/*user_cancel=*/true);
    } else if (there) {
      (*found)->Resume(/*user_resume=*/true);
    }
    std::move(done).Run(there);
    return;
  }
  if (action == "folder") {
    platform_util::OpenItem(
        profile_, DownloadPrefs::FromBrowserContext(profile_)->DownloadPath(),
        platform_util::OPEN_FOLDER,
        base::BindOnce(
            [](base::OnceCallback<void(bool)> done,
               platform_util::OpenOperationResult result) {
              std::move(done).Run(result == platform_util::OPEN_SUCCEEDED);
            },
            std::move(done)));
    return;
  }
  // Only downloads in the list: nothing else on the disk can be named.
  const auto items = Finished(profile_);
  const auto found =
      std::ranges::find(items, id, &download::DownloadItem::GetGuid);
  if (found == items.end()) {
    std::move(done).Run(false);
    return;
  }
  const base::FilePath path = (*found)->GetTargetFilePath();
  if (action == "remove") {
    // Leaves the file of a finished download alone, unlike DeleteFile().
    (*found)->Remove();
    std::move(done).Run(true);
  } else if (action == "open") {
    platform_util::OpenItem(profile_, path, platform_util::OPEN_FILE,
                            base::BindOnce(
                                [](base::WeakPtr<Downloads> self,
                                   base::OnceCallback<void(bool)> done,
                                   platform_util::OpenOperationResult result) {
                                  const bool opened =
                                      result == platform_util::OPEN_SUCCEEDED;
                                  if (self && !opened) {
                                    self->Refresh();
                                  }
                                  std::move(done).Run(opened);
                                },
                                weak_factory_.GetWeakPtr(), std::move(done)));
  } else if (action == "show") {
    files_->PostTaskAndReplyWithResult(
        FROM_HERE, base::BindOnce(&ReadDownloadFiles, std::vector{path}),
        base::BindOnce(
            [](base::WeakPtr<Downloads> self, const base::FilePath& path,
               base::OnceCallback<void(bool)> done,
               std::vector<DownloadFile> files) {
              if (self && files[0].missing) {
                self->Refresh();
              } else if (self) {
                platform_util::ShowItemInFolder(self->profile_, path);
              }
              std::move(done).Run(self && !files[0].missing);
            },
            weak_factory_.GetWeakPtr(), path, std::move(done)));
  } else {
    std::move(done).Run(false);
  }
}

void Downloads::Announce() {
  if (!announce_.IsRunning()) {
    announce_.Start(
        FROM_HERE, kStill,
        base::BindOnce(&Downloads::OnItemsChanged, base::Unretained(this)));
  }
}

void Downloads::OnDownloadCreated(content::DownloadManager* manager,
                                  download::DownloadItem* item) {
  Announce();
}

void Downloads::OnDownloadUpdated(content::DownloadManager* manager,
                                  download::DownloadItem* item) {
  Announce();
}

void Downloads::OnDownloadRemoved(content::DownloadManager* manager,
                                  download::DownloadItem* item) {
  Announce();
}

}  // namespace yozora
