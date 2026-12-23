// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import 'chrome://resources/cr_elements/cr_link_row/cr_link_row.js';
import '../controls/settings_toggle_button.js';

import {buildAgeDays, buildNote} from '../build.js';
import {buildWarning} from './strings.js';
import {getHtml} from './about.html.js';
import {YozoraSectionElement} from './section.js';

export class SettingsYozoraAboutElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-about';
  }

  override content() {
    return getHtml.bind(this)();
  }

  protected getWarning() {
    const days = buildAgeDays(this.state?.built ?? 0, Date.now());
    const warning = buildNote(days);
    return warning ? buildWarning(days, warning) : '';
  }

  protected async onUpdatesChange(event: CustomEvent<boolean>) {
    const toggle = event.target as HTMLElementTagNameMap['settings-toggle-button'];
    if (!await this.save(this.handler.setAutomaticUpdates(event.detail))) {
      toggle.checked = !!this.state?.automaticUpdates;
    }
  }

  protected onChangelogClick() {
    window.open('chrome://yozora-shell/tab.html?page=changelog');
  }

  protected onWelcomeClick() {
    window.open('chrome://yozora-shell/tab.html?page=welcome');
  }

  protected onStoreClick() {
    window.open('https://chromewebstore.google.com/category/extensions', '_blank', 'noopener');
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-about': SettingsYozoraAboutElement;
  }
}

customElements.define(SettingsYozoraAboutElement.is, SettingsYozoraAboutElement);
