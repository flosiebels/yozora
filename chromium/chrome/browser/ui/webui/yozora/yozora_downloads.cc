// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_downloads.h"

#include <algorithm>
#include <cmath>
#include <optional>
#include <utility>

#include "base/files/file_path_watcher.h"
#include "base/functional/bind.h"
#include "base/i18n/icubridge/date_time_formatter.h"
#include "base/i18n/icubridge/icu_bridge.h"
#include "base/i18n/time_formatting.h"
#include "base/strings/escape.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/bind_post_task.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "chrome/browser/download/download_item_model.h"
#include "chrome/browser/download/download_prefs.h"
#include "chrome/browser/platform_util.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "chrome/common/pref_names.h"
#include "components/download/public/common/download_item.h"
#include "content/public/browser/download_manager.h"
#include "url/gurl.h"

namespace yozora {
namespace {

constexpr base::TimeDelta kStill = base::Milliseconds(250);

std::vector<download::DownloadItem*> AllItems(Profile* profile) {
  std::vector<raw_ptr<download::DownloadItem, VectorExperimental>> all;
  profile->GetDownloadManager()->GetAllDownloads(&all);
  return {all.begin(), all.end()};
}

// What is on its way, newest first. Not what the browser fetches for itself,
// nor a download whose place on the disk is still being asked about.
std::vector<download::DownloadItem*> RunningItems(Profile* profile) {
  auto items = AllItems(profile);
  std::erase_if(items, [](download::DownloadItem* item) {
    return item->GetState() != download::DownloadItem::IN_PROGRESS ||
           item->IsTransient() || item->IsTemporary() ||
           !DownloadItemModel(item).ShouldShowInUi() ||
           item->GetFileNameToReportUser().empty();
  });
  std::ranges::sort(items, std::ranges::greater(),
                    &download::DownloadItem::GetStartTime);
  return items;
}

std::string IconUrl(const std::string& name, const std::string& version) {
  return "file-icon/" + base::EscapeAllExceptUnreserved(name) + "?" + version;
}

std::string Format(base::Time time,
                   const base::i18n::DateTimeFormatterOptions& options) {
  return base::UTF16ToUTF8(
      base::i18n::IcuBridge::GetInstance().date_time_formatter().Format(
          time, options));
}

}  // namespace

base::FilePath DownloadsDir(Profile* profile) {
  return DownloadPrefs::FromBrowserContext(profile)->DownloadPath();
}

// Lives where files may be read. One of the two watchers tells at once of
// what comes and goes; the other, a little later, of what changes inside.
class Downloads::Watcher {
 public:
  Watcher(const base::FilePath& dir, base::RepeatingClosure changed) {
    const auto tell = base::BindRepeating(
        [](const base::RepeatingClosure& changed, const base::FilePath&,
           bool error) {
          if (!error) {
            changed.Run();
          }
        },
        std::move(changed));
    names_.Watch(dir, base::FilePathWatcher::Type::kNonRecursive, tell);
    contents_.Watch(dir, base::FilePathWatcher::Type::kRecursive, tell);
  }

 private:
  base::FilePathWatcher names_;
  base::FilePathWatcher contents_;
};

Downloads::Downloads(Profile* profile, base::RepeatingClosure changed)
    : profile_(profile),
      changed_(std::move(changed)),
      // The first reading can wait for as long as macOS asks the user, which
      // must not keep the browser from quitting.
      files_(base::ThreadPool::CreateSequencedTaskRunner(
          {base::MayBlock(), base::TaskPriority::USER_VISIBLE,
           base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN})),
      notifier_(profile->GetDownloadManager(), this) {
  prefs_.Init(profile->GetPrefs());
  // `prefs_` belongs to this, and calls nobody once it is gone.
  prefs_.Add(prefs::kDownloadDefaultDirectory,
             base::BindRepeating(&Downloads::Refresh, base::Unretained(this)));
}

Downloads::~Downloads() = default;

void Downloads::Show(bool on) {
  if (shown_ == on) {
    return;
  }
  shown_ = on;
  if (on) {
    Read();
    return;
  }
  watcher_.Reset();
  pause_.Stop();
  listing_ = {};
  dir_.clear();
  ready_ = again_ = false;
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
  auto dir = DownloadsDir(profile_);
  files_->PostTaskAndReplyWithResult(
      FROM_HERE, base::BindOnce(&ReadDownloadFiles, dir),
      base::BindOnce(&Downloads::OnRead, weak_factory_.GetWeakPtr(), dir));
}

void Downloads::OnRead(base::FilePath dir, DownloadListing listing) {
  reading_ = false;
  if (!shown_) {
    return;
  }
  if (dir != dir_) {
    // Another folder was chosen in the settings.
    dir_ = std::move(dir);
    watcher_.Reset();
  }
  listing_ = std::move(listing);
  ready_ = true;
  if (!listing_.allowed) {
    watcher_.Reset();
  } else if (!watcher_) {
    // Not before the user has let Yozora see the folder. It is read once more
    // for what changed until the watcher was there.
    watcher_ = base::SequenceBound<Watcher>(
        files_, dir_,
        base::BindPostTaskToCurrentDefault(base::BindRepeating(
            &Downloads::OnFolderChanged, weak_factory_.GetWeakPtr())));
    again_ = true;
  }
  if (again_) {
    OnFolderChanged();
  }
  changed_.Run();
}

void Downloads::OnFolderChanged() {
  // The first change shows at once, those right after it together.
  if (!shown_) {
    return;
  }
  if (reading_ || pause_.IsRunning()) {
    again_ = true;
    return;
  }
  pause_.Start(FROM_HERE, kStill, base::BindOnce(
                                      [](Downloads* self) {
                                        if (self->again_) {
                                          self->OnFolderChanged();
                                        }
                                      },
                                      base::Unretained(this)));
  Read();
}

std::vector<Downloads::File> Downloads::Files() const {
  // What a download is written to until it is done is that download's row.
  std::vector<base::FilePath> partial;
  for (auto* item : AllItems(profile_)) {
    if (item->GetState() != download::DownloadItem::COMPLETE) {
      partial.push_back(item->GetFullPath());
    }
  }
  const base::Time today = base::Time::Now().LocalMidnight();
  const base::Time yesterday = today.LocalMidnightWithOffset(-1);
  base::Time::Exploded now;
  today.LocalExplode(&now);
  std::vector<File> files;
  files.reserve(listing_.files.size());
  for (const auto& file : listing_.files) {
    // The same name can be written in more than one way on a Mac.
    if (std::ranges::any_of(partial, [&](const base::FilePath& path) {
          return base::FilePath::CompareEqualIgnoreCase(
              path.value(), dir_.Append(file.name).value());
        })) {
      continue;
    }
    File row;
    row.name = file.name;
    if (file.size) {
      row.size = DownloadSize(*file.size);
    } else if (file.items) {
      row.size = SayCount("{count} item", "{count} items",
                          static_cast<size_t>(*file.items));
    }
    if (file.added >= yesterday) {
      row.group = file.added >= today ? Say("Today") : Say("Yesterday");
      row.when = base::UTF16ToUTF8(base::TimeFormatTimeOfDay(file.added));
    } else if (file.added.is_null()) {
      row.group = Say("Earlier");
    } else {
      base::Time::Exploded then;
      file.added.LocalExplode(&then);
      namespace options = base::i18n::datetime_options;
      row.group = then.year == now.year
                      ? Format(file.added, options::M::Long())
                      : Format(file.added, options::YM::Long());
      row.when = Format(file.added, options::MD::Medium());
    }
    row.icon = IconUrl(
        file.name,
        base::NumberToString(file.added.InMillisecondsSinceUnixEpoch()));
    files.push_back(std::move(row));
  }
  return files;
}

std::vector<Downloads::Running> Downloads::InProgress() const {
  std::vector<Running> running;
  for (auto* item : RunningItems(profile_)) {
    Running row;
    row.id = item->GetGuid();
    row.name = item->GetFileNameToReportUser().AsUTF8Unsafe();
    row.icon = IconUrl(row.name, row.id);
    row.blocked = item->IsDangerous() || item->IsInsecure();
    if (row.blocked) {
      row.note = Say("Blocked. Click to review");
    } else {
      row.note =
          DownloadProgress(item->GetReceivedBytes(), item->GetTotalBytes());
      if (item->IsPaused()) {
        row.note = Say("Paused") + " · " + row.note;
      }
      if (item->GetTotalBytes() > 0) {
        row.progress = std::clamp(
            static_cast<double>(item->GetReceivedBytes()) /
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
  const auto items = RunningItems(profile_);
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
  if (action == "cancel") {
    for (auto* item : RunningItems(profile_)) {
      if (item->GetGuid() == id) {
        item->Cancel(/*user_cancel=*/true);
        std::move(done).Run(true);
        return;
      }
    }
    std::move(done).Run(false);
    return;
  }
  if (action == "access") {
    platform_util::OpenExternal(
        GURL("x-apple.systempreferences:com.apple.preference.security"
             "?Privacy_FilesAndFolders"));
    std::move(done).Run(true);
    return;
  }
  auto opened = [](base::OnceCallback<void(bool)> done,
                   platform_util::OpenOperationResult result) {
    std::move(done).Run(result == platform_util::OPEN_SUCCEEDED);
  };
  if (action == "folder") {
    platform_util::OpenItem(profile_, DownloadsDir(profile_),
                            platform_util::OPEN_FOLDER,
                            base::BindOnce(opened, std::move(done)));
    return;
  }
  // Only what is in the list: nothing else on the disk can be named.
  const auto file =
      std::ranges::find(listing_.files, id, &DownloadFile::name);
  if (file == listing_.files.end()) {
    std::move(done).Run(false);
    return;
  }
  const auto path = dir_.Append(file->name);
  if (action == "open") {
    platform_util::OpenItem(profile_, path,
                            file->directory ? platform_util::OPEN_FOLDER
                                            : platform_util::OPEN_FILE,
                            base::BindOnce(opened, std::move(done)));
  } else if (action == "show") {
    platform_util::ShowItemInFolder(profile_, path);
    std::move(done).Run(true);
  } else if (action == "trash") {
    files_->PostTaskAndReplyWithResult(
        FROM_HERE, base::BindOnce(&MoveDownloadToTrash, path),
        std::move(done));
  } else {
    std::move(done).Run(false);
  }
}

void Downloads::Announce() {
  if (!announce_.IsRunning()) {
    announce_.Start(FROM_HERE, kStill, changed_);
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
