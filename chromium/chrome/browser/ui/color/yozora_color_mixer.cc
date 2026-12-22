// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/color/yozora_color_mixer.h"

#include "third_party/skia/include/core/SkColor.h"
#include "ui/color/color_id.h"
#include "ui/color/color_mixer.h"
#include "ui/color/color_provider.h"
#include "ui/color/color_recipe.h"
#include "ui/color/color_transform.h"

namespace {

// What tokens.css calls them, worked out for the two appearances. A colour
// that is see-through there (the fill of a button is the text's colour, thin)
// is the colour that gives over the panel here: a button of the browser's
// is drawn on nothing but a panel.
struct Looks {
  // --yz-panel: what a bubble or a dialog is drawn on.
  SkColor panel;
  // A little apart from the panel: the foot of a bubble.
  SkColor panel_foot;
  // --yz-panel-outline.
  SkColor outline;
  // --yz-text and --yz-text-muted, over the panel.
  SkColor text;
  SkColor text_muted;
  // --yz-element and --yz-element-hover, over the panel: the fill of a
  // button or a field at rest, and under the pointer.
  SkColor element;
  SkColor element_hover;
  // --yz-separator, over the panel.
  SkColor separator;
  // --yz-accent: links, what has the keyboard, what is switched on.
  SkColor accent;
  // The fill of the one button a dialog is about, and what is written on
  // it. In the dark the accent itself is too light to carry white letters,
  // so the fill is the same hue, deeper.
  SkColor primary;
  SkColor on_primary;
};

constexpr Looks kLight = {
    .panel = SkColorSetRGB(0xFF, 0xFF, 0xFF),
    .panel_foot = SkColorSetRGB(0xF6, 0xF6, 0xF6),
    .outline = SkColorSetRGB(0xCC, 0xCC, 0xCC),
    .text = SkColorSetRGB(0x33, 0x33, 0x33),
    .text_muted = SkColorSetRGB(0x70, 0x70, 0x70),
    .element = SkColorSetRGB(0xEF, 0xEF, 0xEF),
    .element_hover = SkColorSetRGB(0xE6, 0xE6, 0xE6),
    .separator = SkColorSetRGB(0xE6, 0xE6, 0xE6),
    .accent = SkColorSetRGB(0x5B, 0x6B, 0x8C),
    .primary = SkColorSetRGB(0x5B, 0x6B, 0x8C),
    .on_primary = SK_ColorWHITE,
};

constexpr Looks kDark = {
    .panel = SkColorSetRGB(0x18, 0x18, 0x18),
    .panel_foot = SkColorSetRGB(0x20, 0x20, 0x20),
    .outline = SkColorSetRGB(0x4A, 0x4A, 0x4A),
    .text = SkColorSetRGB(0xD1, 0xD1, 0xD1),
    .text_muted = SkColorSetRGB(0x99, 0x99, 0x99),
    .element = SkColorSetRGB(0x34, 0x34, 0x34),
    .element_hover = SkColorSetRGB(0x40, 0x40, 0x40),
    .separator = SkColorSetRGB(0x2F, 0x2F, 0x2F),
    .accent = SkColorSetRGB(0x8B, 0x9B, 0xC0),
    .primary = SkColorSetRGB(0x68, 0x78, 0xA0),
    .on_primary = SK_ColorWHITE,
};

}  // namespace

void AddYozoraColorMixer(ui::ColorProvider* provider,
                         const ui::ColorProviderKey& key) {
  // Someone who has asked the system for more contrast, or for its own few
  // colours, gets what the browser makes of that, untouched.
  if (key.contrast_mode == ui::ColorProviderKey::ContrastMode::kHigh ||
      key.forced_colors != ui::ColorProviderKey::ForcedColors::kNone) {
    return;
  }
  const Looks& looks =
      key.color_mode == ui::ColorProviderKey::ColorMode::kDark ? kDark : kLight;
  ui::ColorMixer& mixer = provider->AddMixer();

  // What bubbles and dialogs are drawn on.
  mixer[ui::kColorPrimaryBackground] = {looks.panel};
  mixer[ui::kColorBubbleBackground] = {looks.panel};
  mixer[ui::kColorDialogBackground] = {looks.panel};
  mixer[ui::kColorBubbleFooterBackground] = {looks.panel_foot};
  mixer[ui::kColorBubbleFooterBorder] = {looks.separator};
  mixer[ui::kColorBubbleBorder] = {looks.outline};
  mixer[ui::kColorSeparator] = {looks.separator};

  // What is written on them.
  mixer[ui::kColorPrimaryForeground] = {looks.text};
  mixer[ui::kColorSecondaryForeground] = {looks.text_muted};
  mixer[ui::kColorDialogForeground] = {looks.text_muted};
  mixer[ui::kColorLabelForeground] = {looks.text};
  mixer[ui::kColorLabelForegroundSecondary] = {looks.text_muted};
  mixer[ui::kColorIcon] = {looks.text_muted};
  mixer[ui::kColorIconSecondary] = {looks.text_muted};

  // Buttons: a quiet fill for all of them, and the accent for the one a
  // dialog is about. None has a line around it.
  mixer[ui::kColorButtonBackground] = {looks.element};
  mixer[ui::kColorButtonBackgroundPressed] = {looks.element_hover};
  mixer[ui::kColorButtonBorder] = {looks.element};
  mixer[ui::kColorButtonForeground] = {looks.text};
  mixer[ui::kColorButtonBackgroundTonal] = {looks.element};
  mixer[ui::kColorButtonBackgroundTonalFocused] = {looks.element_hover};
  mixer[ui::kColorButtonForegroundTonal] = {looks.text};
  mixer[ui::kColorButtonBackgroundProminent] = {looks.primary};
  mixer[ui::kColorButtonBackgroundProminentFocused] = {looks.primary};
  mixer[ui::kColorButtonForegroundProminent] = {looks.on_primary};

  // Links, and what has the keyboard.
  mixer[ui::kColorLinkForegroundDefault] = {looks.accent};
  mixer[ui::kColorLinkForegroundPressedDefault] = {looks.accent};
  mixer[ui::kColorFocusableBorderFocused] = {looks.accent};
  mixer[ui::kColorFocusableBorderUnfocused] = {looks.outline};

  // Fields to type in and lists to choose from.
  mixer[ui::kColorTextfieldBackground] = {looks.panel};
  mixer[ui::kColorTextfieldForeground] = {looks.text};
  mixer[ui::kColorTextfieldForegroundPlaceholder] = {looks.text_muted};
  mixer[ui::kColorTextfieldOutline] = {looks.outline};
  mixer[ui::kColorTextfieldFilledUnderlineFocused] = {looks.accent};
  mixer[ui::kColorComboboxBackground] = {looks.panel};
  mixer[ui::kColorComboboxContainerOutline] = {looks.outline};

  // What is ticked, chosen or switched on.
  mixer[ui::kColorCheckboxContainer] = {looks.primary};
  mixer[ui::kColorCheckboxCheck] = {looks.on_primary};
  mixer[ui::kColorCheckboxForegroundChecked] = {looks.primary};
  mixer[ui::kColorCheckboxOutline] = {looks.outline};
  mixer[ui::kColorRadioButtonForegroundChecked] = {looks.accent};
  mixer[ui::kColorRadioButtonForegroundUnchecked] = {looks.text_muted};
  mixer[ui::kColorToggleButtonTrackOn] = {looks.primary};
  mixer[ui::kColorToggleButtonThumbOn] = {looks.on_primary};
  mixer[ui::kColorToggleButtonTrackOff] = {looks.element_hover};
  mixer[ui::kColorToggleButtonThumbOff] = {looks.text_muted};

  // What shows that something is going on.
  mixer[ui::kColorProgressBar] = {looks.accent};
  mixer[ui::kColorThrobber] = {looks.accent};
}
