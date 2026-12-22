// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_COLOR_YOZORA_COLOR_MIXER_H_
#define CHROME_BROWSER_UI_COLOR_YOZORA_COLOR_MIXER_H_

#include "ui/color/color_provider_key.h"

namespace ui {
class ColorProvider;
}

// Gives the browser's own bubbles and dialogs (a password to keep, what a
// site may do, a name and password a site asks for) the looks of Yozora's
// own panels: the same surface, the same buttons, the same accent. They are
// the browser's, and stay so; this is only the colours they are drawn in.
// The shapes that go with them are in ui/views/layout/layout_provider.cc.
//
// The colours are those of common.css for the plain light and dark themes. A
// dialog goes light or dark with the theme and does not take on its colour.
void AddYozoraColorMixer(ui::ColorProvider* provider,
                         const ui::ColorProviderKey& key);

#endif  // CHROME_BROWSER_UI_COLOR_YOZORA_COLOR_MIXER_H_
