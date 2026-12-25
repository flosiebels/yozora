// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include <algorithm>
#include <memory>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "base/time/time.h"
#include "chrome/browser/platform_util.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/browser/ui/webui/yozora/yozora_downloads.h"
#include "chrome/browser/ui/webui/yozora/yozora_library.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "content/public/browser/visibility.h"
#include "content/public/browser/web_contents.h"
#include "url/gurl.h"

namespace yozora {
namespace {
using Kind = LibraryNews::Kind;

constexpr base::TimeDelta kStays = base::Seconds(5);
// After the notice is no longer hovered or focused.
constexpr base::TimeDelta kLingers = base::Seconds(2);
// The duration of the exit transition in sidebar.css.
constexpr base::TimeDelta kLeaves = base::Milliseconds(150);

std::vector<std::string> IdsOf(const std::vector<LibraryNews>& news) {
  std::vector<std::string> ids;
  for (const auto& item : news) {
    ids.push_back(item.id);
  }
  return ids;
}
}  // namespace

void WindowController::CollectDownloads(FrameState& frame) {
  Library* const library = Library::Of(browser_->GetProfile());
  if (!downloads_) {
    downloads_ = std::make_unique<Downloads>(
        browser_->GetProfile(),
        base::BindRepeating(&WindowController::Schedule,
                            weak_factory_.GetWeakPtr()));
    if (library) {
      library_changed_ = library->Observe(base::BindRepeating(
          &WindowController::OnLibraryChanged, base::Unretained(this)));
    }
  }
  frame.downloads = true;
  frame.download_progress = downloads_->Progress();
  if (!library) {
    return;
  }
  // Items in a visible Library count as seen.
  size_t unseen = 0;
  if (!LibraryShows(Kind::kDownload)) {
    unseen += library->downloads().size();
  }
  if (!LibraryShows(Kind::kCapture)) {
    unseen += library->captures().size();
  }
  frame.unseen = static_cast<int>(unseen);
  frame.news = news_;
  frame.news_id = news_id_;
  frame.news_leaving = news_leaving_;
  frame.metrics.news = !news_.empty();
}

bool WindowController::LibraryShows(Kind kind) const {
  const std::string_view part =
      kind == Kind::kCapture ? "captures" : "downloads";
  const GURL library("chrome://yozora-shell/tab.html?page=library");
  return std::ranges::any_of(workspace_.tabs_, [&](const auto& tab) {
    const GURL& url = tab.first->GetVisibleURL();
    return IsSamePage(url, library) &&
           tab.first->GetVisibility() == content::Visibility::VISIBLE &&
           (!url.has_ref() || url.ref() == "new" || url.ref() == part);
  });
}

void WindowController::AddNews(LibraryNews news) {
  // No notice over a page in full screen.
  if (WindowState()->page_fullscreen || LibraryShows(news.kind)) {
    return;
  }
  if (!news_.empty() && news_.front().kind == Kind::kStarted &&
      news.kind != Kind::kStarted) {
    // The notice of a running download turns into the next one.
    news_.clear();
    news_.push_back(std::move(news));
    ShowNews();
    return;
  }
  if (!news_.empty() && news_.front().kind != news.kind) {
    next_news_.push_back(std::move(news));
    return;
  }
  if (news_.empty()) {
    ++news_id_;
  } else if (news.kind == Kind::kCapture) {
    // A capture notice names one page and one whiteboard: only show the latest.
    news_.clear();
  }
  std::erase_if(news_, [&](const auto& item) { return item.id == news.id; });
  news_.push_back(std::move(news));
  ShowNews();
}

void WindowController::ShowNews() {
  news_leaving_ = false;
  if (!news_held_) {
    news_timer_.Start(
        FROM_HERE, kStays,
        base::BindOnce(&WindowController::LeaveNews, base::Unretained(this)));
  }
  Schedule();
}

void WindowController::OpenNews() {
  if (news_.empty()) {
    return;
  }
  const LibraryNews& latest = news_.back();
  switch (latest.kind) {
    case Kind::kStarted:
    case Kind::kDownload:
    case Kind::kCapture:
      workspace_.OpenPage("library-new");
      break;
    case Kind::kBlocked:
      workspace_.OpenPage("blocked-downloads");
      Library::Of(browser_->GetProfile())->LookedAt(IdsOf(news_));
      break;
    case Kind::kFailed:
      if (news_.size() > 1 || !latest.can_retry) {
        workspace_.OpenPage("library-new");
        break;
      }
      downloads_->Act("retry", latest.id,
                      base::BindOnce(
                          [](base::WeakPtr<WindowController> self, bool done) {
                            if (self && !done) {
                              self->Toast(Say("That is not there any more"));
                            }
                          },
                          weak_factory_.GetWeakPtr()));
      break;
  }
  LeaveNews();
}

void WindowController::ShowNewsInFinder() {
  if (news_.empty() || news_.front().kind != Kind::kDownload) {
    return;
  }
  // Opens the folder with the latest file selected.
  platform_util::ShowItemInFolder(browser_->GetProfile(), news_.back().path);
  Library::Of(browser_->GetProfile())->LookedAt(IdsOf(news_));
  LeaveNews();
}

void WindowController::HoldNews(bool on) {
  if (news_.empty() || news_held_ == on) {
    return;
  }
  news_held_ = on;
  if (on) {
    news_leaving_ = false;
    news_timer_.Stop();
  } else {
    news_timer_.Start(
        FROM_HERE, kLingers,
        base::BindOnce(&WindowController::LeaveNews, base::Unretained(this)));
  }
  Schedule();
}

void WindowController::LeaveNews() {
  if (news_.empty() || news_leaving_) {
    return;
  }
  news_held_ = false;
  news_leaving_ = true;
  news_timer_.Start(
      FROM_HERE, kLeaves,
      base::BindOnce(&WindowController::EndNews, base::Unretained(this)));
  Schedule();
}

void WindowController::EndNews() {
  news_.clear();
  news_leaving_ = false;
  for (auto& news : std::exchange(next_news_, {})) {
    AddNews(std::move(news));
  }
  Schedule();
}

void WindowController::OnLibraryChanged() {
  const Library* const library = Library::Of(browser_->GetProfile());
  const auto over = [&](const LibraryNews& news) {
    // If the download failed, that notice is about to replace this one.
    return news.kind == Kind::kStarted
               ? !library->IsRunning(news.id) && !library->HasFailed(news.id)
               : !library->IsNew(news.id);
  };
  std::erase_if(next_news_, over);
  if (std::ranges::all_of(news_, over)) {
    LeaveNews();
  }
  Schedule();
}

}  // namespace yozora
