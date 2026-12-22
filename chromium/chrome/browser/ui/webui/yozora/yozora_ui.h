// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_UI_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_UI_H_

#include <memory>

#include "chrome/browser/ui/webui/yozora/yozora_page.mojom.h"
#include "chrome/common/webui_url_constants.h"
#include "content/public/browser/webui_config.h"
#include "mojo/public/cpp/bindings/pending_receiver.h"
#include "ui/webui/mojo_web_ui_controller.h"

namespace yozora {
class PageHandler;
class SettingsHandler;
class YozoraUI;

// Keep the existing host so saved links and restored tabs still work.
class YozoraUIConfig final : public content::DefaultWebUIConfig<YozoraUI> {
 public:
  YozoraUIConfig()
      : DefaultWebUIConfig(content::kChromeUIScheme,
                           chrome::kChromeUIYozoraShellHost) {}
};

class YozoraUI final : public ui::MojoWebUIController {
 public:
  explicit YozoraUI(content::WebUI* web_ui);
  ~YozoraUI() override;
  DisplayDisposition GetDisplayDisposition() const override;

  void BindInterface(mojo::PendingReceiver<mojom::PageHandler> receiver);

  void BindInterface(mojo::PendingReceiver<mojom::SettingsHandler> receiver);

  void BindInterface(mojo::PendingReceiver<mojom::SurfaceHandler> receiver);

 private:
  std::unique_ptr<PageHandler> handler_;
  std::unique_ptr<SettingsHandler> settings_handler_;

  WEB_UI_CONTROLLER_TYPE_DECL();
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_UI_H_
