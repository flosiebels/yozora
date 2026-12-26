// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {showBoards} from './boards.js';
import {watchBlocker} from './blocker.js';
import {releasesFor} from './changelog.js';
import {element} from './element.js';
import {counted, language, localize, text} from './language.js';
import {showLibrary} from './library.js';
import {applyTheme} from './theme.js';
import type {BookmarkEntry, PageState} from './yozora_page.mojom-webui.js';
import {PageHandler, SettingsHandler} from './yozora_page.mojom-webui.js';

const handler = PageHandler.getRemote();
const main = document.querySelector<HTMLElement>('#page')!;
const titles = new Map([
  ['changelog', text('What’s New')], ['downloads', text('Downloads')],
  ['library', text('Library')], ['welcome', text('Welcome')],
  ['whiteboards', text('Whiteboards')],
]);
const page = new URLSearchParams(location.search).get('page') || '';

function template(id: string) {
  const source = document.querySelector<HTMLTemplateElement>('#' + id)!;
  const copy = source.content.firstElementChild!.cloneNode(true) as HTMLElement;
  localize(copy);
  return copy;
}

function item(key: string) {
  return main.querySelector<HTMLElement>('[data-item="' + key + '"]')!;
}

function about(key: string) {
  return item(key).querySelector<HTMLElement>('.own-page-row-text span')!;
}

function button(key: string) {
  return item(key).querySelector('button')!;
}

function control(label: string, run: () => void) {
  const el = element('button', 'own-page-button', label);
  el.type = 'button';
  el.addEventListener('click', run);
  return el;
}

let expiry = 0;
function status(message: string) {
  const toast = document.querySelector<HTMLElement>('#status')!;
  toast.textContent = message;
  window.clearTimeout(expiry);
  expiry = window.setTimeout(() => toast.textContent = '', 4000);
}

function toggle(key: string, on: boolean, apply: (on: boolean) => void) {
  const el = button(key);
  const label = about(key);
  const original = label.textContent;
  function show() {
    el.setAttribute('aria-checked', String(on));
    if (key === 'suggestions') {
      label.textContent = on ?
          text('What you type in the command bar is sent to your search engine as you type it, so that it can suggest searches.') :
          original;
    }
  }
  show();
  el.onclick = () => {
    on = !on;
    apply(on);
    show();
  };
}

async function welcome(state: PageState) {
  const settings = SettingsHandler.getRemote();
  const {state: prefs} = await settings.getSettings();
  if (state.incognito) {
    for (const key of ['suggestions', 'updates', 'blocker', 'pin']) {
      button(key).remove();
    }
  } else {
    toggle('suggestions', state.searchSuggestions, on => handler.setSearchSuggestions(on));
    if (prefs.updates) {
      toggle('updates', prefs.automaticUpdates, on => void settings.setAutomaticUpdates(on));
    }
    const el = button('blocker');
    const description = about('blocker');
    const original = description.textContent;
    el.disabled = true;
    const blocker = watchBlocker(settings, (on, saving) => {
      el.disabled = on === null || saving;
      if (on !== null) el.setAttribute('aria-checked', String(on));
      description.textContent = original + (on === null ?
          ' ' + text('The blocker is still starting. Try again in a moment.') : '');
    });
    el.onclick = async () => {
      if (!await blocker.set(el.getAttribute('aria-checked') !== 'true')) {
        status(text('Could not update the block list setting. Try again in a moment.'));
      }
    };
    button('pin').onclick = () => void chooseBookmarks();
  }
  if (!prefs.updates) {
    about('updates').textContent =
        text('Never. This build of Yozora does not update itself and looks nowhere for a newer one. ' +
                 'It knows how old it is, and says so when it is time for a newer one.');
    button('updates')?.remove();
  }
  button('import').onclick = () => handler.openDestination('import');
  button('settings').onclick = () => handler.openDestination('settings');
  const refresh = async () => {
    const [{isDefault}, {state: {tabLayout}}] =
        await Promise.all([handler.isDefaultBrowser(), settings.getSettings()]);
    main.querySelector<HTMLElement>('[data-sidebar]')!.hidden = tabLayout !== 'vertical';
    const row = item('default');
    about('default').textContent = isDefault ?
        text('Yozora is your default browser. Links from other apps open here.') :
        text('Links you press in other apps open in your default browser. macOS asks before it changes that.');
    row.querySelector('button')?.remove();
    if (!isDefault && !state.incognito) {
      row.append(control(text('Make Default…'), () => handler.setAsDefaultBrowser()));
    }
  };
  window.addEventListener('focus', refresh);
  await refresh();
}

function changelog(version: string) {
  const column = element('div', 'own-page-column');
  column.append(element('h1', '', titles.get('changelog')));
  for (const release of releasesFor(version)) {
    const heading = element('h2', 'changelog-version', 'Yozora ' + release.version);
    // The hour keeps it from being read as UTC, and so as the day before.
    heading.append(element('span', '', !release.date ? text('Not released yet') :
        new Date(release.date + 'T12:00').toLocaleDateString(language, {dateStyle: 'long'})));
    const list = element('ul', 'changelog-changes');
    list.append(...release.changes.map(change => element('li', '', change)));
    column.append(heading, list);
  }
  main.replaceChildren(column);
}

function pages(count: number) {
  return counted(count, '{count} page', '{count} pages');
}

async function chooseBookmarks() {
  const trigger = button('pin');
  trigger.disabled = true;
  const {entries} = await handler.getBookmarksBar();
  const panel = element('div', 'welcome-bar');
  const list = element('ul');
  const actions = element('div', 'welcome-bar-buttons');
  const chosen = new Set<number>();
  const summary = about('pin');
  function close() {
    panel.remove();
    trigger.disabled = false;
    trigger.hidden = false;
  }
  function report(n: number) {
    summary.textContent = n ?
        counted(n, '{count} page is pinned in this space now. Each gets its page when you go to it.',
                '{count} pages are pinned in this space now. Each gets its page when you go to it.') :
        text('There is nothing on the bookmarks bar that is not pinned here already. Import first, if your bookmarks are in another browser.');
    close();
  }
  const apply = control(text('Pin'), async () => {
    apply.disabled = true;
    const {count} = await handler.pinBookmarks([...chosen]);
    report(count);
  });
  const note = element('span', 'welcome-bar-note', text('60 at most in one go.'));
  const size = (entry: BookmarkEntry): number => entry.url ? 1 :
      entry.children.reduce((sum, child) => sum + size(child), 0);
  function update() {
    const n = Math.min(60, [...chosen].reduce((sum, i) => sum + size(entries[i]!), 0));
    apply.disabled = n === 0;
    apply.textContent = !n ? text('Nothing to pin') :
        counted(n, 'Pin {count} page', 'Pin {count} pages');
    note.hidden = n < 60;
  }
  function choice(label: string, ids: number[], checked: boolean) {
    const count = ids.reduce((sum, i) => sum + size(entries[i]!), 0);
    if (!count) return;
    const li = element('li');
    const row = element('label');
    const check = element('input');
    check.type = 'checkbox';
    check.checked = checked;
    const set = () => {
      for (const i of ids) {
        if (check.checked) chosen.add(i);
        else chosen.delete(i);
      }
      update();
    };
    check.onchange = set;
    set();
    row.append(check, label, element('span', 'welcome-bar-count',
        pages(count)));
    li.append(row);
    list.append(li);
  }
  choice(text('The pages on the bar itself'), entries.flatMap((e, i) => e.url ? [i] : []), true);
  entries.forEach((entry, i) => {
    if (!entry.url) choice(entry.title, [i], false);
  });
  if (!list.childElementCount) {
    report(0);
    return;
  }
  actions.append(apply, control(text('Not now'), close), note);
  panel.append(element('p', '',
    text('This is on the bookmarks bar. Tick what is to be pinned. An import puts everything it brought onto the bar, most of it into a folder of its own, which can be large.')),
    list, actions);
  trigger.hidden = true;
  item('pin').after(panel);
}

async function start() {
  const {state} = await handler.getPageState();
  // Redirect the URLs of the former Downloads and Archive pages, which
  // bookmarks and pinned tabs may still have. Private windows only get the
  // downloads.
  const moved = state.incognito ? {library: 'downloads', archive: 'downloads'}[page] :
      {downloads: 'library#downloads', archive: 'library#archive'}[page];
  if (moved) {
    location.replace('?page=' + moved);
    return;
  }
  const title = titles.get(page);
  // Replace old settings bookmarks in place, except in private tabs where
  // Chromium needs to choose a regular window for Settings.
  if (!title && !state.incognito) {
    location.replace('chrome://settings/');
    return;
  }
  document.title = title ?? text('Settings');
  applyTheme(state.theme, state.accent);
  // Another theme may have been chosen since, which also switches the scheme.
  const refresh = async () => {
    const {state} = await handler.getPageState();
    applyTheme(state.theme, state.accent);
  };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  if (!title) {
    const column = element('div', 'own-page-column');
    const open = element('button', 'own-page-button',
        text('Open Settings in a regular window'));
    open.onclick = () => handler.openDestination('settings');
    column.append(element('h1', '', document.title), open);
    main.replaceChildren(column);
  } else if (page === 'whiteboards') {
    if (state.incognito) {
      const column = element('div', 'own-page-column');
      column.append(element('h1', '', document.title), element('p', 'own-page-foot',
          text('A private window keeps nothing, and so has no whiteboards.')));
      main.replaceChildren(column);
      return;
    }
    await showBoards(handler, state.profile, main, status);
  } else if (page === 'library' || page === 'downloads') {
    await showLibrary(handler, state, main, status);
  } else if (page === 'changelog') {
    changelog(state.version);
  } else {
    main.replaceChildren(template(page));
    await welcome(state);
  }
}

start().catch(error => {
  status(text('Page unavailable. Reload this tab in a regular Yozora window.'));
  console.error(error);
});
