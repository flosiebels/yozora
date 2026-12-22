// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_shell_host.h"

#include <memory>

#include "base/memory/raw_ptr.h"
#include "base/supports_user_data.h"
#include "content/public/browser/web_contents.h"

namespace yozora {

namespace {

const char kShellHostKey[] = "yozora_shell_host";

struct HostHolder : public base::SupportsUserData::Data {
  explicit HostHolder(ShellHost* host) : host(host) {}
  raw_ptr<ShellHost> host;
};

}  // namespace

// static
ShellHost* ShellHost::FromWebContents(content::WebContents* web_contents) {
  auto* holder =
      static_cast<HostHolder*>(web_contents->GetUserData(kShellHostKey));
  return holder ? holder->host.get() : nullptr;
}

// static
void ShellHost::Set(content::WebContents* web_contents, ShellHost* host) {
  if (host) {
    web_contents->SetUserData(kShellHostKey,
                              std::make_unique<HostHolder>(host));
  } else {
    web_contents->RemoveUserData(kShellHostKey);
  }
}

}  // namespace yozora
