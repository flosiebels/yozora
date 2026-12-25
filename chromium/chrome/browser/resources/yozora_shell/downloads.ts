// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {glyph} from './board_view.js';
import {button, element, keeper} from './element.js';
import {percent, text} from './language.js';
import type {DownloadedFile, PageHandlerRemote, RunningDownload} from './yozora_page.mojom-webui.js';

/**
 * Suffix of a file-icon/ URL that requests a thumbnail. See yozora_pictures.h.
 */
const PICTURE = '&picture';

/** The part of a name that may be shortened, and the ending that says what it is. */
export function splitName(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  return dot > 0 && name.length - dot > 1 && name.length - dot <= 10 ?
      [name.slice(0, dot), name.slice(dot)] : [name, ''];
}

/**
 * Builds the rows of the download list. All text in them comes from the
 * browser.
 */
export function downloadRows(handler: PageHandlerRemote, status: (message: string) => void) {
  const keep = keeper();

  async function act(action: string, id = '') {
    const {done} = await handler.actOnDownload(action, id);
    if (!done) status(text('That is not there any more'));
  }

  function action(icon: string, label: string, run: () => void) {
    const el = button('downloads-act', run);
    el.title = label;
    el.setAttribute('aria-label', label);
    el.append(glyph(icon));
    return el;
  }

  function row(file: DownloadedFile|RunningDownload, open: HTMLElement, when: string, actions: HTMLElement[]) {
    const el = element('div', 'downloads-row');
    const icon = element('img', 'downloads-icon');
    icon.alt = '';
    icon.draggable = false;
    icon.loading = 'lazy';
    icon.onerror = () => {
      // No thumbnail could be made: use the Finder icon.
      if (icon.src.endsWith(PICTURE)) {
        icon.src = icon.src.slice(0, -PICTURE.length);
        return;
      }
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
    const missing = 'missing' in file && file.missing;
    el.toggleAttribute('data-missing', missing);
    open.title = missing ? text('That is not there any more') : file.name;
    open.append(icon, copy);
    const end = element('div', 'downloads-end');
    const acts = element('div', 'downloads-acts');
    acts.append(...actions);
    end.append(element('span', 'downloads-when', when), acts);
    el.append(open, element('span', 'downloads-size', 'size' in file ? file.size : file.note), end);
    return el;
  }

  function finished(file: DownloadedFile, when = file.when) {
    return keep('file ' + file.id, JSON.stringify([file, when]), () =>
        row(file, button('downloads-open', () => void act('open', file.id)), when, [
          ...(file.missing ? [] : [action('Folder', text('Show in Finder'), () => void act('show', file.id))]),
          action('X', text('Remove from list'), () => void act('remove', file.id)),
        ]));
  }

  function running(file: RunningDownload) {
    const stopped = file.blocked || file.failed;
    const el = keep(file.id, JSON.stringify([file.name, file.blocked, file.failed]), () => {
      // A file can only be opened once its download has finished.
      const open = !stopped ? element('div', 'downloads-open') : button('downloads-open', () => {
        if (file.blocked) handler.openDestination('blocked-downloads');
        else void act('retry', file.id);
      });
      const el = row(file, open, '', [
        action('X', text('Cancel download'), () => void act('cancel', file.id)),
      ]);
      if (!stopped) {
        const bar = element('span', 'downloads-bar');
        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-label', file.name);
        bar.append(element('span'));
        el.querySelector('.downloads-copy')!.append(bar);
      }
      return el;
    });
    const bar = el.querySelector<HTMLElement>('.downloads-bar');
    if (bar) {
      // Stay below 100% until the browser reports the download as complete.
      const part = Math.min(0.99, Math.floor(file.progress * 100) / 100);
      bar.hidden = part < 0;
      bar.setAttribute('aria-valuenow', String(Math.round(part * 100)));
      (bar.firstElementChild as HTMLElement).style.width = part * 100 + '%';
      el.querySelector('.downloads-size')!.textContent = file.note;
      el.querySelector('.downloads-when')!.textContent = part < 0 ? '' : percent(part);
    }
    return el;
  }

  return {act, finished, running};
}
