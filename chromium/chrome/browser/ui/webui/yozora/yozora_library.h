// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LIBRARY_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LIBRARY_H_

#include <cstdint>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/callback_list.h"
#include "base/containers/flat_set.h"
#include "base/functional/callback_forward.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/supports_user_data.h"
#include "chrome/browser/ui/yozora/window_frame.h"
#include "components/download/content/public/all_download_item_notifier.h"

class Profile;

namespace yozora {

// Tracks which items in a profile's Library the user has not seen: finished,
// blocked and failed downloads, and captures. Also shows the notices for
// downloads, in the last used window. Not persisted.
class Library final : public base::SupportsUserData::Data,
                      public download::AllDownloadItemNotifier::Observer {
 public:
  // Returns null for private windows, which have no Library.
  static Library* Of(Profile* profile);

  explicit Library(Profile* profile);
  Library(const Library&) = delete;
  Library& operator=(const Library&) = delete;
  ~Library() override;

  // Runs `changed` whenever the set of unseen items changes, and when a
  // download ends without a notice.
  [[nodiscard]] base::CallbackListSubscription Observe(
      base::RepeatingClosure changed);

  // The unseen items: the GUIDs of downloads and the names of capture images.
  const std::vector<std::string>& downloads() const { return downloads_; }
  const std::vector<std::string>& captures() const { return captures_; }
  bool HasNews() const { return !downloads_.empty() || !captures_.empty(); }
  bool IsNew(const std::string& id) const;
  // Marks items as seen.
  void LookedAt(const std::vector<std::string>& ids);

  // Whether a download was interrupted since the browser started and has not
  // been resumed.
  bool HasFailed(const std::string& id) const { return failed_.contains(id); }

  bool IsRunning(const std::string& id) const { return running_.contains(id); }

  // Adds a capture image. The window it was taken in shows the notice.
  void AddCapture(std::string id);

 private:
  // download::AllDownloadItemNotifier::Observer:
  void OnDownloadCreated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadUpdated(content::DownloadManager* manager,
                         download::DownloadItem* item) override;
  void OnDownloadRemoved(content::DownloadManager* manager,
                         download::DownloadItem* item) override;

  void Look(download::DownloadItem* item);
  void Tell(download::DownloadItem* item, LibraryNews::Kind kind);
  void ReadPictureOf(LibraryNews news);
  void ReadIconOf(LibraryNews news);
  void OnPictureRead(LibraryNews news,
                     std::optional<std::vector<uint8_t>> picture);
  void Add(LibraryNews news);
  void Forget(const std::string& id);

  const raw_ptr<Profile> profile_;
  std::vector<std::string> downloads_;
  std::vector<std::string> captures_;
  // GUIDs of downloads. Only a download in `running_` can finish or fail: the
  // notifier also reports those from the history.
  base::flat_set<std::string> running_;
  // The downloads in `running_` whose start was reported.
  base::flat_set<std::string> started_;
  base::flat_set<std::string> blocked_;
  base::flat_set<std::string> failed_;
  base::RepeatingClosureList changed_;
  download::AllDownloadItemNotifier notifier_;
  base::WeakPtrFactory<Library> weak_factory_{this};
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_LIBRARY_H_
