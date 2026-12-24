// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {labels} from './strings.js';
import type {SettingsYozoraIconsElement} from './icons.js';

export function getHtml(this: SettingsYozoraIconsElement) {
  return html`<!--_html_template_start_-->
<settings-section .pageTitle="${labels.icon}" .note="${labels.iconHint}">
  <fieldset aria-label="${labels.icon}"
      aria-description="${labels.iconHint}" ?disabled="${!this.state || this.state.incognito}">
    ${this.icons.map((icon, index) => html`
      <label ?jumping="${this.jumping === icon}"
          @animationend="${this.onAnimationend}">
        <input type="radio" name="app-icon" value="${icon}"
            .checked="${this.state?.appIcon === icon}"
            @change="${this.onIconChange}">
        <span class="icon" aria-hidden="true"
            style="background-position-x: ${index * 20}%"></span>
        ${labels.icons[icon]}
      </label>
    `)}
    <div id="dot" aria-hidden="true" ?hidden="${!this.state}"
        style="--place: ${this.getPlace()}">
    </div>
  </fieldset>
</settings-section>
<!--_html_template_end_-->`;
}
