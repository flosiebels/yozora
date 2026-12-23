// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import 'chrome://resources/cr_elements/cr_icon/cr_icon.js';
import 'chrome://resources/cr_elements/icons.html.js';
import '../controls/settings_toggle_button.js';
import '../relaunch_confirmation_dialog.js';
import '../settings_page/settings_section.js';

import {RelaunchMixinLit, RestartType} from '../relaunch_mixin_lit.js';
import {getSearchManager} from '../search_settings.js';
import type {SettingsPlugin} from '../settings_main/settings_plugin.js';

import {getHtml} from './experimental.html.js';
import {YozoraSectionElement} from './section.js';

// The mixin takes no abstract class. What this one lacks, content(), is below.
const ExperimentalElementBase = RelaunchMixinLit(
    YozoraSectionElement as typeof YozoraSectionElement & (new () => YozoraSectionElement));

// Features that are still being tested. A page of its own in the menu, unlike
// the other sections, so Settings also asks it when someone searches.
export class SettingsYozoraExperimentalElement extends ExperimentalElementBase
    implements SettingsPlugin {
  static get is() {
    return 'settings-yozora-experimental';
  }

  override content() {
    return getHtml.bind(this)();
  }

  protected async onSpatialAudioChange(event: CustomEvent<boolean>) {
    const toggle = event.target as HTMLElementTagNameMap['settings-toggle-button'];
    if (!await this.save(this.handler.setSpatialAudio(event.detail))) {
      toggle.checked = !!this.state?.spatialAudio;
    }
  }

  protected onRestartClick(event: Event) {
    // The click would work the switch around the button as well.
    event.stopPropagation();
    this.performRestart(RestartType.RESTART);
  }

  async searchContents(query: string) {
    const request = await getSearchManager().search(query, this);
    return request.getSearchResult();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-experimental': SettingsYozoraExperimentalElement;
  }
}

customElements.define(SettingsYozoraExperimentalElement.is, SettingsYozoraExperimentalElement);
