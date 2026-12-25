// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {pictureFrom} from './board_clipboard.js';
import type {Editor} from './board_editor.js';
import {editBoard, forget, takeIn} from './board_editor.js';
import type {Choice} from './board_tools.js';
import {button, hasMenu, openMenu} from './board_tools.js';
import {box} from './board_view.js';
import type {BoardItem, Whiteboard} from './whiteboard.js';
import {text} from './language.js';
import {boardName, cut, MAX_ITEMS, MAX_NAME, readWhiteboard} from './whiteboard.js';
import type {PageHandlerInterface} from './yozora_page.mojom-webui.js';

/** A whiteboard's file as it was last read or written here. */
interface File { board: Whiteboard|null; json: string; updatedAt: number; }
type Read = File & {board: Whiteboard};

/**
 * What was put on a board since an earlier version of its file, if that is all
 * that happened to the things on it. `null` if some were changed or taken away.
 */
function addedSince(before: Whiteboard, now: Whiteboard): BoardItem[]|null {
  const count = before.items.length;
  return JSON.stringify(now.items.slice(0, count)) === JSON.stringify(before.items) ? now.items.slice(count) : null;
}

export async function showBoards(handler: PageHandlerInterface, profile: string,
                                 main: HTMLElement, notify: (message: string) => void) {
  const page = box(main, 'wb-page');
  const tabs = box(page, 'wb-tabs');
  tabs.role = 'tablist';
  tabs.setAttribute('aria-label', text('Whiteboards'));
  button(tabs, text('New whiteboard'), 'Plus', () => create(), 'wb-tab-new');
  // Like the other bars this one does not take the keyboard from the board.
  tabs.addEventListener('mousedown', e => {
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    tabs.querySelector<HTMLElement>('.wb-tab-name')?.blur();
  });
  /** The tab of each board, by its id. */
  const rows = new Map<string, HTMLElement>();
  const saved = new Map<string, File>();
  const boards = new Map<string, Whiteboard>();
  const failed = new Set<string>();
  let active: Whiteboard|null = null;
  let editor: Editor|null = null;
  let pending = 0;
  /** Whether what is on disk could not be looked at when it was to be. */
  let due = false;
  /** The boards that are to be written, and are not being written yet. */
  const waiting = new Set<string>();
  let writing = Promise.resolve();

  const parsed = (json: string) => readWhiteboard(JSON.parse(json));

  const read = async () => {
    const {texts} = await handler.readWhiteboards();
    const result = new Map<string, Read>();
    for (const json of texts) {
      try {
        const board = parsed(json);
        if (board) result.set(board.id, {board, json, updatedAt: board.updatedAt});
      } catch {
        notify(text('A damaged board was left unchanged on disk.'));
      }
    }
    return result;
  };

  /** In the order they were made in, so that each keeps its place. */
  function ordered() {
    return [...boards.values()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  const latest = () => [...boards.values()].reduce<Whiteboard|null>((best, board) =>
    !best || board.updatedAt > best.updatedAt ? board : best, null);

  /**
   * Takes in what was put on a board elsewhere, next to what was changed here.
   * If something else was done to it there, or if there is no room for it,
   * nothing is taken in, and that is given back.
   */
  function take(board: Whiteboard, newer: Read): boolean {
    const previous = saved.get(board.id);
    const before = previous && (previous.board ?? parsed(previous.json));
    const added = before && addedSince(before, newer.board);
    if (!added || board.items.length + added.length > MAX_ITEMS) return false;
    // From here on it is known, whether the board can be written after this or not.
    saved.set(board.id, newer);
    if (board.name === before.name) board.name = newer.board.name;
    board.updatedAt = Math.max(board.updatedAt, newer.updatedAt);
    if (active === board) editor?.absorb(added);
    else takeIn(board, added);
    return true;
  }

  // A native page action can add an item between two keystrokes. Only
  // retry against a newer file if it is the previous document plus additions.
  // Concurrent changes to the same items must never be overwritten.
  async function save(board: Whiteboard) {
    for (let attempt = 0; attempt < 2; ++attempt) {
      const known = saved.get(board.id)?.updatedAt ?? 0;
      board.updatedAt = Math.max(known + 1, board.updatedAt);
      const {updatedAt} = board;
      const json = JSON.stringify(board);
      if ((await handler.writeWhiteboard(board.id, json, known)).done) {
        saved.set(board.id, {board: null, json, updatedAt});
        return true;
      }
      const newer = attempt ? null : (await read()).get(board.id);
      if (!newer || newer.updatedAt <= known || !take(board, newer)) return false;
    }
    return false;
  }

  function persist(board: Whiteboard) {
    // One that was deleted is not to come back, not even while it waits here.
    const gone = () => boards.get(board.id) !== board;
    if (gone()) return;
    board.updatedAt = Math.max(Date.now(), board.updatedAt + 1);
    // What waits to be written is written as it is by then.
    if (waiting.has(board.id)) return;
    waiting.add(board.id);
    ++pending;
    writing = writing.then(async () => {
      waiting.delete(board.id);
      const done = gone() || await save(board).catch(() => false) || gone();
      --pending;
      if (!done) failed.add(board.id);
      if (!done || failed.delete(board.id)) refreshTabs();
      if (due) void refresh();
    // Whatever goes wrong with one, the next is written.
    }).catch(console.error);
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
      // In this order, for a name that is typed in it is left with that.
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
   * Makes the tab of a board. It stays the same one for as long as there is
   * the board: it may be pressed, have the keyboard, or have its menu open
   * while something about the boards changes.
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
      [{label: text('Delete'), run: () => void remove(id)}],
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

  /** Has the name of a board typed in its tab. */
  function rename(id: string) {
    const board = boards.get(id);
    if (!board) return;
    const name = document.createElement('input');
    name.className = 'wb-tab-name';
    name.maxLength = MAX_NAME;
    name.setAttribute('aria-label', text('Name of the whiteboard'));
    name.value = board.name;
    name.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === 'Enter') name.blur();
      if (e.key === 'Escape') {
        name.value = board.name;
        name.blur();
      }
    };
    name.onblur = () => {
      const value = boardName(name.value, board.name);
      name.remove();
      if (value !== board.name) {
        board.name = value;
        persist(board);
      }
      refreshTabs();
      if (due) void refresh();
    };
    rows.get(id)!.append(name);
    name.focus();
    name.select();
  }

  async function remove(id: string) {
    const board = boards.get(id);
    if (!board) return;
    if (board.items.length && !confirm(text('Delete “{whiteboard}” and everything on it?', {whiteboard: board.name}))) return;
    await writing;
    // One that never could be written is only here.
    const known = saved.get(id)?.updatedAt;
    if (known !== undefined && !(await handler.deleteWhiteboard(id, known)).done) {
      notify(text('Could not delete this whiteboard. It may have changed elsewhere.'));
      void refresh();
      return;
    }
    const place = ordered().indexOf(board);
    boards.delete(board.id);
    failed.delete(board.id);
    saved.delete(board.id);
    if (active === board) open(ordered()[place] ?? ordered()[place - 1] ?? null);
    else refreshTabs();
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
    // Its pictures are files of its own.
    const done = new Set<string>();
    for (const item of board.items) {
      if (item.kind !== 'capture' || done.has(item.image)) continue;
      const picture = await pictureFrom(board.id, item);
      if (picture && !(await handler.writeWhiteboardImage(copy.id, item.image, picture.png)).done) {
        notify(text('It could not be copied'));
        return;
      }
      done.add(item.image);
    }
    start(copy);
  }

  let timeout = 0;
  /** Says something for a moment, on the board that is open by then. */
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
        keepPicture: async (name, png) => {
          // Nothing is to be left behind of a board that was deleted meanwhile.
          if (boards.get(board.id) !== board) return false;
          try {
            return (await handler.writeWhiteboardImage(board.id, name, png)).done;
          } catch {
            return false;
          }
        },
      });
    } else {
      const empty = box(page, 'wb-empty');
      const p = document.createElement('p');
      p.textContent = text('A whiteboard is a board to draw and think on: shapes and arrows, notes, sketches, pages you want to keep in view, and pictures of parts of pages.');
      empty.append(p);
      button(empty, '', '', create, 'own-page-button').textContent = text('New Whiteboard');
    }
  }

  const busy = () => pending > 0 || document.querySelector('.wb-tab-name') !== null;

  /** Shows what is on disk, or does so as soon as nothing is in the way of it any more. */
  async function refresh() {
    due = busy();
    if (due) return;
    const files = await read();
    due = busy();
    if (due) return;
    for (const [id, file] of files) {
      if (failed.has(id) || (saved.get(id)?.updatedAt ?? -1) >= file.updatedAt) continue;
      const board = boards.get(id);
      if (board && take(board, file)) continue;
      saved.set(id, file);
      const {name, items, updatedAt} = file.board;
      if (board && active === board) {
        // The board that is open stays open, and what is looked at does not change.
        Object.assign(board, {name, updatedAt});
        editor?.renew(items);
      } else if (board) {
        // The same board as before: a picture may still be on its way to it.
        Object.assign(board, file.board);
        forget(board);
      } else {
        // A copy, for what is saved is to be known as it was.
        boards.set(id, {...file.board});
      }
    }
    for (const id of boards.keys()) {
      if (!files.has(id) && !failed.has(id)) {
        saved.delete(id);
        boards.delete(id);
      }
    }
    const current = active && boards.has(active.id) ? active : boards.get(location.hash.slice(1)) ?? latest();
    if (current && current === active) refreshTabs();
    else open(current);
  }
  await refresh();

  /** The page is looked at again. Since it last was, there may be room on the disk, or something new on a board. */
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
  // A file dropped beside the board is not to be opened in its place.
  for (const kind of ['dragover', 'drop'] as const) page.addEventListener(kind, e => e.preventDefault());
}
