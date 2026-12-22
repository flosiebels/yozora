// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {labels} from './strings.js';
import type {SettingsYozoraBlockerElement} from './blocker.js';

export function getHtml(this: SettingsYozoraBlockerElement) {
  return html`<!--_html_template_start_-->
<settings-toggle-button class="hr" id="blocker" icon="settings:security"
    .label="${labels.lists}"
    .subLabel="${this.state?.incognito ? labels.workspace :
        this.on === null ? labels.starting : labels.listsHint}"
    .checked="${!!this.on}" ?disabled="${this.on === null || this.saving}"
    @change="${this.onBlockerChange}">
</settings-toggle-button>
<!--_html_template_end_-->`;
}
