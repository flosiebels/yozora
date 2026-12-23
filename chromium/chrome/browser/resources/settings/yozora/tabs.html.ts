// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {labels} from './strings.js';
import type {SettingsYozoraTabsElement} from './tabs.js';

export function getHtml(this: SettingsYozoraTabsElement) {
  return html`<!--_html_template_start_-->
<settings-section .pageTitle="${labels.tabs}">
  <div class="cr-row first">
    <div class="flex cr-padded-text" aria-hidden="true">${labels.sidebar}</div>
    <fieldset id="sides" class="segments" aria-label="${labels.sidebar}"
        ?disabled="${!this.state?.canEditWorkspace}"
        style="--place: ${this.sides.indexOf(this.getSide())}">
      ${this.sides.map(side => html`
        <label>
          <input type="radio" name="side" value="${side}"
              .checked="${!!this.state && this.getSide() === side}"
              @change="${this.onSideChange}">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="${this.sideIcons[side]}"></path></svg>
          <span>${labels.sides[side]}</span>
        </label>
      `)}
    </fieldset>
  </div>
  <div class="cr-row">
    <div class="flex cr-padded-text">
      <label for="hours">${labels.archive}</label>
      <div class="secondary" id="archiveHint">
        ${this.state && !this.state.canEditWorkspace ? labels.workspace : labels.archiveHint}
      </div>
    </div>
    <select class="md-select" id="hours" aria-describedby="archiveHint"
        ?disabled="${!this.state?.canEditWorkspace}" @change="${this.onHoursChange}">
      ${labels.intervals.map(([hours, label]) => html`
        <option value="${hours}" ?selected="${hours === this.state?.archiveHours}">
          ${label}
        </option>
      `)}
    </select>
  </div>
  <cr-link-row class="hr" id="archive" external .label="${this.getArchiveLabel()}"
      @click="${this.onArchiveClick}">
  </cr-link-row>
</settings-section>
<!--_html_template_end_-->`;
}
