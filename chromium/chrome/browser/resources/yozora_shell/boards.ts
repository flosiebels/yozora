// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import type {Editor} from './board_editor.js';
import {editBoard, renew, takeIn} from './board_editor.js';
import type {Choice} from './board_tools.js';
import {button, hasMenu, openMenu} from './board_tools.js';
import {box} from './board_view.js';
import type {BoardItem, Whiteboard} from './whiteboard.js';
import {text} from './language.js';
import {addedSince, boardName, cut, MAX_ITEMS, MAX_NAME, readWhiteboard} from './whiteboard.js';
import type {PageHandlerInterface} from './yozora_page.mojom-webui.js';

/**
 * The version of a whiteboard's file that was last read or written here. The
 * lists of items are never changed in place, so this shares them with the board.
 */
type Stored = Pick<Whiteboard, 'name'|'items'|'updatedAt'>;
const stored = ({name, items, updatedAt}: Whiteboard): Stored => ({name, items, updatedAt});

export async function showBoards(handler: PageHandlerInterface, profile: string,
                                 main: HTMLElement, notify: (message: string) => void) {
  const page = box(main, 'wb-page');
  const tabs = box(page, 'wb-tabs');
  tabs.role = 'tablist';
  tabs.setAttribute('aria-label', text('Whiteboards'));
  button(tabs, text('New whiteboard'), 'Plus', () => create(), 'wb-tab-new');
  // Like the toolbars, do not take the focus from the board.
  tabs.addEventListener('mousedown', e => {
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    tabs.querySelector<HTMLElement>('.wb-tab-name')?.blur();
  });
  // The tab, the board and the stored version by board id, and the boards
  // whose last save failed.
  const rows = new Map<string, HTMLElement>();
  const boards = new Map<string, Whiteboard>();
  const saved = new Map<string, Stored>();
  const failed = new Set<string>();
  let active: Whiteboard|null = null;
  let editor: Editor|null = null;

  /** The boards with a save in the queue, and the number of saves that are not finished. */
  const waiting = new Set<string>();
  let pending = 0;
  let queue: Promise<unknown> = Promise.resolve();

  /**
   * Runs reads, saves and deletions one after another, so that none of them
   * works with a version of a file that another one is replacing. A task must
   * not wait for another task, or the queue would stop.
   */
  function inTurn(task: () => Promise<void>): Promise<void> {
    const done = queue.then(task);
    queue = done.catch(console.error);
    return done;
  }

  const gone = (board: Whiteboard) => boards.get(board.id) !== board;

  const read = async () => {
    const {texts} = await handler.readWhiteboards();
    const result = new Map<string, Whiteboard>();
    for (const json of texts) {
      try {
        const board = readWhiteboard(JSON.parse(json));
        if (board) result.set(board.id, board);
      } catch {
        notify(text('A damaged board was left unchanged on disk.'));
      }
    }
    return result;
  };

  /** The boards in the order in which they were created. */
  function ordered() {
    return [...boards.values()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  const latest = () => [...boards.values()].reduce<Whiteboard|null>((best, board) =>
    !best || board.updatedAt > best.updatedAt ? board : best, null);

  /**
   * Merges a newer version of a board if it only adds items to the stored one.
   * Otherwise, or if there are too many of them, returns false and changes
   * nothing.
   */
  function take(board: Whiteboard, newer: Whiteboard): boolean {
    const before = saved.get(board.id);
    const added = before && addedSince(before.items, newer.items);
    if (!added || board.items.length + added.length > MAX_ITEMS) return false;
    // Set this even though the merged board may fail to save. With the old
    // version every later save would be rejected as well.
    saved.set(board.id, stored(newer));
    if (board.name === before.name) board.name = newer.name;
    board.updatedAt = Math.max(board.updatedAt, newer.updatedAt);
    takeIn(board, added);
    return true;
  }

  // A native page action can add an item between two keystrokes. Only
  // retry against a newer file if it is the previous document plus additions.
  // Concurrent changes to the same items must never be overwritten.
  async function save(board: Whiteboard) {
    for (let attempt = 0; attempt < 2; ++attempt) {
      const known = saved.get(board.id)?.updatedAt ?? 0;
      board.updatedAt = Math.max(known + 1, board.updatedAt);
      const written = stored(board);
      if ((await handler.writeWhiteboard(board.id, JSON.stringify(board), known)).done) {
        saved.set(board.id, written);
        return true;
      }
      const newer = attempt ? null : (await read()).get(board.id);
      if (!newer || newer.updatedAt <= known || !take(board, newer)) return false;
    }
    return false;
  }

  function persist(board: Whiteboard) {
    if (gone(board)) return;
    board.updatedAt = Math.max(Date.now(), board.updatedAt + 1);
    // A save that is still in the queue will include this change.
    if (waiting.has(board.id)) return;
    waiting.add(board.id);
    ++pending;
    void inTurn(async () => {
      waiting.delete(board.id);
      // The board may have been deleted since. Saving would bring it back.
      const done = gone(board) || await save(board).catch(() => false);
      --pending;
      if (!done) failed.add(board.id);
      if (!done || failed.delete(board.id)) refreshTabs();
    });
  }

  function refreshTabs() {
    const unsaved = page.querySelector('.wb-unsaved');
    if (!active || !failed.has(active.id)) {
      unsaved?.remove();
    } else if (!unsaved) {
      const alert = document.createElement('p');
      alert.className = 'wb-unsaved';
      alert.role = 'alert';
      alert.textContent = text(
          'This whiteboard could not be saved: it has grown too large, or the disk is full. ' +
              'Its latest changes are lost when this window is closed. Taking things off it may help.');
      tabs.after(alert);
    }
    for (const [id, row] of rows) {
      if (boards.has(id)) continue;
      // Delete the entry first. Removing the row also closes an open name field,
      // which calls this function again.
      rows.delete(id);
      row.remove();
    }
    for (const [index, board] of ordered().entries()) {
      const row = rows.get(board.id) ?? tabFor(board.id);
      const pick = row.firstElementChild!;
      if (active === board) row.dataset['current'] = 'true';
      else delete row.dataset['current'];
      pick.setAttribute('aria-selected', String(active === board));
      if (pick.textContent !== board.name) pick.textContent = board.name;
      if (tabs.children[index] !== row) tabs.insertBefore(row, tabs.children[index]!);
    }
  }

  /**
   * Creates the tab of a board. It is kept until the board is deleted, so that
   * updates do not interrupt a click, take away the focus or close its menu.
   */
  function tabFor(id: string): HTMLElement {
    const row = document.createElement('div');
    row.className = 'wb-tab';
    rows.set(id, row);
    const pick = button(row, '', '', () => {
      const board = boards.get(id);
      if (board) open(board);
    }, 'wb-tab-button');
    pick.role = 'tab';
    pick.title = text('Double-click to rename');
    pick.ondblclick = () => rename(id);
    const choices = (): Choice[][] => [
      [{label: text('Rename…'), run: () => rename(id)}, {label: text('Duplicate'), run: () => void duplicate(id)}],
      [{label: text('Delete'), run: () => remove(id)}],
    ];
    const more = button(row, choices().flat().map(({label}) => label).join(', '), 'Ellipsis', () => {}, 'wb-tab-menu');
    hasMenu(more, page, () => {
      const {left, bottom} = row.getBoundingClientRect();
      return {x: left, y: bottom + 6};
    }, choices);
    row.oncontextmenu = e => {
      if (e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      openMenu(page, {x: e.clientX, y: e.clientY}, choices());
    };
    return row;
  }

  /** Opens a field in the tab of a board to change its name. */
  function rename(id: string) {
    const board = boards.get(id);
    if (!board) return;
    const before = board.name;
    const name = document.createElement('input');
    name.className = 'wb-tab-name';
    name.maxLength = MAX_NAME;
    name.setAttribute('aria-label', text('Name of the whiteboard'));
    name.value = before;
    name.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'Escape') name.value = before;
      if (e.key === 'Enter' || e.key === 'Escape') name.blur();
    };
    name.onblur = () => {
      const value = boardName(name.value, before);
      name.remove();
      // Compare with the name the field had at first. The board may have been
      // renamed in another window since, which is kept if nothing was typed.
      if (value !== before) {
        board.name = value;
        persist(board);
      }
      refreshTabs();
    };
    rows.get(id)!.append(name);
    name.focus();
    name.select();
  }

  function remove(id: string) {
    const board = boards.get(id);
    if (!board) return;
    if (board.items.length && !confirm(text('Delete “{whiteboard}” and everything on it?', {whiteboard: board.name}))) return;
    void inTurn(async () => {
      // A board that could never be saved has no file.
      const known = saved.get(id)?.updatedAt;
      if (known !== undefined && !(await handler.deleteWhiteboard(id, known)).done) {
        notify(text('Could not delete this whiteboard. It may have changed elsewhere.'));
        void refresh();
        return;
      }
      const place = ordered().indexOf(board);
      boards.delete(id);
      failed.delete(id);
      saved.delete(id);
      if (active === board) open(ordered()[place] ?? ordered()[place - 1] ?? null);
      else refreshTabs();
    });
  }

  function make(name: string, items: BoardItem[] = []): Whiteboard {
    const now = Date.now();
    return {
      id: crypto.randomUUID(), profileId: profile === 'Default' ? 'default' : profile,
      name, items, createdAt: now, updatedAt: now,
    };
  }

  function start(board: Whiteboard) {
    boards.set(board.id, board);
    persist(board);
    open(board);
  }

  const create = () => start(make(boardName('')));

  async function duplicate(id: string) {
    const board = boards.get(id);
    if (!board) return;
    if (active === board) editor?.keep();
    const names = new Set([...boards.values()].map(({name}) => name));
    const plain = cut(board.name.replace(/ \d+$/, ''), MAX_NAME - 4);
    let count = 2;
    while (names.has(plain + ' ' + count)) ++count;
    const copy = make(plain + ' ' + count, board.items);
    // Every whiteboard has picture files of its own.
    for (const image of new Set(copy.items.flatMap(item => item.kind === 'capture' ? item.image : []))) {
      // `null` is for a picture that is missing on the original as well.
      if ((await handler.copyWhiteboardImage(id, image, copy.id, image)).done === false) {
        notify(text('It could not be copied'));
        return;
      }
    }
    start(copy);
  }

  /** Adds a picture file to a board. Returns its name, or `null` if that failed. */
  async function addPicture(board: Whiteboard, write: (name: string) => Promise<{done: boolean|null}>) {
    // A deleted board must not leave files behind.
    if (gone(board)) return null;
    const name = crypto.randomUUID() + '.png';
    const {done} = await write(name).catch(() => ({done: false}));
    return done ? name : null;
  }

  let timeout = 0;
  /** Shows a message for a short time, on the board that is open now. */
  function tell(message: string) {
    page.querySelector('.wb-said')?.remove();
    const said = document.createElement('output');
    said.className = 'wb-said';
    said.setAttribute('aria-live', 'polite');
    said.textContent = message;
    page.querySelector('.wb')?.append(said);
    window.clearTimeout(timeout);
    timeout = window.setTimeout(() => said.remove(), 2200);
  }

  function open(board: Whiteboard|null) {
    if (board ? active === board : page.querySelector('.wb-empty')) return;
    editor?.dispose();
    editor = null;
    active = board;
    refreshTabs();
    tabs.querySelector('[data-current]')?.scrollIntoView({block: 'nearest', inline: 'nearest'});
    page.querySelector('.wb,.wb-empty')?.remove();
    history.replaceState(null, '', location.pathname + location.search + (board ? '#' + board.id : ''));
    if (board) {
      editor = editBoard(box(page, 'wb'), board, {
        persist: () => persist(board), notify: tell, paste: () => handler.paste(),
        keepPicture: png => addPicture(board, name => handler.writeWhiteboardImage(board.id, name, png)),
        copyPicture: (from, image) => addPicture(board, name => handler.copyWhiteboardImage(from, image, board.id, name)),
      });
    } else {
      const empty = box(page, 'wb-empty');
      const p = document.createElement('p');
      p.textContent = text('A whiteboard is a board to draw and think on: shapes and arrows, notes, sketches, pages you want to keep in view, and pictures of parts of pages.');
      empty.append(p);
      button(empty, '', '', create, 'own-page-button').textContent = text('New Whiteboard');
    }
  }

  /** Reads the files again and shows what other windows or the browser changed. */
  const refresh = () => inTurn(async () => {
    const files = await read();
    // Skip boards with unsaved changes. Their next save compares versions.
    const unsaved = (id: string) => failed.has(id) || waiting.has(id);
    for (const [id, file] of files) {
      if (unsaved(id) || (saved.get(id)?.updatedAt ?? -1) >= file.updatedAt) continue;
      const board = boards.get(id);
      if (board && take(board, file)) continue;
      saved.set(id, stored(file));
      if (board) {
        // Keep the object: the editor and pictures that are being read refer to it.
        Object.assign(board, {name: file.name, updatedAt: file.updatedAt});
        renew(board, file.items);
      } else {
        boards.set(id, file);
      }
    }
    for (const id of boards.keys()) {
      if (files.has(id) || unsaved(id)) continue;
      saved.delete(id);
      boards.delete(id);
    }
    const current = active && boards.has(active.id) ? active : boards.get(location.hash.slice(1)) ?? latest();
    if (current && current === active) refreshTabs();
    else open(current);
  });
  // The Library opens a whiteboard by putting its id into the fragment. The
  // board may be new, so the list is read again first.
  window.addEventListener('hashchange', async () => {
    const id = location.hash.slice(1);
    await refresh();
    const board = boards.get(id);
    if (board) open(board);
  });
  await refresh();

  /** Runs when the page is shown again: retries failed saves, then looks for changes. */
  function back() {
    for (const id of failed) {
      const board = boards.get(id);
      if (board) persist(board);
    }
    void refresh();
  }
  window.addEventListener('focus', back);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) editor?.keep();
    else back();
  });
  window.addEventListener('beforeunload', e => {
    editor?.keep();
    if (failed.size || pending) e.preventDefault();
  });
  // Do not open files that are dropped next to the board.
  for (const kind of ['dragover', 'drop'] as const) page.addEventListener(kind, e => e.preventDefault());
}
