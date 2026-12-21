// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_shell_ui.h"

#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/memory/ref_counted_memory.h"
#include "base/task/thread_pool.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/tab_strip_api/controllers/tab_strip_ui_controller_impl.h"
#include "chrome/browser/ui/tabs/tab_strip_api/tab_strip_service_feature.h"
#include "chrome/browser/ui/webui/favicon_source.h"
#include "chrome/browser/ui/webui/webui_embedding_context.h"
#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"
#include "chrome/browser/ui/webui/yozora/yozora_shell_handler.h"
#include "chrome/grit/tab_strip_api_resources_map.h"
#include "chrome/grit/yozora_shell_resources.h"
#include "chrome/grit/yozora_shell_resources_map.h"
#include "components/favicon_base/favicon_url_parser.h"
#include "content/public/browser/url_data_source.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_ui.h"
#include "content/public/browser/web_ui_data_source.h"
#include "services/network/public/mojom/content_security_policy.mojom.h"
#include "ui/webui/webui_util.h"

namespace yozora {

namespace {

// The whiteboard and the picture an address of the shell's names, if it is of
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

}  // namespace

ShellUI::ShellUI(content::WebUI* web_ui)
    : ui::MojoWebUIController(web_ui, /*enable_chrome_send=*/false) {
  content::WebUIDataSource* source = content::WebUIDataSource::CreateAndAdd(
      web_ui->GetWebContents()->GetBrowserContext(),
      chrome::kChromeUIYozoraShellHost);

  webui::SetupWebUIDataSource(source, kYozoraShellResources,
                              IDR_YOZORA_SHELL_SHELL_HTML);
  // The tab strip's interface and its helpers, at /tab_strip_api/.
  source->AddResourcePaths(kTabStripApiResources);

  // A tab's icon arrives from the tab strip as a data: address. The icon of
  // a page that is not open (one suggested from history or the bookmarks)
  // the browser serves from what it has kept, at chrome://favicon2.
  source->OverrideContentSecurityPolicy(
      network::mojom::CSPDirectiveName::ImgSrc,
      "img-src 'self' data: chrome://favicon2;");
  Profile* const profile = Profile::FromWebUI(web_ui);
  // The pictures of whiteboards, which are files in the profile's folder, at
  // whiteboard-image/<whiteboard>/<picture>.png. Only names of that shape are looked
  // for, and only in the whiteboards' own folder.
  if (!profile->IsOffTheRecord()) {
    source->SetRequestFilter(
        base::BindRepeating([](const std::string& path) {
          return WhiteboardImageOf(path).has_value();
        }),
        base::BindRepeating(
            [](base::FilePath dir, const std::string& path,
               content::WebUIDataSource::GotDataCallback got) {
              const auto names = WhiteboardImageOf(path);
              if (!names) {
                std::move(got).Run(nullptr);
                return;
              }
              base::ThreadPool::PostTaskAndReplyWithResult(
                  FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
                  base::BindOnce(&ReadWhiteboardImage, std::move(dir), names->first,
                                 names->second),
                  base::BindOnce(
                      [](content::WebUIDataSource::GotDataCallback got,
                         std::optional<std::vector<uint8_t>> png) {
                        std::move(got).Run(
                            png ? base::MakeRefCounted<base::RefCountedBytes>(
                                      std::move(*png))
                                : nullptr);
                      },
                      std::move(got)));
            },
            WhiteboardsDir(profile)));
  }
  content::URLDataSource::Add(
      profile, std::make_unique<FaviconSource>(
                   profile, chrome::FaviconUrlFormat::kFavicon2));
}

ShellUI::~ShellUI() = default;

WEB_UI_CONTROLLER_TYPE_IMPL(ShellUI)

content::WebUIController::DisplayDisposition ShellUI::GetDisplayDisposition()
    const {
  return DisplayDisposition::kUIElement;
}

void ShellUI::BindInterface(
    mojo::PendingReceiver<mojom::ShellHandlerFactory> receiver) {
  factory_receiver_.reset();
  factory_receiver_.Bind(std::move(receiver));
}

void ShellUI::BindInterface(
    mojo::PendingReceiver<tabs_api::mojom::TabStripService> receiver) {
  BrowserWindowInterface* browser =
      webui::GetBrowserWindowInterface(web_ui()->GetWebContents());
  auto* feature = browser ? TabStripServiceFeature::From(browser) : nullptr;
  // A shell that is in no window has no tabs to show; the page is left
  // without an answer, and says so.
  if (feature) {
    feature->Accept(std::move(receiver));
  }
}

void ShellUI::BindInterface(
    mojo::PendingReceiver<tabs_api::mojom::TabStripUIController> receiver) {
  BrowserWindowInterface* browser =
      webui::GetBrowserWindowInterface(web_ui()->GetWebContents());
  auto* controller =
      browser ? tabs_api::TabStripUIControllerImpl::From(browser) : nullptr;
  if (controller) {
    controller->Bind(std::move(receiver));
  }
}

void ShellUI::CreateShellHandler(
    mojo::PendingRemote<mojom::ShellPage> page,
    mojo::PendingReceiver<mojom::ShellHandler> handler) {
  BrowserWindowInterface* browser =
      webui::GetBrowserWindowInterface(web_ui()->GetWebContents());
  if (!browser) {
    return;
  }
  handler_ = std::make_unique<ShellHandler>(web_ui()->GetWebContents(), browser,
                                            std::move(handler),
                                            std::move(page));
}

}  // namespace yozora
