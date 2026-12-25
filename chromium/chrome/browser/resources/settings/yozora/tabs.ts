// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import 'chrome://resources/cr_elements/cr_link_row/cr_link_row.js';
import '../settings_page/settings_section.js';

import {labels} from './strings.js';
import {getHtml} from './tabs.html.js';
import {YozoraSectionElement} from './section.js';

const FRAME = 'M4 3h8a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 ' +
    '0 0 1 4 3Z';
const SIDE_ICONS = {left: FRAME + 'M6.5 3v10', right: FRAME + 'M9.5 3v10'};

export class SettingsYozoraTabsElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-tabs';
  }

  override content() {
    return getHtml.bind(this)();
  }

  protected readonly sides = ['left', 'right'] as const;
  protected readonly sideIcons = SIDE_ICONS;

  protected getSide() {
    return this.state?.sidebarRight ? 'right' : 'left';
  }

  protected async onSideChange(event: Event) {
    const {value} = event.target as HTMLInputElement;
    if (await this.save(this.handler.setSidebarRight(value === 'right'))) return;
    for (const option of this.shadowRoot.querySelectorAll<HTMLInputElement>('#sides input')) {
      option.checked = option.value === this.getSide();
    }
  }

  protected getArchiveLabel() {
    const count = this.state?.archivedCount;
    return count ? labels.archived + ' (' + count + ')' : labels.archived;
  }

  protected onArchiveClick() {
    window.open('chrome://yozora-shell/tab.html?page=library#archive');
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
