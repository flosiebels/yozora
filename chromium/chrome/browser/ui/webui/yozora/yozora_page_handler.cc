// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/yozora_page_handler.h"

#include <algorithm>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

#include "base/build_time.h"
#include "base/containers/flat_set.h"
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/memory/scoped_refptr.h"
#include "base/no_destructor.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/task/thread_pool.h"
#include "chrome/browser/bookmarks/bookmark_model_factory.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/shell_integration.h"
#include "chrome/browser/ui/browser_tabstrip.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/webui/webui_embedding_context.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/browser/ui/webui/yozora/yozora_app_icon.h"
#include "chrome/browser/ui/webui/yozora/yozora_blocker.h"
#include "chrome/browser/ui/webui/yozora/yozora_prefs.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "chrome/browser/ui/webui/yozora/yozora_updater.h"
#include "chrome/browser/ui/webui/yozora/yozora_version.h"
#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"
#include "chrome/browser/ui/yozora/workspace.h"
#include "chrome/common/pref_names.h"
#include "components/bookmarks/browser/bookmark_model.h"
#include "components/bookmarks/browser/bookmark_node.h"
#include "components/prefs/pref_service.h"
#include "components/version_info/version_info.h"
#include "content/public/browser/web_contents.h"
#include "mojo/public/cpp/bindings/callback_helpers.h"

namespace yozora {
namespace {
constexpr size_t kMostBookmarks = 200;
constexpr int kDeepestBookmarks = 3;

std::vector<mojom::BookmarkEntryPtr>
EntriesOf(const bookmarks::BookmarkNode* folder, int depth, size_t& left) {
  std::vector<mojom::BookmarkEntryPtr> entries;
  for (const auto& child : folder->children()) {
    if (left == 0) {
      break;
    }
    if (child->is_url()) {
      // Web pages only: a bookmark can also be a script.
      if (!child->url().SchemeIsHTTPOrHTTPS()) {
        continue;
      }
      --left;
      entries.push_back(mojom::BookmarkEntry::New(
          base::UTF16ToUTF8(child->GetTitle()), child->url(),
          std::vector<mojom::BookmarkEntryPtr>()));
    } else if (depth < kDeepestBookmarks) {
      --left;
      entries.push_back(mojom::BookmarkEntry::New(
          base::UTF16ToUTF8(child->GetTitle()), std::nullopt,
          EntriesOf(child.get(), depth + 1, left)));
    }
  }
  return entries;
}

std::vector<mojom::BookmarkEntryPtr> BookmarkBar(Profile* profile) {
  auto* model = BookmarkModelFactory::GetForBrowserContext(profile);
  if (profile->IsOffTheRecord() || !model || !model->loaded() ||
      !model->bookmark_bar_node()) {
    return {};
  }
  size_t left = kMostBookmarks;
  return EntriesOf(model->bookmark_bar_node(), 0, left);
}

Shortcut MakeShortcut(const mojom::BookmarkEntry& entry) {
  Shortcut item;
  item.title = entry.title;
  if (entry.url) {
    item.url = *entry.url;
  } else {
    item.is_folder = true;
    for (const auto& child : entry.children) {
      item.children.push_back(MakeShortcut(*child));
    }
  }
  return item;
}

}  // namespace
PageHandler::PageHandler(content::WebContents* contents,
                         mojo::PendingReceiver<mojom::PageHandler> receiver)
    : contents_(contents),
      profile_(Profile::FromBrowserContext(contents->GetBrowserContext())),
      receiver_(this, std::move(receiver)) {}

PageHandler::~PageHandler() = default;

Workspace* PageHandler::GetWorkspace() const {
  // A tab can be dragged to a different window while the page is open.
  auto* browser = webui::GetBrowserWindowInterface(contents_);
  if (!browser || browser->GetProfile() != profile_ ||
      profile_->IsOffTheRecord()) {
    return nullptr;
  }
  return Workspace::From(browser);
}

void PageHandler::OpenDestination(const std::string& destination) {
  const std::pair<std::string_view, std::string_view> destinations[] = {
      {"search", "chrome://settings/search"},
      {"extensions", "chrome://extensions"},
      {"store", "https://chromewebstore.google.com/category/extensions"},
      {"passwords", "chrome://password-manager/passwords"},
      {"privacy", "chrome://settings/privacy"},
      {"import", "chrome://settings/importData"},
      {"settings", "chrome://settings"},
      {"archive", "chrome://yozora-shell/tab.html?page=archive"},
      {"welcome", "chrome://yozora-shell/tab.html?page=welcome"},
      {"preferences", "chrome://yozora-shell/tab.html?page=settings"},
  };
  auto* browser = webui::GetBrowserWindowInterface(contents_);
  if (!browser || browser->GetProfile() != profile_)
    return;
  for (const auto& [name, url] : destinations) {
    if (name == destination) {
      chrome::AddTabAt(browser, GURL(url), -1, true);
      return;
    }
  }
}

void PageHandler::GetPageState(GetPageStateCallback callback) {
  auto page = mojom::PageState::New();
  if (auto* browser = webui::GetBrowserWindowInterface(contents_)) {
    page->accent = WindowController::Accent(browser);
    page->little = WindowController::IsLittleWindow(browser);
  }
  page->incognito = profile_->IsOffTheRecord();
  page->profile = page->incognito ? "private" : ProfileKey(profile_);
  auto* local = g_browser_process->local_state();
  page->app_icon = AppIcon();
  page->search_suggestions =
      profile_->GetPrefs()->GetBoolean(::prefs::kSearchSuggestEnabled);
  page->confirm_to_quit = local->GetBoolean(::prefs::kConfirmToQuitEnabled);
  page->automatic_updates = local->GetBoolean(prefs::kAutomaticUpdates);
  page->chromium_version = std::string(version_info::GetVersionNumber());
#if defined(OFFICIAL_BUILD)
  page->built = base::GetBuildTime().InMillisecondsFSinceUnixEpoch();
#endif
  page->version = PackagedVersion();
  page->updates = UpdaterRuns();
  if (auto* workspace = GetWorkspace()) {
    const auto& state = workspace->state();
    page->space_id = workspace->current();
    for (const auto& value : *state.data().FindList("spaces")) {
      const auto* entry = value.GetIfDict();
      if (entry && StringOr(*entry, "id") == page->space_id &&
          entry->FindDict("theme"))
        page->theme = base::WriteJson(*entry->FindDict("theme")).value_or("");
    }
    page->archive_hours = state.ArchiveHours();
    page->little_windows = state.data()
                               .FindBoolByDottedPath("settings.littleWindows")
                               .value_or(false);
    for (const auto& space : state.spaces()) {
      page->spaces.push_back(mojom::SpaceInfo::New(space.id, space.name,
                                                   space.icon, space.profile));
    }
    if (const auto* routes =
            state.data().FindListByDottedPath("settings.linkRoutes")) {
      for (const auto& route : *routes) {
        if (route.is_dict()) {
          page->routes.push_back(
              mojom::Route::New(StringOr(route.GetDict(), "pattern"),
                                StringOr(route.GetDict(), "spaceId")));
        }
      }
    }
    if (const auto* archive = state.data().FindList("archived")) {
      for (const auto& entry : *archive) {
        const auto* item = entry.GetIfDict();
        if (item && StringOr(*item, "profileId") == state.profile()) {
          page->archived.push_back(mojom::ArchivedTab::New(
              StringOr(*item, "id"), StringOr(*item, "title"),
              StringOr(*item, "url"), StringOr(*item, "spaceId"),
              item->FindDouble("archivedAt").value_or(0)));
        }
      }
    }
  }
  std::move(callback).Run(std::move(page));
}

void PageHandler::SetSetting(mojom::Setting setting, bool on) {
  if (profile_->IsOffTheRecord()) {
    return;
  }
  auto* local = g_browser_process->local_state();
  switch (setting) {
    case mojom::Setting::kSearchSuggestions:
      profile_->GetPrefs()->SetBoolean(::prefs::kSearchSuggestEnabled, on);
      break;
    case mojom::Setting::kConfirmToQuit:
      local->SetBoolean(::prefs::kConfirmToQuitEnabled, on);
      break;
    case mojom::Setting::kAutomaticUpdates:
      local->SetBoolean(prefs::kAutomaticUpdates, on);
      SetUpdatesAutomatic(on);
      break;
    case mojom::Setting::kLittleWindows:
      if (auto* workspace = GetWorkspace()) {
        workspace->SetLittleWindows(on);
      }
      break;
  }
}

void PageHandler::SetArchiveHours(int32_t hours) {
  if (auto* workspace = GetWorkspace()) {
    workspace->SetArchiveHours(hours);
  }
}

void PageHandler::SetRoute(const std::string& pattern,
                           const std::string& space_id,
                           SetRouteCallback callback) {
  auto* workspace = GetWorkspace();
  std::move(callback).Run(workspace && workspace->SetRoute(pattern, space_id));
}

void PageHandler::RestoreArchived(const std::string& id,
                                  RestoreArchivedCallback callback) {
  auto* workspace = GetWorkspace();
  std::move(callback).Run(workspace && workspace->RestoreArchived(id));
}

void PageHandler::ForgetArchived(const std::string& id) {
  if (auto* workspace = GetWorkspace()) {
    workspace->ForgetArchived(id);
  }
}

void PageHandler::ClearArchive() {
  if (auto* workspace = GetWorkspace()) {
    workspace->ClearArchive();
  }
}

void PageHandler::GetBookmarksBar(GetBookmarksBarCallback callback) {
  std::move(callback).Run(BookmarkBar(profile_));
}

void PageHandler::PinBookmarks(const std::vector<uint32_t>& indices,
                               PinBookmarksCallback callback) {
  auto* workspace = GetWorkspace();
  if (!workspace || indices.size() > kMostBookmarks) {
    std::move(callback).Run(0);
    return;
  }
  const auto entries = BookmarkBar(profile_);
  std::vector<Shortcut> items;
  for (auto index : std::set<uint32_t>(indices.begin(), indices.end())) {
    if (index < entries.size()) {
      items.push_back(MakeShortcut(*entries[index]));
    }
  }
  std::move(callback).Run(workspace->ImportBookmarks(items));
}

void PageHandler::SetAppIcon(const std::string& name) {
  if (!profile_->IsOffTheRecord()) {
    yozora::SetAppIcon(name);
  }
}

void PageHandler::ReadWhiteboards(ReadWhiteboardsCallback callback) {
  Profile* const profile = profile_.get();
  if (profile->IsOffTheRecord()) {
    std::move(callback).Run({});
    return;
  }
  // The first reading of a profile's whiteboards since the browser started
  // also clears away the pictures none of them has any more: see
  // yozora::ReadWhiteboards.
  static base::NoDestructor<base::flat_set<base::FilePath>> tidied;
  const base::FilePath dir = WhiteboardsDir(profile);
  const bool tidy = tidied->insert(dir).second;
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE, base::BindOnce(&yozora::ReadWhiteboards, dir, tidy),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                  std::vector<std::string>()));
}

void PageHandler::WriteWhiteboard(const std::string& id,
                                  const std::string& text,
                                  double expected,
                                  WriteWhiteboardCallback callback) {
  Profile* const profile = profile_.get();
  if (profile->IsOffTheRecord() || !IsWhiteboardId(id)) {
    std::move(callback).Run(false);
    return;
  }
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE,
      base::BindOnce(&yozora::WriteWhiteboard, WhiteboardsDir(profile), id,
                     text, expected),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback), false));
}

void PageHandler::DeleteWhiteboard(const std::string& id,
                                   double expected,
                                   DeleteWhiteboardCallback callback) {
  Profile* const profile = profile_.get();
  if (profile->IsOffTheRecord() || !IsWhiteboardId(id)) {
    std::move(callback).Run(false);
    return;
  }
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE,
      base::BindOnce(&yozora::DeleteWhiteboard, WhiteboardsDir(profile), id,
                     expected),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback), false));
}

void PageHandler::GetBlockerUpdates(GetBlockerUpdatesCallback callback) {
  yozora::GetBlockerUpdates(profile_.get()->GetOriginalProfile(),
                            mojo::WrapCallbackWithDefaultInvokeIfNotRun(
                                std::move(callback), false, false));
}

void PageHandler::SetBlockerUpdates(bool on,
                                    SetBlockerUpdatesCallback callback) {
  Profile* const profile = profile_.get();
  // A private window changes no setting.
  if (profile->IsOffTheRecord()) {
    std::move(callback).Run(false);
    return;
  }
  auto* workspace = GetWorkspace();
  auto result = base::BindOnce(
      [](base::WeakPtr<Workspace> window, SetBlockerUpdatesCallback reply,
         bool done) {
        if (!done && window)
          window->ReportError(
              "The block lists were not switched: try again in a moment");
        std::move(reply).Run(done);
      },
      workspace ? workspace->GetWeakPtr() : base::WeakPtr<Workspace>(),
      std::move(callback));
  yozora::SetBlockerUpdates(
      profile, on,
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(result), false));
}

void PageHandler::IsDefaultBrowser(IsDefaultBrowserCallback callback) {
  // Asking the system takes a moment, and is done off this thread.
  base::MakeRefCounted<shell_integration::DefaultBrowserWorker>()
      ->StartCheckIsDefault(base::BindOnce(
          [](IsDefaultBrowserCallback callback,
             shell_integration::DefaultWebClientState state) {
            std::move(callback).Run(state == shell_integration::IS_DEFAULT);
          },
          mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                      false)));
}

void PageHandler::SetAsDefaultBrowser() {
  // A private window is not where a browser is chosen for good.
  if (profile_.get()->IsOffTheRecord()) {
    return;
  }
  base::MakeRefCounted<shell_integration::DefaultBrowserWorker>()
      ->StartSetAsDefault(base::DoNothing());
}

}  // namespace yozora
