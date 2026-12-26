// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import type {TemplateResult} from 'chrome://resources/lit/v3_0/lit.rollup.js';
import {CrLitElement} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {SettingsState} from '../yozora_page.mojom-webui.js';
import {SettingsHandler} from '../yozora_page.mojom-webui.js';

import {wear} from './look.js';
import {getHtml} from './section.html.js';
import {getCss} from './settings.css.js';
import {selectStyle} from './skin.js';
import {labels} from './strings.js';

// All sections in one Settings tab share one native snapshot. Read it again
// after a visit to the archive, another space or another window.
const handler = SettingsHandler.getRemote();
const sections = new Set<YozoraSectionElement>();
let state: SettingsState|undefined;
let revision = 0;
let unavailable = false;

async function refresh() {
  const request = ++revision;
  try {
    const result = await handler.getSettings();
    if (request !== revision) return;
    state = result.state;
    if (state.theme) wear(state.theme);
    unavailable = false;
  } catch {
    if (request !== revision) return;
    unavailable = true;
  }
  for (const section of sections) section.requestUpdate();
}

function refreshVisible() {
  if (!document.hidden) void refresh();
}

// Every page of Settings wears the theme, those without a section here too.
window.addEventListener('focus', refreshVisible);
document.addEventListener('visibilitychange', refreshVisible);
void refresh();
void follow();

/** Refreshes the page when settings change elsewhere, e.g. the tab layout in a menu. */
async function follow() {
  try {
    for (;;) {
      await handler.waitForChange();
      refreshVisible();
    }
  } catch {
    // The page is being closed.
  }
}

export abstract class YozoraSectionElement extends CrLitElement {
  static override get styles() {
    return [getCss(), selectStyle];
  }

  override render() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      error: {type: String},
    };
  }

  protected readonly handler = handler;
  protected accessor error = '';

  override connectedCallback() {
    super.connectedCallback();
    sections.add(this);
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    sections.delete(this);
  }

  protected get state() {
    return state;
  }

  protected getMessage() {
    return this.error || (unavailable ? labels.loadError : '');
  }

  protected async save(change: Promise<{done: boolean}>, failure = labels.saveError) {
    const {done} = await change.catch(() => ({done: false}));
    this.error = done ? '' : failure;
    await refresh();
    return done;
  }

  /** Whether the message is shown by `content` itself, next to its cause. */
  protected showsMessage() {
    return false;
  }

  protected abstract content(): TemplateResult;
}
