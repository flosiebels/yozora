// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_ui.h"

#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/memory/ref_counted_memory.h"
#include "base/memory/weak_ptr.h"
#include "base/task/thread_pool.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/webui/favicon_source.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/browser/ui/webui/yozora/yozora_download_files.h"
#include "chrome/browser/ui/webui/yozora/yozora_page_handler.h"
#include "chrome/browser/ui/webui/yozora/yozora_pictures.h"
#include "chrome/browser/ui/webui/yozora/yozora_settings_handler.h"
#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "chrome/grit/yozora_shell_resources.h"
#include "chrome/grit/yozora_shell_resources_map.h"
#include "components/download/public/common/download_item.h"
#include "components/favicon_base/favicon_url_parser.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/download_manager.h"
#include "content/public/browser/url_data_source.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_ui.h"
#include "content/public/browser/web_ui_data_source.h"
#include "services/network/public/mojom/content_security_policy.mojom.h"
#include "ui/webui/webui_util.h"

namespace yozora {

base::FilePath WhiteboardsDir(Profile* profile) {
  return profile->GetOriginalProfile()->GetPath().AppendASCII(
      "Yozora Whiteboards");
}

namespace {

// The whiteboard and the picture named by the requested URL, if it is of
// the shape whiteboard-image/<whiteboard>/<picture>.png.
std::optional<std::pair<std::string, std::string>> WhiteboardImageOf(
    const std::string& path) {
  constexpr std::string_view kPrefix = "whiteboard-image/";
  const std::string_view plain =
      std::string_view(path).substr(0, path.find_first_of("?#"));
  if (!plain.starts_with(kPrefix)) {
    return std::nullopt;
  }
  const std::string_view rest = plain.substr(kPrefix.size());
  const size_t slash = rest.find('/');
  if (slash == std::string_view::npos) {
    return std::nullopt;
  }
  const std::string_view id = rest.substr(0, slash);
  const std::string_view image = rest.substr(slash + 1);
  if (!IsWhiteboardId(id) || !IsWhiteboardImage(image)) {
    return std::nullopt;
  }
  return std::make_pair(std::string(id), std::string(image));
}

// The GUID of the download whose icon is asked for.
std::optional<std::string> DownloadIconOf(const std::string& path) {
  constexpr std::string_view kPrefix = "file-icon/";
  const std::string_view plain =
      std::string_view(path).substr(0, path.find_first_of("?#"));
  if (!plain.starts_with(kPrefix) || plain.size() == kPrefix.size()) {
    return std::nullopt;
  }
  return std::string(plain.substr(kPrefix.size()));
}

void SendImage(base::WeakPtr<content::BrowserContext> context,
               const std::string& path,
               content::WebUIDataSource::GotDataCallback got) {
  auto* const profile = Profile::FromBrowserContext(context.get());
  const auto id = DownloadIconOf(path);
  auto* const item = profile && id
                         ? profile->GetDownloadManager()->GetDownloadByGuid(*id)
                         : nullptr;
  const auto image = WhiteboardImageOf(path);
  if (!profile || (!item && (!image || profile->IsOffTheRecord()))) {
    std::move(got).Run(nullptr);
    return;
  }
  auto send = base::BindOnce(
      [](content::WebUIDataSource::GotDataCallback got,
         std::optional<std::vector<uint8_t>> png) {
        std::move(got).Run(
            png ? base::MakeRefCounted<base::RefCountedBytes>(std::move(*png))
                : nullptr);
      },
      std::move(got));
  // A download that has no path yet still has a name, which is enough for the
  // icon of its type.
  base::FilePath file;
  if (item) {
    file = item->GetTargetFilePath().empty() ? item->GetFileNameToReportUser()
                                             : item->GetTargetFilePath();
  }
  if (item && item->GetState() == download::DownloadItem::COMPLETE &&
      path.ends_with(kPictureMark)) {
    ReadPicture(file, /*version=*/path, /*first=*/false, std::move(send));
    return;
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      item ? base::BindOnce(&ReadDownloadIcon, file)
           : base::BindOnce(&ReadWhiteboardImage, WhiteboardsDir(profile),
                            image->first, image->second),
      std::move(send));
}

}  // namespace

YozoraUI::YozoraUI(content::WebUI* web_ui)
    : ui::MojoWebUIController(web_ui, /*enable_chrome_send=*/false) {
  content::WebUIDataSource* source = content::WebUIDataSource::CreateAndAdd(
      web_ui->GetWebContents()->GetBrowserContext(),
      chrome::kChromeUIYozoraShellHost);

  webui::SetupWebUIDataSource(source, kYozoraShellResources,
                              IDR_YOZORA_SHELL_TAB_HTML);
  // The language of the pages, and what their scripts say in it.
  source->AddString("yozoraLanguage", TextLanguage());
  source->AddString("yozoraTexts", Translations());
  source->OverrideContentSecurityPolicy(
      network::mojom::CSPDirectiveName::ImgSrc,
      "img-src 'self' data: chrome://favicon2;");
  Profile* const profile = Profile::FromWebUI(web_ui);
  // The icons and thumbnails of downloads, at file-icon/<GUID>. Only files that
  // were downloaded with this profile can be named.
  // The pictures of whiteboards, which are files in the profile's folder, at
  // whiteboard-image/<whiteboard>/<picture>.png. Only names of that shape are
  // looked for, and only in the whiteboards' own folder.
  source->SetRequestFilter(
      base::BindRepeating([](const std::string& path) {
        return WhiteboardImageOf(path).has_value() ||
               DownloadIconOf(path).has_value();
      }),
      base::BindRepeating(&SendImage, profile->GetWeakPtr()));
  content::URLDataSource::Add(
      profile, std::make_unique<FaviconSource>(
                   profile, chrome::FaviconUrlFormat::kFavicon2));
}

YozoraUI::~YozoraUI() = default;

WEB_UI_CONTROLLER_TYPE_IMPL(YozoraUI)

YozoraUI::DisplayDisposition YozoraUI::GetDisplayDisposition() const {
  // The frame and ordinary in-tab pages share the same WebUI origin.
  return WindowController::IsSurface(web_ui()->GetWebContents())
             ? DisplayDisposition::kUIElement
             : DisplayDisposition::kRegularPage;
}

void YozoraUI::BindInterface(
    mojo::PendingReceiver<mojom::PageHandler> receiver) {
  if (WindowController::IsSurface(web_ui()->GetWebContents()))
    return;
  handler_ = std::make_unique<PageHandler>(web_ui()->GetWebContents(),
                                           std::move(receiver));
}

void YozoraUI::BindInterface(
    mojo::PendingReceiver<mojom::SettingsHandler> receiver) {
  if (WindowController::IsSurface(web_ui()->GetWebContents()))
    return;
  settings_handler_ = std::make_unique<SettingsHandler>(
      web_ui()->GetWebContents(), std::move(receiver));
}

void YozoraUI::BindInterface(
    mojo::PendingReceiver<mojom::SurfaceHandler> receiver) {
  WindowController::Bind(web_ui()->GetWebContents(), std::move(receiver));
}

}  // namespace yozora
