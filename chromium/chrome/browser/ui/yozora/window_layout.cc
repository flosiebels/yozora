// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/window_layout.h"

#include <algorithm>
#include <cmath>

#include "ui/gfx/geometry/insets.h"

namespace yozora {
namespace {
int Half(int size) {
  return (size + 1) / 2;
}
}  // namespace

WindowLayout::WindowLayout(const WindowMetrics& m)
    : right(m.sidebar_right && m.kind == WindowKind::kNormal),
      window(std::max(0, m.width), std::max(0, m.height)) {
  const bool normal = m.kind == WindowKind::kNormal;
  const bool priv = m.kind == WindowKind::kPrivate;
  const int width = window.width(), height = window.height();
  const int sidebar =
      std::min(width, std::clamp(m.sidebar, kMinSidebar, kMaxSidebar));
  if (m.page_fullscreen) {
    content = window;
    radius = 0;
  } else {
    if (normal && !m.compact)
      dock = gfx::Rect(right ? width - sidebar : 0, 0, sidebar, height);
    if (normal && m.compact) {
      hidden = gfx::Rect(
          right ? width - kSidebarInset - sidebar : kSidebarInset,
          kSidebarInset, sidebar, std::max(0, height - 2 * kSidebarInset));
      if (m.floating || !m.page_visible)
        floating = hidden;
    }
    if (!normal) {
      top_bar = kBar + (priv ? kPrivateStrip : 0);
      const int aside = priv ? 92 : (m.page_visible ? 200 : 0);
      const int end = width - 8 - (aside > 0 ? aside + 10 : 0);
      const int field_width = std::clamp(end - 84, 0, 520);
      field.SetRect(std::max(84, std::min(Half(width - field_width),
                                          end - field_width)),
                    top_bar - kBar + 6, field_width, 28);
    }
    content = window;
    const int beside = dock.IsEmpty() ? kGap : sidebar;
    content.Inset(gfx::Insets::TLBR(top_bar ? top_bar : kGap,
                                    right ? kGap : beside, kGap,
                                    right ? beside : kGap));
  }
  if (m.peek) {
    const int w = std::lround(content.width() * 0.8);
    peek = gfx::Rect(content.x() + Half(content.width() - w), content.y(), w,
                     content.height());
  }
  if (m.page_visible) {
    if (!m.page_fullscreen && m.split) {
      const int usable = std::max(0, content.width() - kGap);
      // Restored splits can be narrower than the 15% drag threshold.
      const double ratio =
          std::isfinite(*m.split) ? std::clamp(*m.split, 0.1, 0.9) : 0.5;
      const int left = std::lround(usable * ratio);
      panes.emplace_back(content.x(), content.y(), left, content.height());
      panes.emplace_back(content.x() + left + kGap, content.y(), usable - left,
                         content.height());
    } else {
      panes.push_back(content);
    }
  }
  if (m.find) {
    // Never where a sidebar comes in over the page.
    find.SetRect(right && m.compact
                     ? content.x() + std::clamp(content.width() - 372, 0, 12)
                     : std::max(content.x(), content.right() - 372 - 12),
                 content.y() + 12, std::min(372, content.width()), 44);
  }
  if (m.notices > 0 && !m.modal && !m.peek) {
    const int w = std::min(560, std::max(0, content.width() - 24));
    notices.SetRect(content.x() + Half(content.width() - w),
                    m.find ? find.bottom() + 8 : content.y() + 12, w,
                    m.notices <= 3 ? m.notices * 72 - 8 : 248);
  }
  if (m.toast) {
    const int w =
        std::min(440, notices.IsEmpty() ? content.width() : notices.width());
    if (!notices.IsEmpty()) {
      toasts.SetRect(notices.x() + Half(notices.width() - w),
                     notices.bottom() + 10, w, 48);
    } else if (m.find) {
      toasts.SetRect(right && m.compact ? find.x() : find.right() - w,
                     find.bottom() + 10, w, 48);
    } else {
      toasts.SetRect(content.x() + Half(content.width() - w),
                     content.bottom() - 76, w, 48);
    }
  }
  if (m.news && normal && m.compact && floating.IsEmpty() &&
      !m.page_fullscreen) {
    // In the corner on the sidebar's side, as wide as in a sidebar of default
    // width. The height fits a note of two lines, which longer translations
    // need.
    news.set_size(gfx::Size(std::min(214, std::max(0, content.width() - 24)),
                            63));
    news.set_origin(
        gfx::Point(right ? content.right() - 12 - news.width() : content.x() + 12,
                   content.bottom() - 12 - news.height()));
    // The overlay is a single rectangle that blocks clicks on the page. The
    // notice joins the find bar and other notices at the top, so that the
    // overlay does not span the whole page.
    if (!notices.IsEmpty() || m.find) {
      const gfx::Rect& above =
          !toasts.IsEmpty() ? toasts : (!notices.IsEmpty() ? notices : find);
      const int x = !notices.IsEmpty()
                        ? notices.x() + Half(notices.width() - news.width())
                    : right ? find.x()
                            : find.right() - news.width();
      news.set_origin(gfx::Point(x, above.bottom() + 10));
    } else if (news.Intersects(toasts)) {
      news.set_y(toasts.y() - 10 - news.height());
    }
  }
  if (m.modal) {
    overlay = window;
  } else {
    overlay.Union(floating);
    overlay.Union(find);
    overlay.Union(notices);
    overlay.Union(toasts);
    overlay.Union(news);
    if (!overlay.IsEmpty()) {
      overlay.Outset(24);
      gfx::Rect available = window;
      available.Inset(gfx::Insets::TLBR(top_bar, 0, 0, 0));
      overlay.Intersect(available);
    }
  }
}
WindowLayout::~WindowLayout() = default;

}  // namespace yozora
