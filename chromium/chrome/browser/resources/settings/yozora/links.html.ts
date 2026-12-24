// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {html, repeat} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {labels} from './strings.js';
import type {SettingsYozoraLinksElement} from './links.js';

export function getHtml(this: SettingsYozoraLinksElement) {
  return html`<!--_html_template_start_-->
<settings-section .pageTitle="${labels.links}">
  <settings-toggle-button id="little" .label="${labels.little}"
      .checked="${!!this.state?.littleWindows}" ?disabled="${!this.canEdit()}"
      @change="${this.onLittleChange}">
  </settings-toggle-button>
  <div class="cr-row">
    <div class="flex cr-padded-text" id="assignLabel">${labels.assign}</div>
    <cr-button id="addSite"
        ?disabled="${!this.canEdit() || !this.state?.spaces.length || this.saving}"
        aria-expanded="${this.editing}" aria-describedby="assignLabel"
        @click="${this.onEditorClick}">
      ${this.editing ? '$i18n{cancel}' : '$i18n{add}'}
    </cr-button>
  </div>
  <form class="fold" ?open="${this.canEdit() && this.editing}" ?inert="${!this.editing}"
      novalidate @submit="${this.onRouteSubmit}" @keydown="${this.onEditorKeydown}">
    <div class="folded">
      <div class="fields" ?refused="${this.refused}" @animationend="${this.onAnimationend}">
        <input id="site" placeholder="example.org" aria-label="${labels.site}"
            maxlength="2048" spellcheck="false" autocomplete="off"
            aria-invalid="${!!this.error}" aria-describedby="error"
            dir="ltr" @input="${this.onSiteInput}">
        <select class="md-select" id="space" aria-label="${labels.space}">
          ${this.state?.spaces.map(space => html`
            <option value="${space.id}" ?selected="${space.id === this.state?.spaceId}">
              ${space.icon} ${space.name}
            </option>
          `)}
        </select>
        <button type="submit" ?disabled="${this.saving}">$i18n{add}</button>
      </div>
      ${this.getMessage() && this.editing ? html`
        <div class="error" id="error" role="alert">${this.getMessage()}</div>
      ` : ''}
    </div>
  </form>
  ${repeat(this.state?.routes ?? [], rule => rule.pattern, rule => html`
    <div class="fold rule" ?open="${rule.pattern !== this.leaving}"
        ?added="${rule.pattern === this.added}" @animationend="${this.onAnimationend}">
      <div class="folded entry">
        <bdi dir="ltr">${rule.pattern}</bdi>
        <bdi class="secondary">${this.getSpaceName(rule.spaceId)}</bdi>
        <cr-icon-button iron-icon="cr:close" data-pattern="${rule.pattern}"
            title="${this.removeTitle(rule.pattern)}"
            aria-label="${this.removeTitle(rule.pattern)}"
            ?disabled="${!this.canEdit() || this.saving}"
            @click="${this.onRemoveClick}">
        </cr-icon-button>
      </div>
    </div>
  `)}
</settings-section>
<!--_html_template_end_-->`;
}
