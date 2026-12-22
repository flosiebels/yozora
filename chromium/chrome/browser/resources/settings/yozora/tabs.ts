// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import 'chrome://resources/cr_elements/cr_link_row/cr_link_row.js';
import '../controls/settings_toggle_button.js';
import '../settings_page/settings_section.js';

import {labels} from './strings.js';
import {getHtml} from './tabs.html.js';
import {YozoraSectionElement} from './section.js';

export class SettingsYozoraTabsElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-tabs';
  }

  override content() {
    return getHtml.bind(this)();
  }

  protected getArchiveLabel() {
    const count = this.state?.archivedCount;
    return count ? labels.archived + ' (' + count + ')' : labels.archived;
  }

  protected onArchiveClick() {
    window.open('chrome://yozora-shell/tab.html?page=archive');
  }

  protected async onHoursChange(event: Event) {
    const select = event.target as HTMLSelectElement;
    if (!await this.save(this.handler.setArchiveHours(Number(select.value)))) {
      select.value = String(this.state?.archiveHours ?? 0);
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-tabs': SettingsYozoraTabsElement;
  }
}

customElements.define(SettingsYozoraTabsElement.is, SettingsYozoraTabsElement);
