// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {RestartType} from '../relaunch_mixin_lit.js';

import type {SettingsYozoraLanguagesElement} from './languages.js';
import {labels} from './strings.js';

export function getHtml(this: SettingsYozoraLanguagesElement) {
  return html`<!--_html_template_start_-->
<settings-section page-title="$i18n{languagesPageTitle}" sole>
  <div class="cr-row first">
    <div class="flex cr-padded-text">
      <label for="language">${labels.language}</label>
      <div class="secondary" id="languageHint">${labels.languageHint}</div>
    </div>
    <select class="md-select" id="language" aria-describedby="languageHint"
        ?disabled="${!this.canChoose()}" @change="${this.onLanguageChange}">
      ${this.getMenuLanguages().map(item => html`
        <option value="${item.code}" ?selected="${item.code === this.state?.language}">
          ${this.nameOf(item)}
        </option>
      `)}
    </select>
  </div>
  ${this.needsRestart() ? html`
    <div class="cr-row" role="status">
      <div class="flex cr-padded-text">${this.getRestartHint()}</div>
      <cr-button id="restart" @click="${this.onRestartClick}">${labels.restart}</cr-button>
    </div>
  ` : ''}
  <settings-toggle-button class="hr" id="spelling" pref-key="browser.enable_spellchecking"
      .label="${labels.spelling}">
  </settings-toggle-button>
  <div class="cr-row">
    <div class="flex cr-padded-text">
      <div id="never">${labels.never}</div>
      <div class="secondary">${labels.neverHint}</div>
    </div>
    <div class="picker">
      <cr-button tabindex="-1" aria-hidden="true">$i18n{add}</cr-button>
      <select id="addLanguage" aria-label="${labels.addLanguage}" @change="${this.onAddChange}">
        <option value="" hidden></option>
        ${this.getAddable().map(item => html`
          <option value="${item.code}">${this.nameOf(item)}</option>
        `)}
      </select>
    </div>
  </div>
  <ul aria-labelledby="never">
    <li class="entry">
      <span>${this.getOwnName()}</span>
      <span class="secondary">${labels.own}</span>
    </li>
    ${this.getListed().map(item => html`
      <li class="entry">
        <span>${this.nameOf(item)}</span>
        <cr-icon-button iron-icon="cr:close" data-code="${item.code}"
            title="${labels.removeLanguage(item.displayName)}"
            aria-label="${labels.removeLanguage(item.displayName)}"
            @click="${this.onRemoveClick}">
        </cr-icon-button>
      </li>
    `)}
  </ul>
</settings-section>
${this.shouldShowRelaunchDialog ? html`
  <relaunch-confirmation-dialog .restartType="${RestartType.RESTART}"
      @close="${this.onRelaunchDialogClose}">
  </relaunch-confirmation-dialog>
` : ''}
<!--_html_template_end_-->`;
}
