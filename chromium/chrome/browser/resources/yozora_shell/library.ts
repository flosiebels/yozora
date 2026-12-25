// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {lookOf, pictureOf} from './board_export.js';
import {glyph} from './board_view.js';
import {downloadRows} from './downloads.js';
import {button, element, keeper, place} from './element.js';
import {counted, language, text} from './language.js';
import type {Capture} from './library_items.js';
import {capturesOf, finder, siteOf, wordsOn} from './library_items.js';
import type {Whiteboard} from './whiteboard.js';
import {boardName, imageAddress, readWhiteboard} from './whiteboard.js';
import type {SvgLook} from './whiteboard_svg.js';
import type {ArchivedTab, DownloadsState, PageHandlerRemote, PageState} from './yozora_page.mojom-webui.js';
import {DownloadsClientCallbackRouter, LibraryClientCallbackRouter} from './yozora_page.mojom-webui.js';

type Kind = 'all'|'downloads'|'whiteboards'|'captures'|'archive';

/** The overview shows this many items of each kind, and every new item. */
const FEW = {downloads: 4, whiteboards: 3, captures: 4, archive: 3};
/** The longest side of a capture in a whiteboard thumbnail, in pixels. */
const SMALL = 480;

function daysSince(at: number): number {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  return Math.round((day(Date.now()) - day(at)) / 86400000);
}

function dayOf(at: number): string {
  const days = daysSince(at);
  if (days <= 0) return text('Today');
  if (days === 1) return text('Yesterday');
  return new Date(at).toLocaleDateString(language, {
    weekday: 'long', month: 'long', day: 'numeric',
  });
}

function whenOf(at: number): string {
  const date = new Date(at);
  if (daysSince(at) <= 1) {
    const time = date.toLocaleTimeString(language, {timeStyle: 'short'});
    return text('{day}, {time}', {day: dayOf(at), time});
  }
  return date.toLocaleDateString(language, {
    month: 'long', day: 'numeric',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

/**
 * The Library page: the Downloads folder, whiteboards, captures and archived
 * tabs. Private windows only get the Downloads folder.
 */
export async function showLibrary(
    handler: PageHandlerRemote, state: PageState, main: HTMLElement,
    status: (message: string) => void) {
  const names: Record<Kind, string> = {
    all: text('All'),
    downloads: text('Downloads'),
    whiteboards: text('Whiteboards'),
    captures: text('Captures'),
    archive: text('Archived Tabs'),
  };
  const isPrivate = state.incognito;
  const rows = downloadRows(handler, status);
  // Elements are reused while their content is unchanged, so that an update
  // does not lose focus or hover state.
  const keep = keeper();
  let kind: Kind = isPrivate ? 'downloads' : 'all';
  let downloads: DownloadsState|null = null;
  let boards: Whiteboard[] = [];
  let captures: Capture[] = [];
  // Unseen items, by the names of files and capture images.
  let added = {downloads: [] as string[], captures: [] as string[]};
  // Items that were unseen on this visit. They stay highlighted until the page
  // is left.
  const fresh = new Set<string>();
  let ready = false;
  let arrived = -Infinity;

  const header = element('div', 'library-header');
  const create = button('own-page-button', () => void newBoard(), text('New Whiteboard'));
  const folder = button('own-page-button', () => void rows.act('folder'), text('Open in Finder'));
  const field = element('label', 'library-search');
  const search = element('input');
  search.type = 'text';
  search.placeholder = text('Search');
  search.spellcheck = false;
  search.setAttribute('aria-label', isPrivate ? text('Search downloads') : text('Search the Library'));
  field.append(glyph('Search'), search);
  header.append(element('h1', '', isPrivate ? names.downloads : text('Library')), create, folder, field);

  const kinds = element('div', 'library-kinds');
  kinds.hidden = isPrivate;
  kinds.role = 'group';
  kinds.setAttribute('aria-label', text('Library'));
  const picks = new Map<string, HTMLButtonElement>();
  for (const id of Object.keys(names) as Kind[]) {
    picks.set(id, button('library-kind', () => go(id), names[id]));
  }
  kinds.append(...picks.values());

  const body = element('div', 'library-body');
  const column = element('div', 'own-page-column library');
  column.append(header, kinds, body);
  main.replaceChildren(column);

  function go(to: Kind) {
    kind = to;
    if (!isPrivate) {
      history.replaceState(null, '', location.pathname + location.search + (to === 'all' ? '' : '#' + to));
    }
    main.scrollTop = 0;
    update();
  }

  /**
   * Opens the section named in the fragment, which the sidebar button, menus
   * and old bookmarks use.
   */
  function follow() {
    const part = location.hash.slice(1);
    if (part === 'new') {
      search.value = '';
      arrived = performance.now();
    }
    go(isPrivate ? 'downloads' : picks.has(part) ? part as Kind : 'all');
  }

  // ── Sections ──

  /**
   * An overview section with the newest items of a kind. Its heading opens the
   * full list.
   */
  function overview(id: Kind, style: string, children: HTMLElement[]) {
    const section = keep('all ' + id, '', () => {
      const el = element('section');
      el.setAttribute('aria-label', names[id]);
      const more = button('library-more', () => {
        go(id);
        picks.get(id)!.focus({preventScroll: true});
      }, names[id]);
      more.title = text('Show all');
      more.append(glyph('ChevronRight'));
      const heading = element('h2');
      heading.append(more);
      el.append(heading, element('div', style));
      return el;
    });
    place(section.lastElementChild!, children);
    return section;
  }

  /** Groups rows by day or month. Each group is a card with a heading. */
  function groups(list: Array<[string, HTMLElement]>) {
    const cards = new Map<string, HTMLElement[]>();
    for (const [name, row] of list) {
      const card = cards.get(name);
      if (card) card.push(row);
      else cards.set(name, [row]);
    }
    return [...cards].map(([name, children]) => {
      const section = keep(kind + ' ' + name, '', () => {
        const el = element('section');
        el.append(element('h2', '', name), element('div', 'own-page-card'));
        return el;
      });
      place(section.lastElementChild!, children);
      return section;
    });
  }

  function tiles(id: 'whiteboards'|'captures', children: HTMLElement[]) {
    if (!children.length) return [];
    const style = 'library-tiles library-' + id;
    if (kind === 'all') return [overview(id, style, children)];
    const grid = keep(id, '', () => element('div', style));
    place(grid, children);
    return [grid];
  }

  function tile(image: HTMLImageElement, name: string, note: string, about: string, open: () => void) {
    const el = button('library-tile', open);
    el.title = about;
    image.alt = '';
    image.draggable = false;
    const picture = element('span', 'library-picture');
    picture.append(image);
    el.append(picture, element('span', 'library-name', name), element('span', 'library-note', note));
    return el;
  }

  // Thumbnails are drawn one at a time, because a whiteboard can contain many
  // images. A changed whiteboard keeps its old thumbnail until then.
  const pictures = new Map<string, string>();
  let drawing = Promise.resolve();
  function boardTile(board: Whiteboard, look: SvgLook) {
    const image = element('img');
    const before = pictures.get(board.id);
    if (before) image.src = before;
    drawing = drawing.then(async () => {
      const picture = await pictureOf(board.id, board.items, look, SMALL);
      if (!picture) {
        image.removeAttribute('src');
        return;
      }
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(picture.svg);
      pictures.set(board.id, image.src);
    }).catch(() => {
      // The whiteboard can still be opened without a thumbnail.
    });
    return tile(image, board.name, whenOf(board.updatedAt), board.name, () => handler.openWhiteboard(board.id));
  }

  function captureTile({board, item}: Capture) {
    const image = element('img');
    image.loading = 'lazy';
    image.onerror = () => image.remove();
    image.src = imageAddress(board.id, item);
    const site = siteOf(item.url);
    return tile(image, item.title || site, site, text('On “{whiteboard}”', {whiteboard: board.name}),
        () => handler.openWhiteboard(board.id));
  }

  function tabRow(tab: ArchivedTab) {
    const site = siteOf(tab.url);
    const space = state.spaces.find(({id}) => id === tab.spaceId);
    const open = button('archive-open', async () => {
      if ((await handler.restoreArchived(tab.id)).done) await refresh();
    });
    open.title = tab.url;
    const favicon = element('span', 'favicon');
    const globe = glyph('Globe');
    globe.classList.add('favicon-fallback');
    favicon.append(globe);
    if (location.protocol === 'chrome:' && /^https?:/.test(tab.url)) {
      const icon = element('img');
      icon.alt = '';
      icon.draggable = false;
      icon.onload = () => favicon.replaceChildren(icon);
      icon.src = 'chrome://favicon2/?size=16&scaleFactor=2x&pageUrl=' +
          encodeURIComponent(tab.url) + '&allowGoogleServerFallback=0&forceEmptyDefaultFavicon=1';
    }
    open.append(favicon, element('span', 'archive-title', tab.title || site),
        element('span', 'archive-site', site + (space ? ' · ' + space.name : '')));
    const remove = button('archive-remove', () => {
      handler.forgetArchived(tab.id);
      void refresh();
    });
    remove.title = text('Remove from the archive');
    remove.setAttribute('aria-label', text('Remove {tab} from the archive', {tab: tab.title || tab.url}));
    remove.append(glyph('X'));
    const el = element('div', 'archive-row');
    el.append(open, remove);
    return el;
  }

  function aboutArchive() {
    const hours = state.archiveHours;
    const about = hours >= 24 ?
        counted(hours / 24,
                'A tab you have not looked at for {count} day is closed and kept here. Pinned tabs and favorites are never closed.',
                'A tab you have not looked at for {count} days is closed and kept here. Pinned tabs and favorites are never closed.') :
        hours ?
        counted(hours,
                'A tab you have not looked at for {count} hour is closed and kept here. Pinned tabs and favorites are never closed.',
                'A tab you have not looked at for {count} hours is closed and kept here. Pinned tabs and favorites are never closed.') :
        text('Tabs are not closed for you. This can be changed in the settings.');
    return keep('about', about, () => {
      const el = element('p', 'archive-about', about + ' ');
      el.append(button('archive-link', () => handler.openDestination('appearance'), text('Settings')));
      return el;
    });
  }

  const emptyArchive = element('p', 'archive-foot');
  emptyArchive.append(button('archive-link', () => {
    handler.clearArchive();
    void refresh();
  }, text('Empty the Archive')));

  const unseen = element('div', 'downloads-unseen');
  unseen.append(element('p', '', text('Yozora can’t see your Downloads folder.')),
      button('own-page-button', () => void rows.act('access'), text('Allow in System Settings')));

  const nothing: Record<Kind, string> = {
    all: text('Your downloads, whiteboards and captures are kept here.'),
    downloads: text('No downloads.'),
    whiteboards: text('A whiteboard is a board to draw and think on: shapes and arrows, notes, sketches, pages you want to keep in view, and pictures of parts of pages.'),
    captures: text('Press ⇧⌘2 to capture part of a page.'),
    archive: text('Nothing has been archived.'),
  };

  // ── Rendering ──

  function shownDownloads(found: (text: string) => boolean, searching: boolean) {
    if (!downloads) return [];
    const tint = (el: HTMLElement, name: string) => {
      el.toggleAttribute('data-new', fresh.has(name));
      return el;
    };
    const running = downloads.running.filter(({name}) => found(name))
        .map(file => tint(rows.running(file), file.id));
    const files = downloads.files.filter(({name}) => found(name));
    const blind = !downloads.allowed && !searching ? [unseen] : [];
    const [today, yesterday] = [text('Today'), text('Yesterday')];
    if (kind !== 'all') {
      return [...blind, ...groups([
        ...running.map((row): [string, HTMLElement] => [today, row]),
        ...files.map((file): [string, HTMLElement] => [file.group, tint(rows.finished(file), file.name)]),
      ])];
    }
    const newest = searching ? files :
        files.filter(({name}, i) => i < FEW.downloads - running.length || fresh.has(name));
    const list = [...running, ...newest.map(file =>
        tint(rows.finished(file, file.group === yesterday ? yesterday : file.when), file.name)), ...blind];
    return list.length ? [overview('downloads', 'own-page-card', list)] : [];
  }

  function shownArchive(tabs: ArchivedTab[], searching: boolean) {
    const row = (tab: ArchivedTab) => keep('tab ' + tab.id, '', () => tabRow(tab));
    if (kind === 'all') return tabs.length ? [overview('archive', 'own-page-card', tabs.map(row))] : [];
    return [
      ...groups(tabs.map((tab): [string, HTMLElement] => [dayOf(tab.archivedAt), row(tab)])),
      ...(tabs.length && !searching ? [emptyArchive] : []),
    ];
  }

  const shows = (id: Kind) => kind === id || kind === 'all';

  /** Marks new items as seen if the current section lists them. */
  function markSeen() {
    const files = shows('downloads') ? downloads : null;
    const listed = new Set([
      ...(files?.running.map(({id}) => id) ?? []),
      ...(files?.files.map(({name}) => name) ?? []),
      ...(shows('captures') ? captures.map(({item}) => item.image) : []),
    ]);
    const seen = [...added.downloads, ...added.captures].filter(name => listed.has(name));
    if (!seen.length) return;
    for (const name of seen) fresh.add(name);
    added = {
      downloads: added.downloads.filter(name => !listed.has(name)),
      captures: added.captures.filter(name => !listed.has(name)),
    };
    handler.lookedAt(seen);
  }

  function update() {
    for (const [id, pick] of picks) pick.setAttribute('aria-pressed', String(id === kind));
    create.hidden = isPrivate || !shows('whiteboards');
    folder.hidden = kind !== 'downloads';
    if (shows('downloads')) watchDownloads();
    if (!ready) return;

    const searching = search.value.trim() !== '';
    if (!document.hidden && !searching) markSeen();

    const found = finder(search.value);
    const few = <T>(list: T[], id: keyof typeof FEW, isNew = (_: T) => false) =>
        kind === 'all' && !searching ? list.filter((item, i) => i < FEW[id] || isNew(item)) : list;
    const parts: HTMLElement[] = [];
    if (shows('downloads')) parts.push(...shownDownloads(found, searching));
    if (shows('whiteboards')) {
      const look = boardLook();
      const list = few(boards.filter(board => found(wordsOn(board))), 'whiteboards');
      parts.push(...tiles('whiteboards', list.map(board =>
          keep('board ' + board.id, JSON.stringify([board.updatedAt, daysSince(board.updatedAt), look]),
              () => boardTile(board, look)))));
    }
    if (shows('captures')) {
      const list = few(captures.filter(({board, item}) =>
          found([item.title, siteOf(item.url), board.name].join(' '))), 'captures',
          ({item}) => fresh.has(item.image));
      parts.push(...tiles('captures', list.map(capture => {
        const {board, item} = capture;
        const el = keep('capture ' + board.id + '/' + item.image, board.name, () => captureTile(capture));
        el.toggleAttribute('data-new', fresh.has(item.image));
        return el;
      })));
    }
    if (shows('archive')) {
      parts.push(...shownArchive(few(state.archived.filter(({title, url}) =>
          found(title + ' ' + siteOf(url))), 'archive'), searching));
    }
    // No empty state before the Downloads folder has been read.
    if (!parts.length && (searching || downloads || !shows('downloads'))) {
      const words = searching ? text('Nothing found.') : nothing[kind];
      parts.push(keep('nothing', words, () => element('p', 'library-empty', words)));
    }
    if (kind === 'archive') parts.unshift(aboutArchive());
    place(body, parts);
    // Scroll the new item that the page was opened for into view.
    if (performance.now() - arrived < 2000) {
      body.querySelector('[data-new]')?.scrollIntoView({block: 'nearest'});
    }
  }

  /** The colours of a whiteboard in the current theme. */
  function boardLook(): SvgLook {
    const board = element('div', 'wb-view');
    board.hidden = true;
    body.append(board);
    const look = lookOf(board);
    board.remove();
    return look;
  }

  // ── Data ──

  // The first read of the Downloads folder can trigger a macOS permission
  // prompt, so it waits until downloads are shown.
  let watching: Promise<void>|undefined;
  function watchDownloads() {
    if (watching) return;
    const client = new DownloadsClientCallbackRouter();
    watching = new Promise(done => {
      client.update.addListener((value: DownloadsState) => {
        downloads = value;
        done();
        update();
      });
    });
    handler.watchDownloads(client.$.bindNewPipeAndPassRemote());
  }

  async function refresh() {
    if (isPrivate) return;
    const expected = added.captures;
    const [{texts}, {times}, page] = await Promise.all(
        [handler.readWhiteboards(), handler.getCaptureTimes(), handler.getPageState()]);
    state = page.state;
    boards = texts.flatMap(file => {
      try {
        return readWhiteboard(JSON.parse(file)) ?? [];
      } catch {
        // Skip damaged files. The whiteboards page reports them.
        return [];
      }
    }).sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
    captures = capturesOf(boards, times);
    // A capture is saved to a whiteboard before the Library adds it. Those on no
    // whiteboard have been deleted, and must not keep the dot on the button.
    const deleted = expected.filter(name => !captures.some(({item}) => item.image === name));
    if (deleted.length) handler.lookedAt(deleted);
    update();
  }

  async function newBoard() {
    const now = Date.now();
    const board: Whiteboard = {
      id: crypto.randomUUID(), profileId: state.profile === 'Default' ? 'default' : state.profile,
      name: boardName(''), items: [], createdAt: now, updatedAt: now,
    };
    if ((await handler.writeWhiteboard(board.id, JSON.stringify(board), 0)).done) {
      handler.openWhiteboard(board.id);
    } else {
      status(text('Couldn’t save this change. Try again.'));
    }
  }

  search.oninput = update;
  search.onkeydown = event => {
    if (event.key !== 'Escape' || !search.value) return;
    search.value = '';
    update();
  };
  window.addEventListener('hashchange', follow);
  window.addEventListener('focus', () => {
    // No event reports a new day, or access to the folder granted in System
    // Settings.
    if (watching) handler.refreshDownloads();
    void refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      fresh.clear();
      update();
    } else {
      void refresh();
    }
  });
  // Thumbnails contain the colours of the theme. applyTheme() sets those on the
  // root element, some time after the system switches to light or dark.
  new MutationObserver(update).observe(document.documentElement, {attributeFilter: ['style']});
  if (!isPrivate) {
    const client = new LibraryClientCallbackRouter();
    client.added.addListener((files: string[], pictures: string[]) => {
      const known = new Set(captures.map(({item}) => item.image));
      added = {downloads: files, captures: pictures};
      if (pictures.every(name => known.has(name))) update();
      else void refresh();
    });
    handler.watchLibrary(client.$.bindNewPipeAndPassRemote());
  }

  follow();
  // Render everything at once, but do not wait longer than 400 ms for the macOS
  // permission prompt.
  await Promise.all([
    refresh(),
    watching && Promise.race([watching, new Promise(done => setTimeout(done, 400))]),
  ]);
  ready = true;
  update();
}
