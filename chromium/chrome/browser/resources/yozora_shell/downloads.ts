// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {glyph} from './board_view.js';
import {text} from './language.js';
import type {DownloadedFile, DownloadsState, PageHandlerRemote, RunningDownload} from './yozora_page.mojom-webui.js';
import {DownloadsClientCallbackRouter} from './yozora_page.mojom-webui.js';

function element<K extends keyof HTMLElementTagNameMap>(
    tag: K, style = '', content = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (content) el.textContent = content;
  if (style) el.className = style;
  return el;
}

function button(style: string, run: () => void) {
  const el = element('button', style);
  el.type = 'button';
  el.onclick = run;
  return el;
}

/** The part of a name that may be shortened, and the ending that says what it is. */
export function splitName(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  return dot > 0 && name.length - dot > 1 && name.length - dot <= 10 ?
      [name.slice(0, dot), name.slice(dot)] : [name, ''];
}

/** The page of the Downloads folder. All of its text comes from the browser. */
export function showDownloads(
    handler: PageHandlerRemote, main: HTMLElement, status: (message: string) => void) {
  const column = element('div', 'own-page-column');
  const header = element('div', 'downloads-header');
  const field = element('label', 'downloads-search');
  const search = element('input');
  search.type = 'text';
  search.placeholder = text('Search');
  search.spellcheck = false;
  search.setAttribute('aria-label', text('Search downloads'));
  field.append(glyph('Search'), search);
  const folder = button('own-page-button', () => void act('folder'));
  folder.textContent = text('Open in Finder');
  header.append(element('h1', '', text('Downloads')), field, folder);
  const running = element('div', 'own-page-card downloads-running');
  running.hidden = true;
  const list = element('div');
  column.append(header, running, list);
  main.replaceChildren(column);

  let state: DownloadsState|null = null;
  let shown = '';
  // Rows outlive an update, and with them the focus and what is hovered.
  let rows = new Map<string, HTMLElement>();
  let active = new Map<string, HTMLElement>();

  async function act(action: string, id = '', problem = text('That is not there any more')) {
    const {done} = await handler.actOnDownload(action, id);
    if (!done) status(problem);
  }

  function action(icon: string, label: string, run: () => void) {
    const el = button('downloads-act', run);
    el.title = label;
    el.setAttribute('aria-label', label);
    el.append(glyph(icon));
    return el;
  }

  function row(file: DownloadedFile|RunningDownload, open: HTMLElement, actions: HTMLElement[]) {
    const el = element('div', 'downloads-row');
    const icon = element('img', 'downloads-icon');
    icon.alt = '';
    icon.draggable = false;
    icon.loading = 'lazy';
    icon.onerror = () => {
      const plain = glyph('File');
      plain.classList.add('downloads-icon');
      icon.replaceWith(plain);
    };
    icon.src = file.icon;
    const copy = element('span', 'downloads-copy');
    const name = element('span', 'downloads-name');
    const [stem, ending] = splitName(file.name);
    name.append(element('span', '', stem), element('span', '', ending));
    copy.append(name);
    open.title = file.name;
    open.append(icon, copy);
    const end = element('div', 'downloads-end');
    const acts = element('div', 'downloads-acts');
    acts.append(...actions);
    end.append(element('span', 'downloads-when'), acts);
    el.append(open, element('span', 'downloads-size'), end);
    return el;
  }

  function finished(file: DownloadedFile) {
    const el = row(file, button('downloads-open', () => void act('open', file.name)), [
      action('Folder', text('Show in Finder'), () => void act('show', file.name)),
      action('Trash2', text('Move to Trash'), () => void act('trash', file.name,
          text('This could not be moved to the Trash'))),
    ]);
    el.querySelector('.downloads-size')!.textContent = file.size;
    el.querySelector('.downloads-when')!.textContent = file.when;
    return el;
  }

  function showRunning(files: RunningDownload[]) {
    const next = new Map<string, HTMLElement>();
    for (const file of files) {
      const key = file.id + file.name + file.blocked;
      let el = active.get(key);
      if (!el) {
        // Nothing opens before all of it is there.
        const open = file.blocked ?
            button('downloads-open', () => handler.openDestination('blocked-downloads')) :
            element('div', 'downloads-open');
        el = row(file, open, [
          action('X', text('Cancel download'), () => void act('cancel', file.id)),
        ]);
        if (!file.blocked) {
          const bar = element('span', 'downloads-bar');
          bar.setAttribute('role', 'progressbar');
          bar.setAttribute('aria-label', file.name);
          bar.append(element('span'));
          el.querySelector('.downloads-copy')!.append(bar);
        }
      }
      const bar = el.querySelector<HTMLElement>('.downloads-bar');
      if (bar) {
        const percent = Math.round(file.progress * 100);
        bar.hidden = file.progress < 0;
        bar.setAttribute('aria-valuenow', String(percent));
        (bar.firstElementChild as HTMLElement).style.width = percent + '%';
      }
      el.querySelector('.downloads-size')!.textContent = file.note;
      next.set(key, el);
    }
    if ([...next.keys()].join('\n') !== [...active.keys()].join('\n')) {
      running.replaceChildren(...next.values());
    }
    active = next;
    running.hidden = !next.size;
  }

  function empty(note: string) {
    return element('p', 'archive-empty', note);
  }

  function update() {
    if (!state) return;
    const words = search.value.trim().toLocaleLowerCase();
    const matches = (file: {name: string}) =>
        file.name.normalize().toLocaleLowerCase().includes(words.normalize());
    const found = state.running.filter(matches);
    showRunning(found);
    const files = state.files.filter(matches);
    const now = JSON.stringify([state.allowed, files, !!words, !!found.length]);
    if (now === shown) return;
    shown = now;
    if (!state.allowed) {
      const allow = button('own-page-button', () => void act('access'));
      allow.textContent = text('Allow in System Settings');
      const note = element('div', 'downloads-unseen');
      note.append(element('p', '', text('Yozora can’t see your Downloads folder.')), allow);
      list.replaceChildren(note);
      return;
    }
    if (!files.length) {
      list.replaceChildren(...(found.length ? [] : [empty(words ? text('Nothing found.') : text('No downloads.'))]));
      return;
    }
    const focused = document.activeElement;
    const next = new Map<string, HTMLElement>();
    const sections: HTMLElement[] = [];
    let group: string|undefined;
    let card = element('div');
    for (const file of files) {
      if (group !== file.group) {
        group = file.group;
        card = element('div', 'own-page-card');
        const section = element('section');
        section.append(element('h2', '', group), card);
        sections.push(section);
      }
      const key = JSON.stringify(file);
      const el = rows.get(key) ?? finished(file);
      next.set(key, el);
      card.append(el);
    }
    rows = next;
    list.replaceChildren(...sections);
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({preventScroll: true});
  }

  search.oninput = update;
  search.onkeydown = event => {
    if (event.key !== 'Escape' || !search.value) return;
    search.value = '';
    update();
  };
  const client = new DownloadsClientCallbackRouter();
  client.update.addListener((value: DownloadsState) => {
    state = value;
    update();
  });
  handler.watchDownloads(client.$.bindNewPipeAndPassRemote());
  // Yesterday begins without a change to the folder, and macOS does not say
  // that access to it was given.
  window.addEventListener('focus', () => handler.refreshDownloads());
}
