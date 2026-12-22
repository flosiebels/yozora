// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_blocker.h"

#include <optional>
#include <string>
#include <string_view>
#include <utility>

#include "base/containers/span.h"
#include "base/functional/bind.h"
#include "base/functional/callback.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/memory/scoped_refptr.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/strcat.h"
#include "base/strings/string_util.h"
#include "base/strings/string_view_util.h"
#include "base/task/sequenced_task_runner.h"
#include "base/time/time.h"
#include "base/timer/timer.h"
#include "base/values.h"
#include "chrome/browser/extensions/yozora_ublock_origin.h"
#include "components/sessions/content/session_tab_helper.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/devtools_agent_host.h"
#include "content/public/browser/devtools_agent_host_client.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/web_contents.h"
#include "extensions/browser/extension_host.h"
#include "extensions/browser/process_manager.h"
#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "net/base/url_util.h"
#include "url/gurl.h"

namespace yozora {

namespace {

// How long the blocker has to answer.
constexpr base::TimeDelta kAnswerTimeout = base::Seconds(5);

// Runs one expression in the page the extension keeps in the background,
// among the extension's own scripts, and says whether it came to `true`.
//
// The browser may run scripts in its own pages and in no others. What it
// can do to any page is what its developer tools do, and this is that: it
// attaches to the background page as the developer tools would, asks for
// the expression to be evaluated, and lets go again. Nothing is shown.
// The object owns itself, and is gone once it has answered.
class BackgroundScript : public content::DevToolsAgentHostClient {
 public:
  static void Run(content::WebContents* background,
                  const std::string& expression,
                  base::OnceCallback<void(bool)> done) {
    // Deleted by Finish().
    auto* const script = new BackgroundScript(std::move(done));
    script->Start(background, expression);
  }

  BackgroundScript(const BackgroundScript&) = delete;
  BackgroundScript& operator=(const BackgroundScript&) = delete;
  ~BackgroundScript() override = default;

  // content::DevToolsAgentHostClient:
  void DispatchProtocolMessage(content::DevToolsAgentHost* agent_host,
                               base::span<const uint8_t> message) override {
    const std::optional<base::DictValue> answer = base::JSONReader::ReadDict(
        base::as_string_view(message), base::JSON_PARSE_RFC);
    // Only the answer to the one question asked: the page may also tell of
    // other things going on in it.
    if (!answer || answer->FindInt("id") != kQuestion) {
      return;
    }
    Finish(answer->FindBoolByDottedPath("result.result.value").value_or(false));
  }

  void AgentHostClosed(content::DevToolsAgentHost* agent_host) override {
    host_.reset();
    Finish(false);
  }

 private:
  static constexpr int kQuestion = 1;

  explicit BackgroundScript(base::OnceCallback<void(bool)> done)
      : done_(std::move(done)) {}

  void Start(content::WebContents* background, const std::string& expression) {
    host_ = content::DevToolsAgentHost::GetOrCreateFor(background);
    if (!host_ || !host_->AttachClient(this)) {
      host_.reset();
      Finish(false);
      return;
    }
    base::DictValue question;
    question.Set("id", kQuestion);
    question.Set("method", "Runtime.evaluate");
    question.Set("params", base::DictValue()
                               .Set("expression", expression)
                               .Set("returnByValue", true));
    const std::string message =
        base::WriteJson(question).value_or(std::string());
    timeout_.Start(FROM_HERE, kAnswerTimeout,
                   base::BindOnce(&BackgroundScript::Finish,
                                  base::Unretained(this), false));
    host_->DispatchProtocolMessage(this, base::as_byte_span(message));
  }

  void Finish(bool answer) {
    if (!done_) {
      return;
    }
    timeout_.Stop();
    std::move(done_).Run(answer);
    if (host_) {
      host_->DetachClient(this);
      host_.reset();
    }
    base::SequencedTaskRunner::GetCurrentDefault()->DeleteSoon(FROM_HERE, this);
  }

  base::OnceCallback<void(bool)> done_;
  scoped_refptr<content::DevToolsAgentHost> host_;
  base::OneShotTimer timeout_;
};

}  // namespace

bool BlockerIsOnFor(const std::string& button_title) {
  // uBlock Origin's vapi-background.js writes "uBlock Origin (off)" for a
  // tab whose page it leaves alone, and its count in the brackets otherwise.
  return !base::EndsWith(button_title, "(off)");
}

std::string BlockerSiteOf(content::WebContents* tab) {
  namespace domains = net::registry_controlled_domains;
  const GURL& url = tab->GetLastCommittedURL();
  if (tab->GetBrowserContext()->IsOffTheRecord() ||
      !url.SchemeIsHTTPOrHTTPS() || !url.has_host()) {
    return std::string();
  }
  const std::string host(url.host());
  if (url.HostIsIPAddress() || net::IsLocalhost(url)) {
    return host;
  }
  // The name the address is registered under, going by the public list of
  // endings that names are registered under.
  const std::string site =
      domains::GetDomainAndRegistry(host, domains::INCLUDE_PRIVATE_REGISTRIES);
  if (!site.empty()) {
    return site;
  }
  // No such name: the host is either one of those endings itself, or a name
  // with no ending the list knows, as a machine of the local network has
  // ("router").
  return domains::HostIsRegistryIdentifier(host,
                                           domains::INCLUDE_PRIVATE_REGISTRIES)
             ? std::string()
             : host;
}

namespace {

// The blocker's background page, where its settings are; null while it is
// not running.
content::WebContents* BlockerPage(content::BrowserContext* context) {
  extensions::ProcessManager* const processes =
      extensions::ProcessManager::Get(context);
  extensions::ExtensionHost* const background =
      processes ? processes->GetBackgroundHostForExtension(kUBlockOriginId)
                : nullptr;
  return background ? background->host_contents() : nullptr;
}

}  // namespace

void GetBlockerUpdates(content::BrowserContext* context,
                       base::OnceCallback<void(bool, bool)> done) {
  content::WebContents* const page = BlockerPage(context);
  if (!page) {
    std::move(done).Run(false, false);
    return;
  }
  // First whether the blocker has read its settings (it does so in the
  // first seconds after a start, and until then has only what it begins
  // with); then its setting "autoUpdate" (js/background.js), as one of
  // three answers. A script that could not be run is answered with false
  // like one that found false, so "off" is only taken from a script that
  // says so in so many words: what could not be asked is not known.
  BackgroundScript::Run(
      page,
      "(() => {"
      "  const blocker = globalThis['\\u00b5Block'];"
      "  return blocker?.readyToFilter === true &&"
      "      blocker.userSettings?.autoUpdate === true;"
      "})()",
      base::BindOnce(
          [](base::WeakPtr<content::WebContents> page,
             base::OnceCallback<void(bool, bool)> done, bool on) {
            if (on) {
              std::move(done).Run(true, true);
              return;
            }
            if (!page) {
              std::move(done).Run(false, false);
              return;
            }
            BackgroundScript::Run(
                page.get(),
                "(() => {"
                "  const blocker = globalThis['\\u00b5Block'];"
                "  return blocker?.readyToFilter === true &&"
                "      blocker.userSettings?.autoUpdate === false;"
                "})()",
                base::BindOnce(
                    [](base::OnceCallback<void(bool, bool)> done, bool off) {
                      std::move(done).Run(off, false);
                    },
                    std::move(done)));
          },
          page->GetWeakPtr(), std::move(done)));
}

void SetBlockerUpdates(content::BrowserContext* context,
                       bool on,
                       base::OnceCallback<void(bool)> done) {
  content::WebContents* const page = BlockerPage(context);
  if (!page) {
    std::move(done).Run(false);
    return;
  }
  // What the blocker's own settings page does (js/ublock.js,
  // changeUserSettings), which also keeps the setting. Not before the
  // blocker has read its settings: what it then reads would undo it.
  const std::string value = on ? "true" : "false";
  BackgroundScript::Run(
      page,
      base::StrCat({
          "(() => {"
          "  const blocker = globalThis['\\u00b5Block'];"
          "  if (blocker?.readyToFilter !== true) return false;"
          "  if (typeof blocker.changeUserSettings !== 'function') return false;"
          "  blocker.changeUserSettings('autoUpdate', ",
          value,
          ");"
          "  return blocker.userSettings.autoUpdate === ",
          value,
          ";"
          "})()",
      }),
      std::move(done));
}

void SetBlockerOn(content::WebContents* tab,
                  const std::string& site,
                  bool on,
                  base::OnceCallback<void(bool)> done) {
  const GURL& url = tab->GetLastCommittedURL();
  extensions::ProcessManager* const processes =
      extensions::ProcessManager::Get(tab->GetBrowserContext());
  extensions::ExtensionHost* const background =
      processes ? processes->GetBackgroundHostForExtension(kUBlockOriginId)
                : nullptr;
  const SessionID id = sessions::SessionTabHelper::IdForTab(tab);
  if (!background || !background->host_contents() || !id.is_valid() ||
      site.empty() || BlockerSiteOf(tab) != site) {
    std::move(done).Run(false);
    return;
  }
  // What uBlock Origin's own switch does (js/messaging.js, the message
  // "toggleTrustedStatus"). To leave the site alone, the site's own name is
  // put among the trusted sites, which takes its pages under every other
  // name of the site with it. To filter it again, everything is taken from
  // the list that has the page in front left alone. The button is then
  // drawn anew, which is how the browser hears of the change. The two
  // addresses go in as strings of JSON values, which are strings of a
  // script too: nothing of them is read as code.
  const auto quoted = [](const std::string& address) {
    return base::WriteJson(base::Value(address)).value_or("\"\"");
  };
  const std::string page_address = quoted(url.spec());
  const std::string switched_address =
      on ? page_address
         : quoted(base::StrCat({url.scheme(), "://", site, "/"}));
  const std::string expression = base::StrCat({
      "(() => {"
      "  const blocker = globalThis['\\u00b5Block'];"
      "  const page = blocker?.pageStoreFromTabId?.(",
      base::NumberToString(id.id()),
      ");"
      "  if (typeof page?.toggleTrustedStatus !== 'function') return false;"
      "  page.toggleTrustedStatus(",
      switched_address,
      ", '', ",
      on ? "false" : "true",
      ");"
      "  blocker.updateToolbarIcon(",
      base::NumberToString(id.id()),
      ", 0b111);"
      "  return blocker.isTrustedSite(",
      page_address,
      ") === ",
      on ? "false" : "true",
      ";"
      "})()",
  });
  BackgroundScript::Run(
      background->host_contents(), expression,
      base::BindOnce(
          [](base::WeakPtr<content::WebContents> tab, std::string site,
             base::OnceCallback<void(bool)> done, bool switched) {
            // The page as it now is, if the tab is still on that site: a
            // page may have changed its own address in the meantime, and
            // is the same page for that.
            if (switched && tab && BlockerSiteOf(tab.get()) == site) {
              tab->GetController().Reload(content::ReloadType::NORMAL,
                                          /*check_for_repost=*/true);
            }
            std::move(done).Run(switched);
          },
          tab->GetWeakPtr(), site, std::move(done)));
}

}  // namespace yozora
