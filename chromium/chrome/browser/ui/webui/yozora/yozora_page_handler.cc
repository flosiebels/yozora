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

#include "base/base64.h"
#include "base/containers/flat_map.h"
#include "base/containers/flat_set.h"
#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/memory/scoped_refptr.h"
#include "base/no_destructor.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/task/thread_pool.h"
#include "chrome/browser/bookmarks/bookmark_model_factory.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/shell_integration.h"
#include "chrome/browser/ui/browser_tabstrip.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/webui/webui_embedding_context.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/browser/ui/webui/yozora/yozora_downloads.h"
#include "chrome/browser/ui/webui/yozora/yozora_library.h"
#include "chrome/browser/ui/webui/yozora/yozora_profiles.h"
#include "chrome/browser/ui/webui/yozora/yozora_version.h"
#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"
#include "chrome/browser/ui/yozora/workspace.h"
#include "chrome/common/pref_names.h"
#include "components/bookmarks/browser/bookmark_model.h"
#include "components/bookmarks/browser/bookmark_node.h"
#include "components/prefs/pref_service.h"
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

// Decodes on the file sequence because large pictures would block the UI thread.
bool WriteDecodedImage(const base::FilePath& dir,
                       const std::string& id,
                       const std::string& name,
                       const std::string& png) {
  const auto bytes = base::Base64Decode(png);
  return bytes && yozora::WriteWhiteboardImage(dir, id, name, *bytes);
}

// Runs `task` on the file sequence of the whiteboards and replies with its
// result. Incognito has no whiteboards and gets the default result, as does a
// reply that is dropped at shutdown.
template <typename Result>
void ChangeWhiteboards(Profile* profile,
                       base::OnceCallback<Result()> task,
                       base::OnceCallback<void(Result)> callback) {
  if (profile->IsOffTheRecord()) {
    std::move(callback).Run(Result());
    return;
  }
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE, std::move(task),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(std::move(callback),
                                                  Result()));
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
      {"import", "chrome://settings/importData"},
      {"settings", "chrome://settings"},
      {"appearance", "chrome://settings/appearance"},
      // Where a download that was blocked is kept or discarded.
      {"blocked-downloads", "chrome://downloads"},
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
  }
  page->incognito = profile_->IsOffTheRecord();
  page->profile = page->incognito ? "private" : ProfileKey(profile_);
  page->version = PackagedVersion();
  page->search_suggestions =
      profile_->GetPrefs()->GetBoolean(::prefs::kSearchSuggestEnabled);
  if (auto* workspace = GetWorkspace()) {
    const auto& state = workspace->state();
    page->theme = workspace->Theme();
    page->archive_hours = state.ArchiveHours();
    for (const auto& space : state.spaces()) {
      page->spaces.push_back(
          mojom::SpaceInfo::New(space.id, space.name, space.icon));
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

void PageHandler::SetSearchSuggestions(bool on) {
  if (!profile_->IsOffTheRecord()) {
    profile_->GetPrefs()->SetBoolean(::prefs::kSearchSuggestEnabled, on);
  }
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
  ChangeWhiteboards(
      profile_,
      base::BindOnce(&yozora::WriteWhiteboard, WhiteboardsDir(profile_), id,
                     text, expected),
      std::move(callback));
}

void PageHandler::DeleteWhiteboard(const std::string& id,
                                   double expected,
                                   DeleteWhiteboardCallback callback) {
  ChangeWhiteboards(profile_,
                    base::BindOnce(&yozora::DeleteWhiteboard,
                                   WhiteboardsDir(profile_), id, expected),
                    std::move(callback));
}

void PageHandler::WriteWhiteboardImage(const std::string& id,
                                       const std::string& name,
                                       const std::string& png,
                                       WriteWhiteboardImageCallback callback) {
  ChangeWhiteboards(profile_,
                    base::BindOnce(&WriteDecodedImage,
                                   WhiteboardsDir(profile_), id, name, png),
                    std::move(callback));
}

void PageHandler::CopyWhiteboardImage(const std::string& from,
                                      const std::string& name,
                                      const std::string& to,
                                      const std::string& new_name,
                                      CopyWhiteboardImageCallback callback) {
  ChangeWhiteboards(
      profile_,
      base::BindOnce(&yozora::CopyWhiteboardImage, WhiteboardsDir(profile_),
                     from, name, to, new_name),
      std::move(callback));
}

void PageHandler::Paste() {
  contents_->Paste();
}

void PageHandler::WatchDownloads(
    mojo::PendingRemote<mojom::DownloadsClient> client) {
  downloads_client_.reset();
  downloads_client_.Bind(std::move(client));
  // `downloads_` belongs to this handler, and calls nobody once it is gone.
  downloads_ = std::make_unique<Downloads>(
      profile_, base::BindRepeating(&PageHandler::SendDownloads,
                                    base::Unretained(this)));
  downloads_->Show(true);
}

void PageHandler::SendDownloads() {
  if (!downloads_->ready()) {
    return;
  }
  auto state = mojom::DownloadsState::New();
  state->allowed = downloads_->allowed();
  for (auto& file : downloads_->Files()) {
    state->files.push_back(mojom::DownloadedFile::New(
        std::move(file.name), std::move(file.size), std::move(file.when),
        std::move(file.group), std::move(file.icon)));
  }
  for (auto& file : downloads_->InProgress()) {
    state->running.push_back(mojom::RunningDownload::New(
        std::move(file.id), std::move(file.name), std::move(file.note),
        std::move(file.icon), file.progress, file.blocked, file.failed));
  }
  downloads_client_->Update(std::move(state));
}

void PageHandler::ActOnDownload(const std::string& action,
                                const std::string& id,
                                ActOnDownloadCallback callback) {
  if (!downloads_) {
    std::move(callback).Run(false);
    return;
  }
  downloads_->Act(action, id,
                  mojo::WrapCallbackWithDefaultInvokeIfNotRun(
                      std::move(callback), false));
}

void PageHandler::RefreshDownloads() {
  if (downloads_) {
    downloads_->Refresh();
  }
}

void PageHandler::OpenWhiteboard(const std::string& id) {
  if (auto* workspace = GetWorkspace(); workspace && IsWhiteboardId(id)) {
    workspace->OpenWhiteboard(id);
  }
}

void PageHandler::GetCaptureTimes(GetCaptureTimesCallback callback) {
  Profile* const profile = profile_.get();
  if (profile->IsOffTheRecord()) {
    std::move(callback).Run({});
    return;
  }
  WhiteboardFiles()->PostTaskAndReplyWithResult(
      FROM_HERE,
      base::BindOnce(&WhiteboardImageTimes, WhiteboardsDir(profile)),
      mojo::WrapCallbackWithDefaultInvokeIfNotRun(
          std::move(callback), base::flat_map<std::string, double>()));
}

void PageHandler::WatchLibrary(
    mojo::PendingRemote<mojom::LibraryClient> client) {
  Library* const library = Library::Of(profile_);
  if (!library) {
    return;
  }
  library_client_.reset();
  library_client_.Bind(std::move(client));
  library_changed_ = library->Observe(
      base::BindRepeating(&PageHandler::SendLibrary, base::Unretained(this)));
  SendLibrary();
}

void PageHandler::SendLibrary() {
  const Library* const library = Library::Of(profile_);
  library_client_->Added(library->downloads(), library->captures());
  // The list of downloads includes failed ones, which the Library tracks.
  if (downloads_) {
    SendDownloads();
  }
}

void PageHandler::LookedAt(const std::vector<std::string>& names) {
  if (Library* const library = Library::Of(profile_)) {
    library->LookedAt(names);
  }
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
