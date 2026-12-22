// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import '../controls/settings_toggle_button.js';

import type {PropertyValues} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {watchBlocker} from '../blocker.js';
import {labels} from './strings.js';
import {getHtml} from './blocker.html.js';
import {YozoraSectionElement} from './section.js';

export class SettingsYozoraBlockerElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-blocker';
  }

  override content() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      ...super.properties,
      on: {type: Boolean},
      saving: {type: Boolean},
    };
  }

  private blocker?: ReturnType<typeof watchBlocker>;
  protected accessor on: boolean|null = null;
  protected accessor saving = false;

  override disconnectedCallback() {
    this.blocker?.disconnect();
    this.blocker = undefined;
    super.disconnectedCallback();
  }

  override updated(changedProperties: PropertyValues<this>) {
    super.updated(changedProperties);
    if (this.blocker || !this.state || this.state.incognito) return;
    this.blocker = watchBlocker(this.handler, (on, saving) => {
      this.on = on;
      this.saving = saving;
    });
  }

  protected async onBlockerChange(event: CustomEvent<boolean>) {
    this.error = await this.blocker?.set(event.detail) ? '' : labels.saveError;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-blocker': SettingsYozoraBlockerElement;
  }
}

customElements.define(SettingsYozoraBlockerElement.is, SettingsYozoraBlockerElement);
