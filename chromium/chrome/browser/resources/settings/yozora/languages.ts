// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import 'chrome://resources/cr_elements/cr_icon_button/cr_icon_button.js';
import 'chrome://resources/cr_elements/icons.html.js';
import '../controls/settings_toggle_button.js';
import '../relaunch_confirmation_dialog.js';
import '../settings_page/settings_section.js';

import {convertLanguageCodeForChrome, convertLanguageCodeForTranslate} from '../languages_page/languages_util.js';
import {RelaunchMixinLit, RestartType} from '../relaunch_mixin_lit.js';

import {getHtml} from './languages.html.js';
import {YozoraSectionElement} from './section.js';
import {labels} from './strings.js';

type Language = chrome.languageSettingsPrivate.Language;

const BLOCKED = 'translate_blocked_languages';

/**
 * The one code for a language that translation does not tell apart further.
 * The preference may have it in another form, such as no for nb or iw for he.
 */
const plain = (code: string) =>
    convertLanguageCodeForChrome(convertLanguageCodeForTranslate(code));

/** The own language, if it was already on the list when it was chosen. */
const LISTED = 'yozora-listed-language';

const LanguagesElementBase = RelaunchMixinLit(
    YozoraSectionElement as typeof YozoraSectionElement & (new () => YozoraSectionElement));

export class SettingsYozoraLanguagesElement extends LanguagesElementBase {
  static get is() {
    return 'settings-yozora-languages';
  }

  override content() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      ...super.properties,
      languages: {type: Array},
      blocked: {type: Array},
    };
  }

  protected accessor languages: Language[] = [];
  /** Plain codes of the languages whose pages are left alone, the own one included. */
  protected accessor blocked: string[] = [];

  private readonly onPrefsChanged = (prefs: chrome.settingsPrivate.PrefObject[]) => {
    const blocked = prefs.find(({key}) => key === BLOCKED);
    if (blocked) this.blocked = blocked.value.map(plain);
  };

  override async connectedCallback() {
    super.connectedCallback();
    // Settings may be open in another tab as well.
    chrome.settingsPrivate.onPrefsChanged.addListener(this.onPrefsChanged);
    const languages = await chrome.languageSettingsPrivate.getLanguageList();
    const byName = new Intl.Collator(document.documentElement.lang);
    this.languages = languages.sort((a, b) => byName.compare(this.nameOf(a), this.nameOf(b)));
    await this.readBlocked();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    chrome.settingsPrivate.onPrefsChanged.removeListener(this.onPrefsChanged);
  }

  /** By its own name first, for whoever can read no other. */
  protected nameOf({displayName, nativeDisplayName}: Language) {
    return displayName === nativeDisplayName ? displayName :
                                               `${nativeDisplayName} – ${displayName}`;
  }

  protected find(code: string|undefined) {
    return this.languages.find(language => language.code === code);
  }

  protected getMenuLanguages() {
    return this.languages.filter(({code}) => this.state?.languages.includes(code));
  }

  private get own() {
    return plain(this.state?.language ?? '');
  }

  protected canChoose() {
    return !!this.languages.length && !!this.state && !this.state.incognito;
  }

  protected needsRestart() {
    return !!this.languages.length && this.state?.language !== this.state?.languageAtStart;
  }

  protected getOwnName() {
    const language = this.find(this.state?.language);
    return language ? this.nameOf(language) : '';
  }

  protected getListed() {
    return this.blocked.filter(code => code !== this.own)
        .map(code => this.find(code))
        .filter(language => !!language);
  }

  /** Translation tells languages apart, but not their regional variants. */
  protected getAddable() {
    return this.languages.filter(
        ({code}) => plain(code) === code && code !== this.own && !this.blocked.includes(code));
  }

  private async readBlocked() {
    this.blocked = (await chrome.settingsPrivate.getPref(BLOCKED)).value.map(plain);
  }

  private async setBlocked(code: string, on: boolean) {
    chrome.languageSettingsPrivate.setEnableTranslationForLanguage(code, !on);
    await this.readBlocked();
  }

  protected async onLanguageChange(event: Event) {
    const select = event.target as HTMLSelectElement;
    const before = this.own;
    if (!await this.save(this.handler.setLanguage(select.value))) {
      select.value = this.state?.language ?? '';
      return;
    }
    const own = this.own;
    if (own === before) return;
    const listed = localStorage.getItem(LISTED) === before;
    localStorage.setItem(LISTED, this.blocked.includes(own) ? own : '');
    await this.setBlocked(own, true);
    if (!listed) await this.setBlocked(before, false);
  }

  protected async onAddChange(event: Event) {
    const select = event.target as HTMLSelectElement;
    const code = select.value;
    select.value = '';
    await this.setBlocked(code, true);
  }

  protected async onRemoveClick(event: Event) {
    await this.setBlocked((event.currentTarget as HTMLElement).dataset['code']!, false);
    await this.updateComplete;
    this.shadowRoot.querySelector<HTMLElement>('#addLanguage')?.focus();
  }

  protected getRestartHint() {
    const language = this.find(this.state?.language);
    return labels.switchTo(language?.nativeDisplayName ?? '');
  }

  protected onRestartClick() {
    this.performRestart(RestartType.RESTART);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'settings-yozora-languages': SettingsYozoraLanguagesElement;
  }
}

customElements.define(SettingsYozoraLanguagesElement.is, SettingsYozoraLanguagesElement);
