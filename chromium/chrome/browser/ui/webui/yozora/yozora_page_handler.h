// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PAGE_HANDLER_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PAGE_HANDLER_H_

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include "base/callback_list.h"
#include "base/memory/raw_ptr.h"
#include "chrome/browser/ui/webui/yozora/yozora_page.mojom.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/receiver.h"
#include "mojo/public/cpp/bindings/remote.h"

class Profile;
namespace content {
class WebContents;
}

namespace yozora {
class Downloads;
class Workspace;

class PageHandler final : public mojom::PageHandler {
 public:
  PageHandler(content::WebContents* contents,
              mojo::PendingReceiver<mojom::PageHandler> receiver);
  ~PageHandler() override;
  PageHandler(const PageHandler&) = delete;
  PageHandler& operator=(const PageHandler&) = delete;

  void OpenDestination(const std::string& destination) override;
  void GetPageState(GetPageStateCallback callback) override;
  void SetSearchSuggestions(bool on) override;
  void RestoreArchived(const std::string& id,
                       RestoreArchivedCallback callback) override;
  void ForgetArchived(const std::string& id) override;
  void ClearArchive() override;
  void GetBookmarksBar(GetBookmarksBarCallback callback) override;
  void PinBookmarks(const std::vector<uint32_t>& indices,
                    PinBookmarksCallback callback) override;
  void IsDefaultBrowser(IsDefaultBrowserCallback callback) override;
  void SetAsDefaultBrowser() override;
  void ReadWhiteboards(ReadWhiteboardsCallback callback) override;
  void WriteWhiteboard(const std::string& id,
                       const std::string& text,
                       double expected,
                       WriteWhiteboardCallback callback) override;
  void DeleteWhiteboard(const std::string& id,
                        double expected,
                        DeleteWhiteboardCallback callback) override;
  void WriteWhiteboardImage(const std::string& id,
                            const std::string& name,
                            const std::string& png,
                            WriteWhiteboardImageCallback callback) override;
  void CopyWhiteboardImage(const std::string& from,
                           const std::string& name,
                           const std::string& to,
                           const std::string& new_name,
                           CopyWhiteboardImageCallback callback) override;
  void Paste() override;
  void WatchDownloads(
      mojo::PendingRemote<mojom::DownloadsClient> client) override;
  void ActOnDownload(const std::string& action,
                     const std::string& id,
                     ActOnDownloadCallback callback) override;
  void RefreshDownloads() override;
  void OpenWhiteboard(const std::string& id) override;
  void GetCaptureTimes(GetCaptureTimesCallback callback) override;
  void WatchLibrary(mojo::PendingRemote<mojom::LibraryClient> client) override;
  void LookedAt(const std::vector<std::string>& names) override;

 private:
  Workspace* GetWorkspace() const;
  void SendDownloads();
  void SendLibrary();
  const raw_ptr<content::WebContents> contents_;
  const raw_ptr<Profile> profile_;
  mojo::Receiver<mojom::PageHandler> receiver_;
  mojo::Remote<mojom::DownloadsClient> downloads_client_;
  // Created when a page asks for downloads.
  std::unique_ptr<Downloads> downloads_;
  mojo::Remote<mojom::LibraryClient> library_client_;
  base::CallbackListSubscription library_changed_;
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PAGE_HANDLER_H_
