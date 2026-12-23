// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {labels} from './strings.js';
import type {SettingsYozoraAboutElement} from './about.js';

export function getHtml(this: SettingsYozoraAboutElement) {
  return html`<!--_html_template_start_-->
${this.state?.updates ? html`
  <settings-toggle-button class="hr" id="updates" .label="${labels.updates}"
      .subLabel="${labels.updatesHint}" .checked="${this.state.automaticUpdates}"
      ?disabled="${this.state.incognito}" @change="${this.onUpdatesChange}">
  </settings-toggle-button>
` : ''}
${this.state && !this.state.updates ? html`
  <div class="cr-row secondary" id="manual">${labels.manual}</div>
` : ''}
${this.getWarning() ? html`
  <div class="cr-row" role="status">
    <div class="cr-padded-text">${this.getWarning()}</div>
  </div>
` : ''}
<cr-link-row class="hr" id="changelog" external .label="${labels.changelog}"
    @click="${this.onChangelogClick}">
</cr-link-row>
<cr-link-row class="hr" id="welcome" external .label="${labels.welcome}"
    @click="${this.onWelcomeClick}">
</cr-link-row>
<cr-link-row class="hr" id="store" external .label="${labels.store}"
    .subLabel="${labels.storeHint}" @click="${this.onStoreClick}">
</cr-link-row>
<!--_html_template_end_-->`;
}
