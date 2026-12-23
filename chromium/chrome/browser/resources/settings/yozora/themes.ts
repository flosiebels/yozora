// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import '../settings_page/settings_section.js';

import {resolveTheme, THEMES} from '../theme.js';
import {getHtml} from './themes.html.js';
import {YozoraSectionElement} from './section.js';

export class SettingsYozoraThemesElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-themes';
  }

  override content() {
    return getHtml.bind(this)();
  }

  // The theme that follows the system is shown half light and half dark.
  protected readonly themes = THEMES.map(name => ({
    name,
    looks: (name === 'system' ? ['light', 'dark'] : [name])
               .map(look => resolveTheme(look, false, '')),
  }));

  protected async onThemeChange(event: Event) {
    const radio = event.target as HTMLInputElement;
    if (!await this.save(this.handler.setTheme(radio.value))) {
      for (const option of this.shadowRoot.querySelectorAll('input')) {
        option.checked = option.value === this.state?.theme;
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-themes': SettingsYozoraThemesElement;
  }
}

customElements.define(SettingsYozoraThemesElement.is, SettingsYozoraThemesElement);
