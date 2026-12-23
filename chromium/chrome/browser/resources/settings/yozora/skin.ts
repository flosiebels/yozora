// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * How Chromium's shared controls look in Settings. Other pages use the same
 * elements, so their style sheets stay as they are and Settings adds these
 * when it starts, before any of the elements exists.
 */

import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import 'chrome://resources/cr_elements/cr_link_row/cr_link_row.js';
import 'chrome://resources/cr_elements/cr_radio_button/cr_radio_button.js';
import 'chrome://resources/cr_elements/cr_toggle/cr_toggle.js';
import 'chrome://resources/cr_elements/cr_toolbar/cr_toolbar.js';
import 'chrome://resources/cr_elements/cr_toolbar/cr_toolbar_search_field.js';
import 'chrome://resources/cr_elements/cr_view_manager/cr_view_manager.js';
import '../controls/collapse_radio_button.js';
import '../controls/controlled_radio_button.js';
import '../controls/settings_dropdown_menu.js';
import '../controls/settings_toggle_button.js';

import type {CSSResultGroup} from 'chrome://resources/lit/v3_0/lit.rollup.js';
import {css} from 'chrome://resources/lit/v3_0/lit.rollup.js';

const still = css`
  @media (prefers-reduced-motion: reduce) {
    *, *::before {
      animation: none !important;
      transition: none !important;
    }

    :host {
      transition: none !important;
    }
  }
`;

/**
 * A page that opens is simply there. Its switches must not slide while their
 * values come in, so nothing in them moves before the next press or key.
 */
export function settle() {
  const root = document.documentElement.style;
  root.setProperty('--yozora-pace', '0');
  // A collapse waits for the end of its transition, so it needs to have one.
  root.setProperty('--iron-collapse-transition-duration', '1ms');
}

function wake() {
  const root = document.documentElement.style;
  root.removeProperty('--yozora-pace');
  root.removeProperty('--iron-collapse-transition-duration');
}

window.addEventListener('pointerdown', wake, true);
window.addEventListener('keydown', wake, true);
settle();

function dress(names: string[], style: CSSResultGroup) {
  for (const name of names) {
    const element = customElements.get(name) as unknown as {elementStyles: CSSResultGroup[]};
    element.elementStyles.push(style, still);
  }
}

// The knob stretches while the switch, or the row around it, is held down.
dress(['cr-toggle'], css`
  #bar#bar {
    background-color: transparent;
    border: 1.5px solid var(--yozora-off);
    border-radius: 11px;
    height: 22px;
    transition: background-color calc(var(--yozora-pace, 1) * .2s), border-color calc(var(--yozora-pace, 1) * .2s);
    width: 38px;
  }

  :host([checked]) #bar#bar {
    background-color: var(--yozora-accent);
    border-color: var(--yozora-accent);
  }

  #knob#knob {
    background-color: var(--yozora-off);
    border-radius: 7px;
    height: 14px;
    inset-inline: 4px auto;
    top: 4px;
    transform: none;
    transition: inset-inline-start calc(var(--yozora-pace, 1) * .32s) var(--yozora-spring),
        width calc(var(--yozora-pace, 1) * .2s) var(--yozora-ease), background-color calc(var(--yozora-pace, 1) * .2s);
    width: var(--yozora-knob, 14px);
  }

  :host([checked]) #knob#knob {
    background-color: var(--yozora-on-accent);
    inset-inline-start: calc(34px - var(--yozora-knob, 14px));
  }

  :host(:active) {
    --yozora-knob: 19px;
  }

  :host([disabled]) {
    opacity: .45;
  }

  #knob#knob::before,
  #ink {
    display: none;
  }

  @media (forced-colors: active) {
    :host([checked]) #bar#bar {
      background-color: Highlight;
    }
  }
`);

dress(['cr-button'], css`
  :host {
    --cr-button-background-color: var(--yozora-fill);
    --cr-button-border: none;
    --cr-button-text-color: var(--yozora-accent);
    --cr-button-disabled-background-color: var(--yozora-fill);
    --cr-button-disabled-border: none;
    border-radius: 8px;
    font-size: 13px;
    padding: 6px 14px;
    transition: scale .15s;
  }

  :host(.action-button) {
    --cr-button-background-color: var(--yozora-accent);
    --cr-button-text-color: var(--yozora-on-accent);
  }

  :host(:active) {
    scale: .95;
  }

  #ink {
    display: none;
  }

  @media (forced-colors: active) {
    :host {
      border: 1px solid ButtonText;
    }
  }
`);

dress(['cr-link-row'], css`
  :host {
    line-height: 20px;
  }

  :host(:not([no-hover], [effectively-disabled_]):is(:hover, :active)) {
    background-color: var(--yozora-row, var(--cr-hover-background-color));
  }

  #subLabel {
    font-size: 13px;
    line-height: 19px;
    text-wrap: pretty;
  }

  #icon {
    transition: translate .3s var(--yozora-ease);
  }

  :host(:hover) #icon {
    translate: 3px 0;
  }

  :host-context([dir=rtl]):host(:hover) #icon {
    translate: -3px 0;
  }

  :host([external]:hover) #icon {
    translate: 2px -2px;
  }
`);

dress(['settings-toggle-button'], css`
  :host {
    line-height: 20px;
  }

  :host(:not([no-hover], [effectively-disabled_]):is(:hover, :active)) {
    background-color: var(--yozora-row, var(--cr-hover-background-color));
  }

  :host(:active) {
    --yozora-knob: 19px;
  }

  #labelWrapper .cr-secondary-text,
  #sub-label,
  #sub-label-text,
  #sub-label-text-with-link {
    font-size: 13px;
    line-height: 19px;
    text-wrap: pretty;
  }
`);

dress(['cr-radio-button', 'controlled-radio-button', 'settings-collapse-radio-button'], css`
  :host {
    --cr-radio-button-checked-color: var(--yozora-accent);
    --cr-radio-button-unchecked-color: var(--yozora-off);
    --cr-radio-button-size: 18px;
  }

  .disc-border {
    border-width: 1.5px;
    transition: border-color calc(var(--yozora-pace, 1) * .2s);
  }

  .disc.disc {
    background-color: var(--cr-radio-button-checked-color);
    transition: transform calc(var(--yozora-pace, 1) * .3s) var(--yozora-pop);
  }

  :host([checked]) .disc.disc {
    transform: scale(.556);
  }

  #button:hover:not(:focus-visible) #overlay {
    display: none;
  }

  cr-ripple,
  #ink {
    display: none;
  }
`);

export const selectStyle: CSSResultGroup = css`
  .md-select.md-select {
    --md-select-option-bg-color: light-dark(#fff, #2b2c30);
    --md-select-side-padding: 12px;
    background-color: var(--yozora-fill);
    border: 0;
    font-size: 13px;
    height: 32px;
    width: var(--md-select-width, auto);
  }

  .md-select.md-select[disabled] {
    opacity: .5;
  }

  .md-select.md-select:focus:not(:focus-visible) {
    outline: none;
  }

  @media (forced-colors: active) {
    .md-select.md-select {
      border: 1px solid ButtonText;
    }
  }
`;

dress(['settings-dropdown-menu'], selectStyle);

// Pages take up their own space, so that the margin below them counts.
dress(['cr-view-manager'], css`
  :host ::slotted([slot=view]:not(.closing)) {
    position: static;
  }
`);

// While there is room, the field sits at the end of the row the page's title
// is in. See settings_ui.css for that row.
dress(['cr-toolbar'], css`
  :host {
    background: none;
    color: var(--cr-primary-text-color);
  }

  :host(:not([narrow])) {
    align-items: start;
    height: 96px;
  }

  :host(:not([narrow])) #leftContent {
    flex: none;
    width: var(--settings-menu-width);
  }

  :host(:not([narrow])) #leftSpacer {
    box-sizing: border-box;
    height: 64px;
    padding: 14px 27px 20px;
    width: 100%;
  }

  h1 {
    font-size: 20px;
    letter-spacing: 0;
    line-height: 28px;
    margin-inline-start: 0;
  }

  :host(:not([narrow])) h1 {
    font-size: 22px;
    line-height: 30px;
  }

  :host(:not([narrow])) #centeredContent {
    box-sizing: border-box;
    flex: 0 1 calc(var(--cr-centered-card-max-width) + 2 * var(--settings-main-padding));
    justify-content: end;
    margin-inline: auto;
    padding: 30px var(--settings-main-padding);
  }

  :host(:not([narrow])) #rightContent {
    display: none;
  }
`);

dress(['cr-toolbar-search-field'], css`
  :host(:not([narrow])) {
    background: none;
    border-radius: 10px;
    transition: width .4s var(--yozora-spring);
    width: 220px;
  }

  :host(:not([narrow]):focus-within) {
    outline: none;
    width: 300px;
  }

  :host(:not([narrow])) #background,
  :host([narrow][showing-search]) #searchTerm {
    background: var(--yozora-fill);
  }

  :host([narrow][showing-search]) #searchTerm {
    border-radius: 8px;
    margin-inline-end: 8px;
    padding: 4px 10px;
  }

  :host(:hover:not([narrow])) #stateBackground {
    background: none;
  }

  #prompt,
  input {
    font-size: 13px;
    font-weight: 400;
  }

  input {
    color: inherit;
  }
`);
