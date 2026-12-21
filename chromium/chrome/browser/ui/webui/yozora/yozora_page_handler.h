// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PAGE_HANDLER_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PAGE_HANDLER_H_

#include <cstdint>
#include <string>
#include <vector>

#include "base/memory/raw_ptr.h"
#include "chrome/browser/ui/webui/yozora/yozora_page.mojom.h"
#include "mojo/public/cpp/bindings/receiver.h"

class Profile;
namespace content {
class WebContents;
}

namespace yozora {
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
  void SetSetting(mojom::Setting setting, bool on) override;
  void SetArchiveHours(int32_t hours) override;
  void SetRoute(const std::string& pattern,
                const std::string& space_id,
                SetRouteCallback callback) override;
  void RestoreArchived(const std::string& id,
                       RestoreArchivedCallback callback) override;
  void ForgetArchived(const std::string& id) override;
  void ClearArchive() override;
  void GetBookmarksBar(GetBookmarksBarCallback callback) override;
  void PinBookmarks(const std::vector<uint32_t>& indices,
                    PinBookmarksCallback callback) override;
  void IsDefaultBrowser(IsDefaultBrowserCallback callback) override;
  void SetAsDefaultBrowser() override;
  void SetAppIcon(const std::string& name) override;
  void GetBlockerUpdates(GetBlockerUpdatesCallback callback) override;
  void SetBlockerUpdates(bool on, SetBlockerUpdatesCallback callback) override;
  void ReadWhiteboards(ReadWhiteboardsCallback callback) override;
  void WriteWhiteboard(const std::string& id,
                       const std::string& text,
                       double expected,
                       WriteWhiteboardCallback callback) override;
  void DeleteWhiteboard(const std::string& id,
                        double expected,
                        DeleteWhiteboardCallback callback) override;

 private:
  Workspace* GetWorkspace() const;
  const raw_ptr<content::WebContents> contents_;
  const raw_ptr<Profile> profile_;
  mojo::Receiver<mojom::PageHandler> receiver_;
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_PAGE_HANDLER_H_
