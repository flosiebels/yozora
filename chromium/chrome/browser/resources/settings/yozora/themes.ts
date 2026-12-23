// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import '../settings_page/settings_section.js';

import type {Mode, ThemeName} from '../theme.js';
import {inSeason, MODES, nameOf, parseName, THEMES} from '../theme.js';

import {reveal, sidesOf} from './look.js';
import {YozoraSectionElement} from './section.js';
import {labels} from './strings.js';
import {getHtml} from './themes.html.js';

const MODE_ICONS = {
  light: 'M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6M8 1.5v1M8 13.5v1M1.5 8h1M13.5 8h1M3.4 ' +
      '3.4l.7.7M11.9 11.9l.7.7M3.4 12.6l.7-.7M11.9 4.1l.7-.7',
  dark: 'M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1Z',
  system: 'M2.5 3h11v7.5h-11ZM6 13.5h4',
};

const SNOWFLAKE = 'M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6 2.6l2 2 2-2M6 13.4l2-2 2 2' +
    'M2.3 7.6l2.7-.8-.7-2.7M13.7 8.4l-2.7.8.7 2.7M2.3 8.4l2.7.8-.7 2.7M13.7 7.6l-2.7-.8.7-2.7';

/** How long the page may take to follow the browser from light to dark. */
const PATIENCE = 400;

export class SettingsYozoraThemesElement extends YozoraSectionElement {
  static get is() {
    return 'settings-yozora-themes';
  }

  override content() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      ...super.properties,
      glimpse: {type: Object},
    };
  }

  /** What the pointer is over. The small window shows it before it is picked. */
  protected accessor glimpse: {mode?: Mode, theme?: ThemeName} = {};

  protected readonly modes = MODES;
  protected readonly modeIcons = MODE_ICONS;
  protected readonly snowflake = SNOWFLAKE;

  /** Those on offer today. The page can stay open into another season. */
  protected getThemes() {
    return THEMES.filter(name => inSeason(name)).map(name => ({name, ...sidesOf(name)}));
  }

  protected getCurrent() {
    return parseName(this.state?.theme ?? '');
  }

  protected getShownMode() {
    return this.glimpse.mode ?? this.getCurrent().mode;
  }

  protected getShownTheme() {
    return this.glimpse.theme ?? this.getCurrent().theme;
  }

  protected getShownSide(side: 'light'|'dark') {
    return sidesOf(this.getShownTheme())[side];
  }

  protected getNote() {
    return this.state && !this.state.canEditWorkspace ? labels.workspace : labels.themeHint;
  }

  protected halves(light: string, dark: string) {
    return `background: linear-gradient(120deg, ${light} 50%, ${dark} 50%)`;
  }

  protected onChoiceMouseenter(event: Event) {
    if (!this.state?.canEditWorkspace) return;
    const {name, value} = (event.currentTarget as Element).querySelector('input')!;
    this.glimpse = {[name]: value};
  }

  protected onLookMouseleave() {
    this.glimpse = {};
  }

  protected async onLookChange(event: Event) {
    const radio = event.target as HTMLInputElement;
    // Ask the radios for the other half. The choice before this one may still
    // be on its way.
    const picked = (name: string) =>
        this.shadowRoot.querySelector<HTMLInputElement>(`input[name=${name}]:checked`)?.value;
    const mode = (picked('mode') ?? this.getCurrent().mode) as Mode;
    const theme = (picked('theme') ?? this.getCurrent().theme) as ThemeName;
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    let done = false;
    const change = async () => {
      const followed = this.schemeFollows(scheme, mode);
      done = await this.save(this.handler.setTheme(nameOf(mode, theme)));
      if (done) await followed;
      this.glimpse = {};
      await this.updateComplete;
    };
    // The mode that is in effect already changes nothing but this section.
    const same = theme === this.getCurrent().theme && mode !== 'system' &&
        scheme.matches === (mode === 'dark');
    await (same ? change() : reveal(radio, change));
    if (done) return;
    const kept = this.getCurrent();
    for (const option of this.shadowRoot.querySelectorAll('input')) {
      option.checked = option.value === (option.name === 'mode' ? kept.mode : kept.theme);
    }
  }

  /** Resolves when the page has the colour scheme that goes with a mode. */
  private schemeFollows(scheme: MediaQueryList, mode: Mode) {
    if (mode === this.getCurrent().mode || scheme.matches === (mode === 'dark') && mode !== 'system') {
      return Promise.resolve();
    }
    return new Promise<void>(resolve => {
      const finish = () => {
        clearInterval(check);
        clearTimeout(limit);
        resolve();
      };
      const before = scheme.matches;
      // Rendering is on hold during a reveal, and no change event comes.
      const check = setInterval(() => {
        if (scheme.matches !== before) finish();
      }, 10);
      const limit = setTimeout(finish, PATIENCE);
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-themes': SettingsYozoraThemesElement;
  }
}

customElements.define(SettingsYozoraThemesElement.is, SettingsYozoraThemesElement);
