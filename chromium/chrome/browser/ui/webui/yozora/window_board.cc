// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/window_controller.h"

#include <utility>
#include "base/functional/bind.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/bind_post_task.h"
#include "base/task/sequenced_task_runner.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/webui/yozora/yozora_library.h"
#include "chrome/browser/ui/webui/yozora/yozora_pictures.h"
#include "chrome/browser/ui/webui/yozora/yozora_whiteboards.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "components/viz/common/frame_sinks/copy_output_result.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/web_contents.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "ui/gfx/codec/png_codec.h"

namespace yozora {
namespace {
// The result of saving a card, and a thumbnail of the capture as a data: URL.
struct SavedCard {
  WhiteboardCard card;
  std::string picture;
};

SavedCard SaveCard(base::FilePath dir,
                   std::string profile,
                   GURL url,
                   std::string title,
                   gfx::Size size,
                   SkBitmap bitmap) {
  std::vector<uint8_t> png;
  if (!size.IsEmpty()) {
    if (bitmap.drawsNothing())
      return {};
    auto bytes = gfx::PNGCodec::EncodeBGRASkBitmap(bitmap, true);
    if (!bytes)
      return {};
    png = std::move(*bytes);
  }
  SavedCard saved;
  saved.card = AddToWhiteboard(dir, profile, url.spec(), title, size.width(),
                               size.height(), png);
  if (!saved.card.image.empty()) {
    if (const auto small = SmallPicture(bitmap)) {
      saved.picture = PictureUrl(*small);
    }
  }
  return saved;
}
}  // namespace

void WindowController::BeginBoardAction(std::string id, bool capture) {
  auto* page = TabContents(id);
  if (workspace_.IsPrivate() || !page || id != selected_ ||
      !page->GetLastCommittedURL().SchemeIsHTTPOrHTTPS()) {
    Toast(capture ? Say("There is no page here to take a picture of")
                  : Say("There is no page here to put on a whiteboard"));
    return;
  }
  if (capture) {
    capture_tab_ = id;
    capture_url_ = page->GetLastCommittedURL();
    Schedule();
    return;
  }
  SaveBoardCard(id, page->GetLastCommittedURL(), std::nullopt);
}

void WindowController::FinishCapture(const gfx::Rect& part) {
  if (capture_tab_.empty())
    return;
  auto id = std::exchange(capture_tab_, {});
  auto url = std::exchange(capture_url_, GURL());
  Schedule();
  base::SequencedTaskRunner::GetCurrentDefault()->PostDelayedTask(
      FROM_HERE,
      base::BindOnce(&WindowController::SaveBoardCard,
                     weak_factory_.GetWeakPtr(), id, url,
                     std::optional<gfx::Rect>(part)),
      base::Milliseconds(120));
}

void WindowController::SaveBoardCard(std::string id,
                                     GURL url,
                                     std::optional<gfx::Rect> part) {
  auto* page = TabContents(id);
  if (workspace_.IsPrivate() || selected_ != id || !page ||
      !url.SchemeIsHTTPOrHTTPS() || page->GetLastCommittedURL() != url)
    return;
  const std::string title = base::UTF16ToUTF8(page->GetTitle());
  auto save =
      base::BindOnce(&SaveCard, WhiteboardsDir(browser_->GetProfile()),
                     workspace_.state().profile(), url, title);
  auto done = base::BindOnce(
      [](base::WeakPtr<WindowController> self, bool capture, std::string title,
         SavedCard saved) {
        if (!self)
          return;
        auto& [message, whiteboard, image] = saved.card;
        Library* const library = Library::Of(self->browser_->GetProfile());
        if (library && !image.empty()) {
          library->AddCapture(image);
          // Little windows have no Library button to show a notice at.
          if (!IsLittleWindow(self->browser_)) {
            self->AddNews({.kind = LibraryNews::Kind::kCapture,
                           .id = std::move(image),
                           .name = std::move(title),
                           .place = std::move(whiteboard),
                           .picture = std::move(saved.picture),
                           .is_image = true});
            return;
          }
        }
        if (message.empty())
          message = capture
                        ? Say("No picture could be taken of this page")
                        : Say("There is no page here to put on a whiteboard");
        self->Toast(std::move(message));
      },
      weak_factory_.GetWeakPtr(), part.has_value(), title);
  if (!part) {
    WhiteboardFiles()->PostTaskAndReplyWithResult(
        FROM_HERE, base::BindOnce(std::move(save), gfx::Size(), SkBitmap()),
        std::move(done));
    return;
  }
  // Take only the active tab's render surface, never the desktop or a
  // different page which happens to be visible after the overlay closes.
  auto* view = page->GetRenderWidgetHostView();
  if (!view) {
    std::move(done).Run({});
    return;
  }
  gfx::Rect area(view->GetViewBounds().size());
  if (!part->IsEmpty())
    area.Intersect(*part);
  if (area.IsEmpty()) {
    std::move(done).Run({});
    return;
  }
  view->CopyFromSurface(
      area, gfx::Size(), base::Seconds(5),
      base::BindPostTask(
          base::SequencedTaskRunner::GetCurrentDefault(),
          base::BindOnce(
              [](base::WeakPtr<content::WebContents> page, GURL url,
                 gfx::Size shown,
                 base::OnceCallback<SavedCard(gfx::Size, SkBitmap)> save,
                 base::OnceCallback<void(SavedCard)> done,
                 const content::CopyFromSurfaceResult& result) {
                if (!page || page->GetLastCommittedURL() != url ||
                    !result.has_value()) {
                  std::move(done).Run({});
                  return;
                }
                WhiteboardFiles()->PostTaskAndReplyWithResult(
                    FROM_HERE,
                    base::BindOnce(std::move(save), shown, result->bitmap),
                    std::move(done));
              },
              page->GetWeakPtr(), url, area.size(), std::move(save),
              std::move(done))));
}

}  // namespace yozora
