// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/views/frame/yozora_shell_view.h"

#include <algorithm>
#include <utility>

#include "base/auto_reset.h"
#include "base/containers/span.h"
#include "base/functional/bind.h"
#include "base/memory/weak_ptr.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/time/time.h"
#include "chrome/browser/extensions/extension_context_menu_model.h"
#include "chrome/browser/ui/browser_content_setting_bubble_model_delegate.h"
#include "chrome/browser/ui/bubble_anchor_util.h"
#include "chrome/browser/ui/content_settings/content_setting_bubble_model.h"
#include "chrome/browser/ui/extensions/extensions_toolbar_view_model.h"
#include "chrome/browser/ui/page_info/page_info_dialog.h"
#include "chrome/browser/ui/toolbar/toolbar_action_view_model.h"
#include "chrome/browser/ui/views/content_setting_bubble_contents.h"
#include "chrome/browser/ui/views/extensions/extensions_toolbar_desktop.h"
#include "chrome/browser/ui/views/frame/browser_view.h"
#include "chrome/browser/ui/views/frame/yozora_overlay_view.h"
#include "chrome/browser/ui/views/frame/yozora_peek_view.h"
#include "chrome/browser/ui/views/frame/yozora_scrim_view.h"
#include "chrome/browser/ui/views/frame/yozora_window_controls.h"
#include "chrome/browser/ui/views/toolbar/toolbar_view.h"
#include "chrome/browser/ui/webui/yozora/window_controller.h"
#include "chrome/common/webui_url_constants.h"
#include "components/sessions/content/session_tab_helper.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "extensions/browser/extension_action.h"
#include "extensions/browser/extension_action_manager.h"
#include "extensions/browser/extension_registry.h"
#include "extensions/common/extension.h"
#include "third_party/blink/public/mojom/page/draggable_region.mojom.h"
#include "third_party/skia/include/core/SkColor.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/base/models/image_model.h"
#include "ui/base/mojom/menu_source_type.mojom.h"
#include "ui/base/webui/web_ui_util.h"
#include "ui/display/screen.h"
#include "ui/gfx/draggable_region.h"
#include "ui/gfx/geometry/skia_conversions.h"
#include "ui/gfx/image/image_skia.h"
#include "ui/gfx/image/image_skia_rep.h"
#include "ui/menus/simple_menu_model.h"
#include "ui/views/bubble/bubble_anchor.h"
#include "ui/views/bubble/bubble_border.h"
#include "ui/views/bubble/bubble_dialog_delegate_view.h"
#include "ui/views/controls/menu/menu_runner.h"
#include "ui/views/controls/webview/webview.h"
#include "ui/views/focus/focus_manager.h"
#include "ui/views/widget/widget.h"
#include "url/gurl.h"

// A menu of the system's own, shown for the shell: its lines, and what to
// say when one was chosen or none was.
class YozoraShellView::Menu : public ui::SimpleMenuModel::Delegate {
 public:
  using Chosen = base::OnceCallback<void(const std::optional<std::string>&)>;

  Menu(std::vector<yozora::mojom::MenuItemPtr> items, Chosen chosen)
      : items_(std::move(items)), chosen_(std::move(chosen)), model_(this) {
    Fill(model_, items_);
  }

  Menu(const Menu&) = delete;
  Menu& operator=(const Menu&) = delete;

  ~Menu() override {
    // Put away with the window, or by another menu taking its place.
    Answer();
  }

  void Show(views::Widget* widget) {
    runner_ = std::make_unique<views::MenuRunner>(
        &model_, views::MenuRunner::CONTEXT_MENU,
        base::BindRepeating(&Menu::OnClosed, weak_factory_.GetWeakPtr()));
    runner_->RunMenuAt(
        widget, nullptr,
        gfx::Rect(display::Screen::Get()->GetCursorScreenPoint(), gfx::Size()),
        views::MenuAnchorPosition::kTopLeft, ui::mojom::MenuSourceType::kMouse);
  }

  // ui::SimpleMenuModel::Delegate:
  bool IsCommandIdChecked(int command_id) const override {
    return ItemAt(command_id) && ItemAt(command_id)->checked;
  }
  bool IsCommandIdEnabled(int command_id) const override {
    return ItemAt(command_id) && ItemAt(command_id)->enabled;
  }
  void ExecuteCommand(int command_id, int event_flags) override {
    if (const yozora::mojom::MenuItem* const item = ItemAt(command_id)) {
      choice_ = item->id;
    }
  }

 private:
  // Adds `items` to `model`. The command id of an item is its index in
  // `commands_`, which also has the items of the submenus.
  void Fill(ui::SimpleMenuModel& model,
            const std::vector<yozora::mojom::MenuItemPtr>& items) {
    for (const auto& item : items) {
      const std::u16string label = base::UTF8ToUTF16(item->label);
      const int command = static_cast<int>(commands_.size());
      commands_.push_back(item.get());
      if (!item->submenu.empty()) {
        submenus_.push_back(std::make_unique<ui::SimpleMenuModel>(this));
        ui::SimpleMenuModel& submenu = *submenus_.back();
        Fill(submenu, item->submenu);
        model.AddSubMenu(command, label, &submenu);
      } else if (item->id.empty() && item->label.empty()) {
        model.AddSeparator(ui::NORMAL_SEPARATOR);
      } else if (item->id.empty()) {
        model.AddTitle(label);
      } else if (item->checked) {
        model.AddCheckItem(command, label);
      } else {
        model.AddItem(command, label);
      }
    }
  }

  const yozora::mojom::MenuItem* ItemAt(int command_id) const {
    return command_id >= 0 && static_cast<size_t>(command_id) < commands_.size()
               ? commands_[command_id].get()
               : nullptr;
  }

  void OnClosed() {
    // A line's choosing and the menu's closing come one after the other, in
    // an order that is the system's; the answer is given once both are in.
    base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&Menu::Answer, weak_factory_.GetWeakPtr()));
  }

  void Answer() {
    if (chosen_) {
      std::move(chosen_).Run(choice_);
    }
  }

  std::vector<yozora::mojom::MenuItemPtr> items_;
  std::vector<raw_ptr<const yozora::mojom::MenuItem>> commands_;
  Chosen chosen_;
  std::optional<std::string> choice_;
  std::vector<std::unique_ptr<ui::SimpleMenuModel>> submenus_;
  ui::SimpleMenuModel model_;
  std::unique_ptr<views::MenuRunner> runner_;
  base::WeakPtrFactory<Menu> weak_factory_{this};
};

YozoraShellView::YozoraShellView(BrowserView* browser_view)
    : YozoraPageView(browser_view) {
  content::WebContents* const contents = GetWebContents();
  yozora::ShellHost::Set(contents, this);
  // The page marks the parts of itself that move the window (app-region).
  contents->SetSupportsDraggableRegions(true);
  // The window's ground shows through wherever the shell draws nothing, and
  // through what it draws thinly: the shell tints it, it does not cover it.
  contents->SetPageBaseBackgroundColor(SK_ColorTRANSPARENT);
  Load(GURL(chrome::kChromeUIYozoraShellURL));
}

YozoraShellView::~YozoraShellView() {
  controller_.reset();
  if (content::WebContents* const contents = web_contents()) {
    yozora::ShellHost::Set(contents, nullptr);
  }
}

gfx::Rect YozoraShellView::GetContentBounds(
    const gfx::Rect& window_bounds) const {
  gfx::Rect bounds;
  if (content_bounds_) {
    bounds = *content_bounds_;
  } else {
    bounds = window_bounds;
    bounds.Inset(gfx::Insets::TLBR(kDefaultGap, kDefaultSidebarWidth,
                                   kDefaultGap, kDefaultGap));
  }
  bounds.Intersect(window_bounds);
  return bounds;
}

void YozoraShellView::AttachSurfaces(YozoraOverlayView* overlay,
                                     YozoraScrimView* scrim) {
  controller_.reset();
  overlay_view_ = overlay;
  if (overlay && scrim) {
    overlay->set_draggable_region_changed(base::BindRepeating(
        &YozoraShellView::UpdatePageDragAreas, weak_factory_.GetWeakPtr()));
    controller_ = std::make_unique<yozora::WindowController>(
        browser_view()->browser(), GetWebContents(), overlay->GetWebContents(),
        scrim->GetWebContents());
    controller_->Resize(size());
  }
}

void YozoraShellView::OnBoundsChanged(const gfx::Rect& previous_bounds) {
  YozoraPageView::OnBoundsChanged(previous_bounds);
  if (window_controls_trailing_ && previous_bounds.width() != width()) {
    SetWindowControls(window_controls_visible_, window_controls_inset_,
                      window_controls_trailing_);
  }
  if (controller_)
    controller_->Resize(size());
}

void YozoraShellView::DocumentOnLoadCompletedInPrimaryMainFrame() {
  if (loaded_) {
    return;
  }
  loaded_ = true;
  if (!content_bounds_) {
    browser_view()->InvalidateLayout();
  }
}

bool YozoraShellView::IsDraggable(const gfx::Point& point) const {
  return draggable_region_.contains(point.x(), point.y());
}

void YozoraShellView::SetContentBounds(const gfx::Rect& bounds,
                                       float corner_radius,
                                       bool shown) {
  if (content_bounds_ == bounds && content_corner_radius_ == corner_radius &&
      content_shown_ == shown) {
    return;
  }
  content_bounds_ = bounds;
  content_corner_radius_ = corner_radius;
  content_shown_ = shown;
  browser_view()->InvalidateLayout();
  UpdatePageDragAreas();

  // The first page waits for the shell's own drawing, which is a frame or
  // more behind what the shell says. Not for long if that never comes.
  if (shown && !drawn_ && !awaiting_drawn_) {
    awaiting_drawn_ = true;
    GetWebContents()->GetPrimaryMainFrame()->InsertVisualStateCallback(
        base::BindOnce(&YozoraShellView::OnDrawn, weak_factory_.GetWeakPtr()));
    base::SequencedTaskRunner::GetCurrentDefault()->PostDelayedTask(
        FROM_HERE,
        base::BindOnce(&YozoraShellView::OnDrawn, weak_factory_.GetWeakPtr(),
                       false),
        base::Seconds(1));
  }
}

void YozoraShellView::OnDrawn(bool success) {
  if (drawn_) {
    return;
  }
  drawn_ = true;
  browser_view()->InvalidateLayout();
}

void YozoraShellView::SetOverlay(const std::optional<gfx::Rect>& bounds) {
  // Nothing to show is nowhere to show it, however it was put.
  const std::optional<gfx::Rect> shown =
      bounds && !bounds->IsEmpty() ? bounds : std::nullopt;
  if (overlay_bounds_ != shown) {
    overlay_bounds_ = shown;
    browser_view()->InvalidateLayout();
    UpdatePageDragAreas();
  }
}

void YozoraShellView::SetHiddenSidebar(const gfx::Rect& bounds) {
  if (hidden_sidebar_ != bounds) {
    hidden_sidebar_ = bounds;
    browser_view()->InvalidateLayout();
  }
}

void YozoraShellView::FocusOverlay() {
  if (overlay_view_) {
    overlay_view_->RequestFocus();
  }
}

void YozoraShellView::FocusPage() {
  // Focusing a view brings its window to the front. In a window that is behind
  // another by now, the page gets the keyboard once the window comes back.
  if (views::Widget* const widget = GetWidget();
      widget && !widget->IsActive()) {
    GetFocusManager()->SetStoredFocusView(
        browser_view()->GetActiveContentsWebView());
    return;
  }
  if (content::WebContents* const page =
          browser_view()->GetActiveWebContents()) {
    page->Focus();
  }
}

bool YozoraShellView::OverlayHasFocus() const {
  return overlay_view_ && overlay_view_->HasFocus();
}

void YozoraShellView::SetPeek(content::WebContents* contents,
                              const gfx::Rect& bounds,
                              float corner_radius) {
  if (!peek_view_) {
    return;
  }
  // Never the page of the tab in front: the browser shows that one.
  if (contents && contents == browser_view()->GetActiveWebContents()) {
    contents = nullptr;
  }
  peek_view_->Show(contents, corner_radius);
  peek_bounds_ = contents && !bounds.IsEmpty()
                     ? std::optional<gfx::Rect>(bounds)
                     : std::nullopt;
  browser_view()->InvalidateLayout();
  UpdatePageDragAreas();
}

std::string YozoraShellView::GetAccentColor() const {
  return yozora::AccentColor();
}

bool YozoraShellView::IsPeeking() const {
  return peek_bounds_.has_value();
}

void YozoraShellView::ReleasePeek(content::WebContents* contents) {
  if (peek_view_ && contents && peek_view_->shown() == contents) {
    SetPeek(nullptr, gfx::Rect(), 0);
  }
}

void YozoraShellView::SetWindowControls(bool visible, int inset, int trailing) {
  window_controls_visible_ = visible;
  window_controls_inset_ = inset;
  window_controls_trailing_ = trailing;
  if (GetWidget()) {
    const int x = trailing ? std::max(0, width() - trailing) : inset;
    yozora::SetWindowControls(GetWidget()->GetNativeWindow(), visible,
                              gfx::Point(x, inset));
  }
}

void YozoraShellView::SlideWindowControls(int from,
                                          int to,
                                          base::TimeDelta duration,
                                          base::TimeDelta elapsed,
                                          bool spring) {
  if (GetWidget()) {
    yozora::SlideWindowControls(GetWidget()->GetNativeWindow(), from, to,
                                duration, elapsed, spring);
  }
}

void YozoraShellView::SetPressDragAreas(const std::vector<gfx::Rect>& areas) {
  if (press_drag_areas_ == areas) {
    return;
  }
  press_drag_areas_ = areas;
  UpdatePageDragAreas();
}

void YozoraShellView::UpdatePageDragAreas() {
  if (!GetWidget()) {
    return;
  }
  // Drag regions of the shell that lie under the web page.
  SkRegion region = draggable_region_;
  region.op(gfx::RectToSkIRect(content_bounds_.value_or(gfx::Rect())),
            SkRegion::kIntersect_Op);
  // A peek covers the page; presses on it belong to the peeked page.
  if (peek_bounds_) {
    region.op(gfx::RectToSkIRect(*peek_bounds_), SkRegion::kDifference_Op);
  }
  // Parts of the shell itself where a press is held back the same way. Not
  // where the overlay lies over them: a press there is the overlay's, and a
  // drag in a field of its may be choosing text.
  SkRegion on_shell;
  for (const gfx::Rect& area : press_drag_areas_) {
    on_shell.op(gfx::RectToSkIRect(gfx::IntersectRects(area, GetLocalBounds())),
                SkRegion::kUnion_Op);
  }
  if (overlay_bounds_) {
    on_shell.op(gfx::RectToSkIRect(*overlay_bounds_), SkRegion::kDifference_Op);
  }
  region.op(on_shell, SkRegion::kUnion_Op);
  // Drag regions of the overlay's page, moved to where the overlay is.
  SkRegion marked;
  if (overlay_view_ && overlay_bounds_) {
    const gfx::Rect shown =
        gfx::IntersectRects(*overlay_bounds_, GetLocalBounds());
    marked = overlay_view_->draggable_region();
    marked.translate(shown.x(), shown.y());
    marked.op(gfx::RectToSkIRect(shown), SkRegion::kIntersect_Op);
  }
  const auto in_window = [this](const SkRegion& of) {
    std::vector<gfx::Rect> areas;
    for (SkRegion::Iterator rects(of); !rects.done(); rects.next()) {
      areas.push_back(ConvertRectToWidget(gfx::SkIRectToRect(rects.rect())));
    }
    return areas;
  };
  yozora::SetPageDragAreas(GetWidget()->GetNativeWindow(), in_window(region),
                           in_window(marked));
}

ExtensionsToolbarViewModel* YozoraShellView::ExtensionButtons() {
  ToolbarView* const toolbar = browser_view()->toolbar();
  // Since Chromium 157 the toolbar hands out its extension buttons only
  // under this name; no other accessor gives the view that has their model.
  ExtensionsToolbarDesktop* const extensions =
      toolbar ? toolbar->extensions_container_for_testing() : nullptr;
  return extensions ? extensions->GetToolbarViewModel() : nullptr;
}

std::vector<yozora::mojom::ExtensionButtonPtr>
YozoraShellView::GetExtensionButtons() {
  std::vector<yozora::mojom::ExtensionButtonPtr> buttons;
  ExtensionsToolbarViewModel* const model = ExtensionButtons();
  content::WebContents* const page = browser_view()->GetActiveWebContents();
  if (!model || !model->AreActionsInitialized() || !page) {
    return buttons;
  }
  // The size a button has in the browser's toolbar: the extension's picture
  // is drawn into the middle of it and its badge over the lower edge, by
  // the same code that draws it there.
  constexpr gfx::Size kButtonSize(28, 28);
  constexpr float kPixelsPerPoint = 2.0f;
  const auto button_of = [&](const std::string& id) {
    ToolbarActionViewModel* const action = model->GetActionModelForId(id);
    if (!action) {
      return;
    }
    auto button = yozora::mojom::ExtensionButton::New();
    button->id = id;
    button->title = base::UTF16ToUTF8(action->GetActionTitle(page));
    const gfx::ImageSkia picture =
        action->GetIcon(page, kButtonSize).Rasterize(GetColorProvider());
    if (!picture.isNull()) {
      button->icon = webui::GetBitmapDataUrl(
          picture.GetRepresentation(kPixelsPerPoint).GetBitmap());
    }
    button->enabled = action->IsEnabled(page);
    // As the browser decides it when the button is pressed: by what the
    // extension has set for this tab.
    const extensions::Extension* const extension =
        extensions::ExtensionRegistry::Get(page->GetBrowserContext())
            ->enabled_extensions()
            .GetByID(id);
    extensions::ExtensionAction* const extension_action =
        extension
            ? extensions::ExtensionActionManager::Get(page->GetBrowserContext())
                  ->GetExtensionAction(*extension)
            : nullptr;
    button->has_panel = extension_action &&
                        extension_action->HasPopup(
                            sessions::SessionTabHelper::IdForTab(page).id());
    button->open = id == open_extension_ && action->IsShowingPopup();
    buttons.push_back(std::move(button));
  };
  // Those the user has pinned, in their order; then the rest, by name.
  const base::span<const std::string> pinned = model->GetPinnedActionIds();
  for (const std::string& id : pinned) {
    button_of(id);
  }
  std::vector<std::pair<std::u16string, std::string>> rest;
  for (const std::string& id : model->GetAllActionIds()) {
    ToolbarActionViewModel* const action = model->GetActionModelForId(id);
    if (action && !std::ranges::contains(pinned, id)) {
      rest.emplace_back(action->GetActionName(), id);
    }
  }
  std::ranges::sort(rest);
  for (const auto& [name, id] : rest) {
    button_of(id);
  }
  return buttons;
}

void YozoraShellView::PressExtensionButton(
    const std::string& id,
    const std::optional<gfx::Rect>& button) {
  ExtensionsToolbarViewModel* const model = ExtensionButtons();
  ToolbarActionViewModel* const action =
      model ? model->GetActionModelForId(id) : nullptr;
  if (!action) {
    return;
  }
  const base::TimeTicks now = base::TimeTicks::Now();
  // The second press of a double click: one wish for the panel, and not a
  // wish and its withdrawal.
  constexpr base::TimeDelta kDoublePress = base::Milliseconds(400);
  const bool pressed_twice =
      id == last_pressed_extension_ && now - last_pressed_at_ < kDoublePress;
  last_pressed_extension_ = id;
  last_pressed_at_ = now;
  // A second press puts the extension's panel away, as in a toolbar. Mostly
  // the panel has gone by now, because the press was a use of the window:
  // then the press has done what it was for.
  constexpr base::TimeDelta kSamePress = base::Milliseconds(500);
  if (id == closed_extension_ && now - closed_extension_at_ < kSamePress) {
    closed_extension_.clear();
    // Of a double click, the first press opened the panel and the second,
    // being a use of the window, put it away: it is opened again.
    if (!pressed_twice) {
      return;
    }
  }
  const bool showing = action->IsShowingPopup();
  // An extension that has nothing to do on this page: its button is drawn
  // dimmed, and a press shows its menu. The browser would hang that menu
  // from the button in its toolbar, which is not on screen here; this is
  // the same menu, where the pointer is.
  if (!showing && !action->IsEnabled(browser_view()->GetActiveWebContents())) {
    ShowExtensionButtonMenu(id);
    return;
  }
  const std::string was_open = open_extension_;
  {
    base::AutoReset<bool> one_word_at_the_end(&in_press_, true);
    if (showing) {
      if (!pressed_twice) {
        action->HidePopup();
      }
    } else {
      // Where the button is in this view, for the panel that pressing it
      // opens: the panel is made before this returns (see
      // ExtensionsToolbarDesktop::PopOutAction). The shell's page fills
      // this view, and is not zoomed.
      if (button && !button->IsEmpty() && GetLocalBounds().Contains(*button)) {
        pressing_extension_ = id;
        pressing_button_ = *button;
      }
      action->ExecuteUserAction(
          ToolbarActionViewModel::InvocationSource::kToolbarButton);
      pressing_extension_.clear();
    }
  }
  if (open_extension_ != was_open) {
    TellOpenExtension(yozora::mojom::ExtensionPanelGone::kButtonPressed);
  }
}

// static
YozoraShellView* YozoraShellView::For(BrowserWindowInterface* browser) {
  BrowserView* const browser_view =
      browser ? BrowserView::GetBrowserViewForBrowser(browser) : nullptr;
  return browser_view ? browser_view->yozora_shell_view() : nullptr;
}

void YozoraShellView::SetOpenExtension(const std::string& id) {
  if (open_extension_ == id) {
    return;
  }
  const bool by_use = id.empty() && open_extension_ == put_away_by_use_;
  put_away_by_use_.clear();
  open_extension_ = id;
  if (!in_press_) {
    TellOpenExtension(by_use ? yozora::mojom::ExtensionPanelGone::kWindowUsed
                             : yozora::mojom::ExtensionPanelGone::kOther);
  }
}

void YozoraShellView::TellOpenExtension(
    yozora::mojom::ExtensionPanelGone gone) {
  yozora::WindowController::ExtensionPanelChanged(browser_view()->browser(),
                                                  open_extension_, gone);
}

bool YozoraShellView::ExtensionPanelOpened(const std::string& id) {
  if (id == pressing_extension_) {
    panel_extension_ = id;
    panel_button_ = pressing_button_;
  } else if (panel_extension_ == id) {
    // Opened by something else (the extension itself, a key): it does not
    // hang from a button nobody pressed.
    panel_extension_.clear();
  }
  return panel_extension_ == id;
}

gfx::Rect YozoraShellView::ExtensionPanelAnchor(const std::string& id) {
  if (id == panel_extension_) {
    return panel_button_ + GetBoundsInScreen().OffsetFromOrigin();
  }
  return bubble_anchor_util::GetPageInfoAnchorRect(browser_view()->browser());
}

void YozoraShellView::ExtensionPanelPutAwayByUse(const std::string& id) {
  // Another panel may have been opened since, in this one's place.
  if (id != open_extension_) {
    return;
  }
  put_away_by_use_ = id;
  closed_extension_ = id;
  closed_extension_at_ = base::TimeTicks::Now();
}

std::optional<gfx::Rect> YozoraShellView::BubbleButton() const {
  if (bubble_button_.IsEmpty()) {
    return std::nullopt;
  }
  // Place the bubble below its button and inside the window, like the shell's
  // own panels. The bubble is aligned to the left edge of this rectangle, or to
  // the right edge in right-to-left languages.
  constexpr int kGap = 4;
  constexpr int kRoom = 320 + 8;  // Bubble width plus margin.
  const int left = std::min(bubble_button_.x(), std::max(0, width() - kRoom));
  const int right = std::max(bubble_button_.right(), std::min(width(), kRoom));
  return gfx::Rect(left, bubble_button_.y(), right - left,
                   bubble_button_.height() + kGap) +
         GetBoundsInScreen().OffsetFromOrigin();
}

void YozoraShellView::ShowSiteInfo(content::WebContents* contents,
                                   const gfx::Rect& button) {
  base::AutoReset<gfx::Rect> hangs_from(&bubble_button_, button);
  // GetPageInfoAnchorRect() anchors the dialog to BubbleButton().
  ShowPageInfoDialog(contents, base::DoNothing(),
                     bubble_anchor_util::Anchor::kLocationBar);
}

void YozoraShellView::ShowBlockedPopups(content::WebContents* contents,
                                        const gfx::Rect& button) {
  base::AutoReset<gfx::Rect> hangs_from(&bubble_button_, button);
  ContentSettingBubbleModelDelegate* const delegate =
      BrowserContentSettingBubbleModelDelegate::From(browser_view()->browser());
  if (!delegate || !GetWidget()) {
    return;
  }
  // Chromium anchors this bubble to an icon in its location bar, which Yozora
  // does not show. Use the anchor of the site information bubble instead.
  ContentSettingBubbleContents* const bubble = new ContentSettingBubbleContents(
      ContentSettingBubbleModel::CreateContentSettingBubbleModel(
          delegate, contents->GetPrimaryPage(), ContentSettingsType::POPUPS),
      contents, views::BubbleAnchor(), views::BubbleBorder::TOP_LEFT);
  bubble->set_parent_window(GetWidget()->GetNativeView());
  bubble->SetAnchorRect(
      bubble_anchor_util::GetPageInfoAnchorRect(browser_view()->browser()));
  views::BubbleDialogDelegateView::CreateBubble(bubble)->Show();
}

void YozoraShellView::ShowExtensionButtonMenu(const std::string& id) {
  ExtensionsToolbarViewModel* const model = ExtensionButtons();
  ToolbarActionViewModel* const action =
      model ? model->GetActionModelForId(id) : nullptr;
  ui::MenuModel* const lines =
      action ? action->GetContextMenu(extensions::ExtensionContextMenuModel::
                                          ContextMenuSource::kToolbarAction)
             : nullptr;
  extension_menu_.reset();
  if (!lines || !GetWidget()) {
    return;
  }
  extension_menu_ = std::make_unique<views::MenuRunner>(
      lines, views::MenuRunner::CONTEXT_MENU);
  extension_menu_->RunMenuAt(
      GetWidget(), nullptr,
      gfx::Rect(display::Screen::Get()->GetCursorScreenPoint(), gfx::Size()),
      views::MenuAnchorPosition::kTopLeft, ui::mojom::MenuSourceType::kMouse);
}

bool YozoraShellView::ShowsNotices() {
  return yozora::WindowController::ShowsNotices(
      browser_view()->browser(), browser_view()->GetActiveWebContents());
}

bool YozoraShellView::HasBars() {
  return yozora::WindowController::HasBars(browser_view()->browser());
}

void YozoraShellView::LayoutChanged() {
  browser_view()->InvalidateLayout();
}

void YozoraShellView::AddedToWidget() {
  YozoraPageView::AddedToWidget();
  // Before the window is shown, so that they are not seen on their way there.
  SetWindowControls(window_controls_visible_, window_controls_inset_,
                    window_controls_trailing_);
  UpdatePageDragAreas();
  yozora::WatchMenuBar(GetWidget()->GetNativeWindow(),
                       base::BindRepeating(&YozoraShellView::OnMenuBarMoved,
                                           weak_factory_.GetWeakPtr()));
}

void YozoraShellView::OnMenuBarMoved(int covered) {
  if (menu_bar_height_ == covered) {
    return;
  }
  menu_bar_height_ = covered;
  browser_view()->InvalidateLayout();
  // AppKit moves the menu bar in a nested run loop. Without this, the layout
  // would only follow at the end.
  if (GetWidget()) {
    GetWidget()->LayoutRootViewIfNecessary();
  }
}

void YozoraShellView::ShowMenu(
    std::vector<yozora::mojom::MenuItemPtr> items,
    base::OnceCallback<void(const std::optional<std::string>&)> chosen) {
  // One menu at a time: a second takes the first one's place, which answers
  // that nothing was chosen. A menu of no lines is no menu, and asking for
  // one is how the shell puts away the one that is showing.
  menu_.reset();
  if (!GetWidget() || items.empty()) {
    std::move(chosen).Run(std::nullopt);
    return;
  }
  menu_ = std::make_unique<Menu>(std::move(items), std::move(chosen));
  menu_->Show(GetWidget());
}

void YozoraShellView::DraggableRegionsChanged(
    const std::vector<blink::mojom::DraggableRegionPtr>& regions,
    content::WebContents* contents) {
  draggable_region_ = gfx::DraggableRegionsToSkRegion(regions);
  UpdatePageDragAreas();
}

BEGIN_METADATA(YozoraShellView)
END_METADATA
