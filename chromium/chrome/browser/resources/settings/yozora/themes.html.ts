// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {labels} from './strings.js';
import type {SettingsYozoraThemesElement} from './themes.js';

export function getHtml(this: SettingsYozoraThemesElement) {
  return html`<!--_html_template_start_-->
<settings-section .pageTitle="${labels.theme}"
    .note="${this.getNote()}">
  <div id="look" @mouseleave="${this.onLookMouseleave}">
    <div id="preview" data-mode="${this.getShownMode()}" aria-hidden="true">
      ${(['light', 'dark'] as const).map(side => html`
        <div class="window ${side}"
            style="--window: ${this.getShownSide(side).scene ?? this.getShownSide(side).window}; --accent: ${this.getShownSide(side).accent}">
          <div class="side">
            <div class="lights"><i></i><i></i><i></i></div>
            <i class="address"></i>
            <div class="favorites"><i></i><i></i><i></i></div>
            <div class="current"><i></i></div>
            <i class="tab"></i>
            <i class="tab"></i>
          </div>
          <div class="page">
            <i class="heading"></i>
            <i></i>
            <i></i>
            <i></i>
            <i class="action"></i>
          </div>
        </div>
      `)}
    </div>
    <div id="choice">
      <fieldset id="modes" class="segments" aria-label="${labels.mode}"
          ?disabled="${!this.state?.canEditWorkspace}"
          style="--place: ${this.modes.indexOf(this.getCurrent().mode)}">
        ${this.modes.map(name => html`
          <label @mouseenter="${this.onChoiceMouseenter}">
            <input type="radio" name="mode" value="${name}"
                .checked="${!!this.state && this.getCurrent().mode === name}"
                @change="${this.onLookChange}">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="${this.modeIcons[name]}"></path></svg>
            <span>${labels.modes[name]}</span>
          </label>
        `)}
      </fieldset>
      <div id="name" aria-hidden="true">${labels.themes[this.getShownTheme()]}</div>
      <fieldset id="discs" aria-label="${labels.theme}"
          ?disabled="${!this.state?.canEditWorkspace}"
          style="--place: ${this.getThemes().findIndex(({name}) => name === this.getCurrent().theme)}">
        ${this.getThemes().map(({name, light, dark}) => html`
          <label title="${labels.themes[name]}" @mouseenter="${this.onChoiceMouseenter}">
            <input type="radio" name="theme" value="${name}"
                aria-label="${labels.themes[name]}"
                .checked="${!!this.state && this.getCurrent().theme === name}"
                @change="${this.onLookChange}">
            <span class="disc" style="${this.halves(light.window, dark.window)}">
              ${name === 'winter' ? html`
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="${this.snowflake}"></path></svg>
              ` : html`
                <i style="${this.halves(light.accent, dark.accent)}"></i>
              `}
            </span>
          </label>
        `)}
      </fieldset>
    </div>
  </div>
</settings-section>
<!--_html_template_end_-->`;
}
