// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/frame_controls.h"

#include <algorithm>
#include <cmath>

#include "base/strings/string_number_conversions.h"
#include "chrome/browser/ui/yozora/wording.h"

namespace yozora {
namespace {
using base::NumberToString;
using Kind = LibraryNews::Kind;

// The file extension is a separate element, so that only the rest of a long
// name is truncated.
void FileName(Control& parent, std::string_view name) {
  const size_t dot = name.rfind('.');
  const bool ending = dot != std::string_view::npos && dot > 0 &&
                      name.size() - dot > 1 && name.size() - dot <= 10;
  parent.Span({}, name.substr(0, ending ? dot : name.size()));
  if (ending)
    parent.Span({}, name.substr(dot));
}

std::string NoteOf(const LibraryNews& news, bool several) {
  switch (news.kind) {
    case Kind::kDownload:
      return Say("Added to Library");
    case Kind::kSaved:
      return Say("Saved in “{folder}”", {{"folder", news.place}});
    case Kind::kCapture:
      return Say("Added to “{whiteboard}”", {{"whiteboard", news.place}});
    case Kind::kBlocked:
      return Say("Blocked. Click to review");
    case Kind::kFailed:
      return news.can_retry && !several ? Say("Failed. Click to try again")
                                        : Say("Failed");
  }
}

std::string TooltipOf(const LibraryNews& news, bool several) {
  switch (news.kind) {
    case Kind::kDownload:
    case Kind::kCapture:
      return Say("Open in the Library");
    case Kind::kSaved:
      return Say("Show in Finder");
    case Kind::kBlocked:
      return Say("Review this download");
    case Kind::kFailed:
      return news.can_retry && !several ? Say("Try again")
                                        : Say("Open in the Library");
  }
}
}  // namespace

void AddLibrary(Control& parent, const FrameState& s) {
  if (!s.downloads)
    return;
  const bool running = s.download_progress >= 0;
  std::string label = Say("Library");
  if (running) {
    label = Say("Library, {percent} downloaded",
                {{"percent", Percent(static_cast<int>(
                                 std::round(s.download_progress * 100)))}});
  } else if (s.unseen > 0) {
    label =
        Say("Library, {count} new", {{"count", NumberToString(s.unseen)}});
  }
  auto& button =
      parent.Button("downloads-button library-button no-drag", label, "library")
          .Tooltip(Say("Library"))
          .Flag("data-running", running);
  if (running)
    button.Icon("Progress", "downloads-ring")
        .Attr("data-progress", NumberToString(s.download_progress));
  // The dot appears once the notice is gone.
  if (s.unseen > 0 && s.news.empty())
    button.Span("library-dot");
  button.Icon("Library");
}

void AddLibraryNews(Control& parent, const FrameState& s, bool docked) {
  if (s.news.empty())
    return;
  const auto& latest = s.news.back();
  const size_t count = s.news.size();
  const bool several = count > 1;
  const bool warns =
      latest.kind == Kind::kBlocked || latest.kind == Kind::kFailed;
  auto& notice = parent.Add("library-news no-drag")
                     .Key(NumberToString(s.news_id))
                     .Flag("data-docked", docked)
                     .Flag("data-leaving", s.news_leaving);
  auto& card = notice.Span("library-news-card").Attr("aria-hidden", "true");
  if (docked)
    card.Icon("Pointer", "library-news-pointer");
  auto& open = notice.Button("library-news-open", {}, "library-news")
                   .Tooltip(TooltipOf(latest, several));
  auto& pictures =
      open.Span("library-news-pictures").Flag("data-several", several);
  for (size_t i = count - std::min<size_t>(count, 2); i < count; ++i) {
    const auto& news = s.news[i];
    if (news.picture.empty()) {
      pictures.Icon("File", "library-news-picture");
      continue;
    }
    pictures.Add("library-news-picture", "img")
        .Attr("alt", "")
        .Attr("draggable", "false")
        .Flag("data-image", news.is_image)
        .Attr("src", news.picture);
  }
  if (warns) {
    pictures.Span("library-news-mark", "!")
        .Flag("data-warns", true)
        .Attr("aria-hidden", "true");
  } else if (latest.kind != Kind::kCapture) {
    pictures.Span("library-news-mark")
        .Attr("role", "img")
        .Attr("aria-label", Say("Download"))
        .Icon("Arrived");
  }
  auto& copy = open.Span("library-news-copy");
  if (several) {
    copy.Span("library-news-name", SayCount("{count} file", "{count} files",
                                            count));
  } else if (latest.kind == Kind::kCapture) {
    copy.Span("library-news-name", latest.name).Attr("dir", "auto");
  } else {
    FileName(copy.Span("library-news-name library-news-file"), latest.name);
  }
  copy.Span("library-news-note", NoteOf(latest, several));
  if (latest.kind == Kind::kDownload) {
    notice
        .Button("library-news-show", Say("Show in Finder"), "library-show",
                "Folder")
        .Tooltip(Say("Show in Finder"));
  }
}

}  // namespace yozora
