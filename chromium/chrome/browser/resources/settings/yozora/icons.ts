// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import '../settings_page/settings_section.js';

import {getHtml} from './icons.html.js';
import {YozoraSectionElement} from './section.js';

export class SettingsYozoraIconsElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-icons';
  }

  override content() {
    return getHtml.bind(this)();
  }

  // Same order as the Dock icon sprite used by the browser.
  protected readonly icons = ['Sunset', 'Vermilion', 'Ember', 'Aurora', 'Violet', 'Ink'];

  static override get properties() {
    return {
      ...super.properties,
      jumping: {type: String},
    };
  }

  /** The icon that was just picked. It jumps as it does in the Dock. */
  protected accessor jumping = '';

  // Without this it would jump again whenever the page is shown.
  protected onAnimationend() {
    this.jumping = '';
  }

  /** Where the dot under the icon in use stands, counted in icons. */
  protected getPlace() {
    return Math.max(0, this.icons.findIndex(name => name.toLowerCase() === this.state?.appIcon));
  }

  protected async onIconChange(event: Event) {
    const radio = event.target as HTMLInputElement;
    if (await this.save(this.handler.setAppIcon(radio.value))) {
      this.jumping = radio.value;
    } else {
      for (const option of this.shadowRoot.querySelectorAll('input')) {
        option.checked = option.value === this.state?.appIcon;
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-icons': SettingsYozoraIconsElement;
  }
}

customElements.define(SettingsYozoraIconsElement.is, SettingsYozoraIconsElement);
