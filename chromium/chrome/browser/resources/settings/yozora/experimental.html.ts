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
<div id="notice" role="note">
  <cr-icon icon="cr:warning-filled"></cr-icon>
  <div>
    <strong>${labels.experimentalTitle}</strong>
    <div>${labels.experimentalHint}</div>
  </div>
</div>
<settings-section .pageTitle="${labels.experimental}" sole>
  <div role="group" aria-label="${labels.experimental}" aria-describedby="notice">
    ${this.state?.hasSpatialAudio !== false ? html`
      <settings-toggle-button id="spatialAudio" .label="${labels.spatialAudio}"
          .subLabel="${labels.spatialAudioHint}" .checked="${!!this.state?.spatialAudio}"
          ?disabled="${!this.state || this.state.incognito}"
          @change="${this.onSpatialAudioChange}">
      </settings-toggle-button>
      ${this.state?.spatialAudio !== this.state?.spatialAudioAtStart ? html`
        <div class="cr-row" role="status">
          <div class="flex cr-padded-text">${labels.restartHint}</div>
          <cr-button id="restart" @click="${this.onRestartClick}">${labels.restart}</cr-button>
        </div>
      ` : ''}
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
