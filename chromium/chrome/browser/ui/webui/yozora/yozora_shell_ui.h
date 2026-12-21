// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_UI_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_UI_H_

#include <memory>

#include "chrome/browser/ui/webui/yozora/yozora_shell.mojom.h"
#include "chrome/common/webui_url_constants.h"
#include "components/browser_apis/tab_strip/tab_strip_api.mojom.h"
#include "components/browser_apis/tab_strip/tab_strip_ui_controller.mojom.h"
#include "content/public/browser/webui_config.h"
#include "mojo/public/cpp/bindings/pending_receiver.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/receiver.h"
#include "ui/webui/mojo_web_ui_controller.h"

namespace yozora {

class ShellHandler;
class ShellUI;

class ShellUIConfig : public content::DefaultWebUIConfig<ShellUI> {
 public:
  ShellUIConfig()
      : DefaultWebUIConfig(content::kChromeUIScheme,
                           chrome::kChromeUIYozoraShellHost) {}
};

// chrome://yozora-shell: everything in a Yozora window that is not a web
// page. The page is Yozora's own interface, built outside this tree; this
// serves it and hands it the tabs of the window it is in.
class ShellUI : public ui::MojoWebUIController,
                  public mojom::ShellHandlerFactory {
 public:
  explicit ShellUI(content::WebUI* web_ui);
  ShellUI(const ShellUI&) = delete;
  ShellUI& operator=(const ShellUI&) = delete;
  ~ShellUI() override;

  // Part of the window, not a page in a tab: developer tools and automation
  // list it with the browser's own interface, not among the tabs.
  DisplayDisposition GetDisplayDisposition() const override;

  void BindInterface(
      mojo::PendingReceiver<mojom::ShellHandlerFactory> receiver);
  void BindInterface(
      mojo::PendingReceiver<tabs_api::mojom::TabStripService> receiver);
  void BindInterface(
      mojo::PendingReceiver<tabs_api::mojom::TabStripUIController> receiver);

 private:
  // mojom::ShellHandlerFactory:
  void CreateShellHandler(
      mojo::PendingRemote<mojom::ShellPage> page,
      mojo::PendingReceiver<mojom::ShellHandler> handler) override;

  std::unique_ptr<ShellHandler> handler_;
  mojo::Receiver<mojom::ShellHandlerFactory> factory_receiver_{this};

  WEB_UI_CONTROLLER_TYPE_DECL();
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_SHELL_UI_H_
