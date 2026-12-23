// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {RestartType} from '../relaunch_mixin_lit.js';

import type {SettingsYozoraExperimentalElement} from './experimental.js';
import {labels} from './strings.js';

// The switches are a group with the notice as its description. Otherwise a
// screen reader would say nothing of it to someone who tabs to a switch.
export function getHtml(this: SettingsYozoraExperimentalElement) {
  return html`<!--_html_template_start_-->
<settings-section .pageTitle="${labels.experimental}">
  <div class="cr-row first secondary" id="notice">
    <cr-icon icon="cr:info"></cr-icon>
    <div class="cr-padded-text">${labels.experimentalHint}</div>
  </div>
  <div role="group" aria-label="${labels.experimental}" aria-describedby="notice">
    ${this.state?.hasSpatialAudio !== false ? html`
      <settings-toggle-button class="hr" id="spatialAudio" .label="${labels.spatialAudio}"
          .subLabel="${labels.spatialAudioHint}" .checked="${!!this.state?.spatialAudio}"
          ?disabled="${!this.state || this.state.incognito}"
          @change="${this.onSpatialAudioChange}">
        ${this.state?.spatialAudio !== this.state?.spatialAudioAtStart ? html`
          <cr-button id="restart" @click="${this.onRestartClick}" slot="more-actions">
            $i18n{restart}
          </cr-button>
        ` : ''}
      </settings-toggle-button>
    ` : ''}
  </div>
</settings-section>
${this.shouldShowRelaunchDialog ? html`
  <relaunch-confirmation-dialog .restartType="${RestartType.RESTART}"
      @close="${this.onRelaunchDialogClose}">
  </relaunch-confirmation-dialog>
` : ''}
<!--_html_template_end_-->`;
}
