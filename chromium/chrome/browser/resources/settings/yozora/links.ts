// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import 'chrome://resources/cr_elements/cr_icon_button/cr_icon_button.js';
import '../controls/settings_toggle_button.js';
import '../settings_page/settings_section.js';

import {loadTimeData} from '../i18n_setup.js';
import {labels} from './strings.js';
import {getHtml} from './links.html.js';
import {YozoraSectionElement} from './section.js';

export class SettingsYozoraLinksElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-links';
  }

  override content() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      ...super.properties,
      editing: {type: Boolean},
      saving: {type: Boolean},
    };
  }

  protected accessor editing = false;
  protected accessor saving = false;

  protected canEdit() {
    return !!this.state?.canEditWorkspace;
  }

  protected getSpaceName(id: string) {
    const space = this.state?.spaces.find(item => item.id === id);
    return space ? space.icon + ' ' + space.name : labels.missingSpace;
  }

  protected removeTitle(pattern: string) {
    return loadTimeData.getString('remove') + ' ' + pattern;
  }

  protected async onLittleChange(event: CustomEvent<boolean>) {
    const toggle = event.target as HTMLElementTagNameMap['settings-toggle-button'];
    if (!await this.save(this.handler.setLittleWindows(event.detail))) {
      toggle.checked = !!this.state?.littleWindows;
    }
  }

  protected onSiteInput() {
    if (!this.error) return;
    this.error = '';
  }

  protected async onEditorClick() {
    this.editing = !this.editing;
    this.error = '';
    await this.updateComplete;
    this.shadowRoot.querySelector<HTMLElement>(
        this.editing ? '#site' : '#addSite')?.focus();
    this.shadowRoot.querySelector('form')?.scrollIntoView({block: 'nearest'});
  }

  protected onEditorKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !this.saving) {
      event.preventDefault();
      event.stopPropagation();
      void this.onEditorClick();
    }
  }

  protected async onRouteSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (this.saving) return;
    const site = this.shadowRoot.querySelector<HTMLInputElement>('#site')!;
    const space = this.shadowRoot.querySelector<HTMLSelectElement>('#space')!;
    this.saving = true;
    const done = await this.save(
        this.handler.setRoute(site.value.trim(), space.value),
        (this.state?.routes.length ?? 0) >= 200 ? labels.full : labels.invalidSite);
    this.saving = false;
    if (done) {
      await this.onEditorClick();
    } else {
      site.focus();
      this.shadowRoot.querySelector('#error')?.scrollIntoView({block: 'nearest'});
    }
  }

  protected async onRemoveClick(event: Event) {
    if (this.saving) return;
    const button = event.currentTarget as HTMLElement;
    this.saving = true;
    const done = await this.save(this.handler.setRoute(button.dataset['pattern']!, ''));
    this.saving = false;
    await this.updateComplete;
    if (done) this.shadowRoot.querySelector<HTMLElement>('#addSite')?.focus();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-links': SettingsYozoraLinksElement;
  }
}

customElements.define(SettingsYozoraLinksElement.is, SettingsYozoraLinksElement);
