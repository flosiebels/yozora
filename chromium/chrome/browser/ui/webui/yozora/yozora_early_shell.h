// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_EARLY_SHELL_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_EARLY_SHELL_H_

#include <memory>

#include "chrome/browser/ui/webui/yozora/yozora_page.mojom.h"
#include "content/public/browser/web_contents_user_data.h"
#include "mojo/public/cpp/bindings/pending_receiver.h"

class Profile;

namespace content {
class WebContents;
}  // namespace content

namespace yozora {

// The shell's page of the browser's first window is loaded before there is a
// window. The page is drawn by a process of its own, which takes about as long
// to start as the browser takes to build the window: side by side, neither
// waits for the other.

// Begins to load it, for a window of `profile`. For when the browser starts
// and `profile` has just been opened. It is not kept for long if no window
// comes to need it.
void LoadShellEarly(Profile* profile);

// For just before the window is made, which keeps the browser's main thread
// busy: lets it run other tasks until the page begun above is on its way to
// the process that draws it, which then goes on with it alone. That takes a
// few milliseconds, and it gives up after some more. Does nothing if no such
// page is waiting for a window of `profile`.
void SendShellAhead(Profile* profile);

// The shell's page for a window of `profile` that is being made, loading: the
// one begun above, if there is one that is not taken yet, or a new one.
std::unique_ptr<content::WebContents> TakeShell(Profile* profile);

// Marks a page begun that way as the browser's own, as WindowController does
// for the pages of its window, until it is in one. Keeps what the page asks
// its window for until then.
class ShellInWaiting : public content::WebContentsUserData<ShellInWaiting> {
 public:
  ~ShellInWaiting() override;

  mojo::PendingReceiver<mojom::SurfaceHandler> handler;

 private:
  friend content::WebContentsUserData<ShellInWaiting>;
  explicit ShellInWaiting(content::WebContents* page);
  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_EARLY_SHELL_H_
