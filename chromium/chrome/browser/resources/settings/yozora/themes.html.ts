// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {labels} from './strings.js';
import type {SettingsYozoraThemesElement} from './themes.js';

export function getHtml(this: SettingsYozoraThemesElement) {
  return html`<!--_html_template_start_-->
<settings-section .pageTitle="${labels.theme}">
  <fieldset aria-label="${labels.theme}" aria-describedby="hint"
      ?disabled="${!this.state?.canEditWorkspace}">
    ${this.themes.map(({name, looks}) => html`
      <label>
        <input type="radio" name="theme" value="${name}"
            .checked="${this.state?.theme === name}"
            @change="${this.onThemeChange}">
        <span class="theme" aria-hidden="true">
          ${looks.map(look => html`
            <span class="window" style="color-scheme: ${look.scheme};
                color: ${look.text}; --background: ${look.background}">
              <span class="address"></span>
              <span class="tab"></span>
              <span class="tab"></span>
              <span class="current"></span>
              <span class="page"></span>
            </span>
          `)}
        </span>
        ${labels.themes[name]}
      </label>
    `)}
  </fieldset>
  <div id="hint" class="secondary">
    ${this.state && !this.state.canEditWorkspace ? labels.workspace : labels.themeHint}
  </div>
</settings-section>
<!--_html_template_end_-->`;
}
