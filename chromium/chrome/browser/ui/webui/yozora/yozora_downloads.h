// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOADS_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOADS_H_

#include <map>
#include <string>
#include <string_view>
#include <vector>

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/task/sequenced_task_runner.h"
#include "base/timer/timer.h"
#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"
#include "components/download/content/public/all_download_item_notifier.h"

class Profile;

namespace yozora {

// Whether `item` is shown to the user. Excludes internal downloads and those
// whose target path is still undecided.
bool IsShownDownload(download::DownloadItem* item);
// Whether `item` is dangerous or insecure and waits for the user to accept it.
bool IsBlockedDownload(const download::DownloadItem* item);
// Whether `item` has finished and belongs in the list of downloads.
bool IsListedDownload(download::DownloadItem* item);

// The downloads made with this profile, finished and running, wherever they
// were saved. Files that other apps put into the Downloads folder are not
// included.
class Downloads final : public download::AllDownloadItemNotifier::Observer {
 public:
  struct File {
    // The GUID of the download.
    std::string id;
    std::string name;
    // "2.4 MB". Empty if the file is missing.
    std::string size;
    // The time today and yesterday, and the day before that.
    std::string when;
    // "Today", "Yesterday", or a month.
    std::string group;
    // The URL of the icon, or of a thumbnail for images: see yozora_pictures.h.
    // It changes with the file, so that the icon is loaded again.
    std::string icon;
    // The file was deleted, moved or renamed.
    bool missing = false;
  };
  struct Running {
    std::string id;
    std::string name;
    std::string note;
    std::string icon;
    // From 0 to 1, or below that if it is not known.
    double progress = -1;
    bool blocked = false;
    // Interrupted, and can be resumed.
    bool failed = false;
  };

  // `changed` runs on this sequence, and never from within a call.
  Downloads(Profile* profile, base::RepeatingClosure changed);
  ~Downloads() override;
  Downloads(const Downloads&) = delete;
  Downloads& operator=(const Downloads&) = delete;

  // Starts to look up the files on the disk, which only the Library page needs.
  void Show();
  // Looks them up again: no event reports that a file was moved or deleted.
  void Refresh();

  // Whether the files have been looked up.
  bool ready() const { return ready_; }
  // Finished downloads, newest first.
  std::vector<File> Files() const;
  // Includes downloads that failed since the browser started, until they are
  // retried or removed.
  std::vector<Running> InProgress() const;
  // The combined progress of all running downloads from 0 to 1, or negative if
  // there are none. Includes blocked downloads only in private windows.
  double Progress() const;

  // "open", "show" and "remove" take the id of a finished download, "cancel"
  // and "retry" that of an unfinished one, "folder" nothing. "remove" only
  // takes the download off the list and never touches its file. Runs `done`
  // with false if the action failed.
  void Act(std::string_view action,
           const std::string& id,
           base::OnceCallback<void(bool)> done);

 private:
  void Read();
  void OnRead(std::vector<std::string> ids, std::vector<DownloadFile> files);
  void OnItemsChanged();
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
  // What was last found on the disk, by the GUID of the download.
  std::map<std::string, DownloadFile> on_disk_;
  bool shown_ = false;
  bool ready_ = false;
  bool reading_ = false;
  bool again_ = false;
  // A running download changes many times a second.
  base::OneShotTimer announce_;
  base::WeakPtrFactory<Downloads> weak_factory_{this};
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_DOWNLOADS_H_
