// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOADS_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOADS_H_

#include <memory>
#include <string>
#include <string_view>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/task/sequenced_task_runner.h"
#include "base/threading/sequence_bound.h"
#include "base/timer/timer.h"
#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"
#include "components/download/content/public/all_download_item_notifier.h"
#include "components/prefs/pref_change_registrar.h"

class Profile;

namespace yozora {

base::FilePath DownloadsDir(Profile* profile);

// The Downloads folder as the sidebar and the page show it: what is in it on
// the disk, never what was once downloaded, and what is on its way there.
class Downloads final : public download::AllDownloadItemNotifier::Observer {
 public:
  struct File {
    std::string name;
    // "2.4 MB" or "48 items". Empty if there is nothing to say.
    std::string size;
    // The time today and yesterday, and the day before that.
    std::string when;
    // "Today", "Yesterday", or a month.
    std::string group;
    // Changes with the file, so that its icon is asked for anew.
    std::string icon;
  };
  struct Running {
    std::string id;
    std::string name;
    std::string note;
    std::string icon;
    // From 0 to 1, or below that if it is not known.
    double progress = -1;
    // Waits for the user to say that the file is wanted all the same.
    bool blocked = false;
  };

  // `changed` runs on this sequence, and never from within a call.
  Downloads(Profile* profile, base::RepeatingClosure changed);
  ~Downloads() override;
  Downloads(const Downloads&) = delete;
  Downloads& operator=(const Downloads&) = delete;

  // The folder is read and watched only while something shows it. macOS may
  // ask the user about the first reading.
  void Show(bool on);
  bool shown() const { return shown_; }
  void Refresh();

  // Whether the folder has been read since it was shown.
  bool ready() const { return ready_; }
  bool allowed() const { return listing_.allowed; }
  std::vector<File> Files() const;
  std::vector<Running> InProgress() const;
  // Of everything on its way, from 0 to 1. Below that if nothing is.
  double Progress() const;

  // "open", "show" and "trash" take a name in the list, "cancel" the id of a
  // running download, and "folder" and "access" nothing. False, by way of
  // `done`, if it could not be done.
  void Act(std::string_view action,
           const std::string& id,
           base::OnceCallback<void(bool)> done);

 private:
  class Watcher;

  void Read();
  void OnRead(base::FilePath dir, DownloadListing listing);
  void OnFolderChanged();
  void Announce();

  // download::AllDownloadItemNotifier::Observer:
  void OnDownloadCreated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadUpdated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadRemoved(content::DownloadManager* manager,
                         download::DownloadItem* item) override;

  const raw_ptr<Profile> profile_;
  const base::RepeatingClosure changed_;
  const scoped_refptr<base::SequencedTaskRunner> files_;
  download::AllDownloadItemNotifier notifier_;
  // Tells when another folder is chosen in the settings.
  PrefChangeRegistrar prefs_;
  base::SequenceBound<Watcher> watcher_;
  base::FilePath dir_;
  DownloadListing listing_;
  bool shown_ = false;
  bool ready_ = false;
  bool reading_ = false;
  bool again_ = false;
  // A file arrives, or a folder is unpacked, in many small changes.
  base::OneShotTimer announce_;
  base::OneShotTimer pause_;
  base::WeakPtrFactory<Downloads> weak_factory_{this};
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOADS_H_
