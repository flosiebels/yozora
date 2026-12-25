// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {editBoard} from './board_editor.js';
import {button} from './board_tools.js';
import {box} from './board_view.js';
import type {Whiteboard} from './whiteboard.js';
import {text} from './language.js';
import {boardName, MAX_NAME, readWhiteboard, withAddedSince} from './whiteboard.js';
import type {PageHandlerInterface} from './yozora_page.mojom-webui.js';

export async function showBoards(handler: PageHandlerInterface, profile: string,
                                 main: HTMLElement, notify: (message: string) => void) {
  const page = box(main, 'wb-page');
  const tabs = box(page, 'wb-tabs');
  tabs.role = 'tablist';
  tabs.setAttribute('aria-label', text('Whiteboards'));
  const saved = new Map<string, Whiteboard>();
  const boards = new Map<string, Whiteboard>();
  const failed = new Set<string>();
  let active: Whiteboard|null = null;
  let dispose: (() => void)|null = null;
  let pending = 0;
  let writing = Promise.resolve();

  const read = async () => {
    const {texts} = await handler.readWhiteboards();
    const result = new Map<string, Whiteboard>();
    for (const file of texts) {
      try {
        const board = readWhiteboard(JSON.parse(file));
        if (board) result.set(board.id, board);
      } catch {
        notify(text('A damaged board was left unchanged on disk.'));
      }
    }
    return result;
  };

  function ordered() {
    return [...boards.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  }

  // A native page action can add an item between two keystrokes. Only
  // retry against a newer file if it is the previous document plus additions.
  // Concurrent changes to the same items must never be overwritten.
  async function save(board: Whiteboard) {
    const previous = saved.get(board.id);
    let known = previous?.updatedAt ?? 0;
    for (let attempt = 0; attempt < 2; ++attempt) {
      board.updatedAt = Math.max(known + 1, board.updatedAt);
      const json = JSON.stringify(board);
      if ((await handler.writeWhiteboard(board.id, json, known)).done) {
        saved.set(board.id, JSON.parse(json));
        return true;
      }
      if (!previous || attempt) return false;
      const newer = (await read()).get(board.id);
      if (!newer || newer.name !== previous.name || newer.updatedAt <= known ||
          JSON.stringify(newer.items.slice(0, previous.items.length)) !== JSON.stringify(previous.items)) {
        return false;
      }
      const merged = withAddedSince(board.items, newer.items,
          new Set(previous.items.map(i => i.id)));
      if (!merged) return false;
      board.items = merged;
      known = newer.updatedAt;
      if (active === board) open(board, true);
    }
    return false;
  }

  function persist(board: Whiteboard) {
    board.updatedAt = Math.max(Date.now(), board.updatedAt + 1);
    ++pending;
    writing = writing.then(async () => {
      try {
        if (!await save(board)) throw new Error('Write rejected');
        if (failed.delete(board.id)) refreshTabs();
      } catch {
        failed.add(board.id);
        refreshTabs();
      } finally {
        --pending;
      }
    });
  }

  function refreshTabs() {
    page.querySelector('.wb-unsaved')?.remove();
    if (active && failed.has(active.id)) {
      const alert = document.createElement('p');
      alert.className = 'wb-unsaved';
      alert.role = 'alert';
      alert.textContent = text(
          'This whiteboard could not be saved: it has grown too large, or the disk is full. ' +
              'Its latest changes are lost when this window is closed. Taking things off it may help.');
      tabs.after(alert);
    }
    tabs.replaceChildren();
    for (const board of ordered()) {
      const row = box(tabs, 'wb-tab');
      if (active === board) row.dataset['current'] = 'true';
      const pick = button(row, '', '', () => open(board), 'wb-tab-button');
      pick.role = 'tab';
      pick.title = text('Double-click to rename');
      pick.setAttribute('aria-selected', String(active === board));
      pick.textContent = board.name;
      pick.ondblclick = () => {
        const name = document.createElement('input');
        name.className = 'wb-tab-name';
        name.maxLength = MAX_NAME;
        name.setAttribute('aria-label', text('Name of the whiteboard'));
        name.value = board.name;
        name.onkeydown = e => {
          if (e.key === 'Enter') name.blur();
          if (e.key === 'Escape') {
            name.value = board.name;
            name.blur();
          }
        };
        name.onblur = () => {
          const value = boardName(name.value, board.name);
          if (value !== board.name) {
            board.name = value;
            persist(board);
          }
          refreshTabs();
        };
        row.replaceWith(name);
        name.focus();
        name.select();
      };
      const close = button(row, text('Delete this whiteboard'), 'X', async () => {
        if (board.items.length && !confirm(text('Delete “{whiteboard}” and everything on it?', {whiteboard: board.name}))) return;
        await writing;
        const known = saved.get(board.id)?.updatedAt;
        if (!known || !(await handler.deleteWhiteboard(board.id, known)).done) {
          notify(text('Could not delete this whiteboard. It may have changed elsewhere.'));
          return;
        }
        boards.delete(board.id);
        failed.delete(board.id);
        saved.delete(board.id);
        if (active === board) open(ordered()[0] ?? null);
        else refreshTabs();
      }, 'wb-tab-close');
      close.setAttribute('aria-label', text('Delete {whiteboard}', {whiteboard: board.name}));
    }
    button(tabs, text('New whiteboard'), 'Plus', create, 'wb-tab-new');
  }

  function create() {
    const now = Date.now();
    const board = {
      id: crypto.randomUUID(), profileId: profile === 'Default' ? 'default' : profile,
      name: boardName(''), items: [], createdAt: now, updatedAt: now,
    };
    boards.set(board.id, board);
    persist(board);
    open(board);
  }

  function open(board: Whiteboard|null, force = false) {
    if (!force && board && active === board) return;
    dispose?.();
    dispose = null;
    active = board;
    refreshTabs();
    page.querySelector('.wb,.wb-empty')?.remove();
    history.replaceState(null, '', location.pathname + location.search + (board ? '#' + board.id : ''));
    if (board) {
      const panel = box(page, 'wb');
      let timeout = 0;
      const tell = (message: string) => {
        panel.querySelector('.wb-said')?.remove();
        const said = document.createElement('output');
        said.className = 'wb-said';
        said.setAttribute('aria-live', 'polite');
        said.textContent = message;
        panel.append(said);
        window.clearTimeout(timeout);
        timeout = window.setTimeout(() => said.remove(), 2200);
      };
      const stop = editBoard(panel, board, () => persist(board), tell);
      dispose = () => {
        window.clearTimeout(timeout);
        stop();
      };
    } else {
      const empty = box(page, 'wb-empty');
      const p = document.createElement('p');
      p.textContent = text('A whiteboard is a board to draw and think on: shapes and arrows, notes, sketches, pages you want to keep in view, and pictures of parts of pages.');
      empty.append(p);
      button(empty, '', '', create, 'own-page-button').textContent = text('New Whiteboard');
    }
  }

  async function refresh() {
    if (pending || document.querySelector('.wb-field, .wb-tab-name')) return;
    const files = await read();
    if (pending) return;
    for (const [id, file] of files) {
      if (failed.has(id) || (saved.get(id)?.updatedAt ?? -1) >= file.updatedAt) continue;
      saved.set(id, structuredClone(file));
      boards.set(id, file);
    }
    for (const id of boards.keys()) {
      if (!files.has(id) && !failed.has(id)) {
        saved.delete(id);
        boards.delete(id);
      }
    }
    const current = boards.get(location.hash.slice(1)) ?? ordered()[0] ?? null;
    if (current && current === active) refreshTabs();
    else open(current);
  }
  // The Library opens a whiteboard by putting its id into the fragment. The
  // board may be new, so the list is read again first.
  window.addEventListener('hashchange', async () => {
    const id = location.hash.slice(1);
    await refresh();
    const board = boards.get(id);
    if (board) open(board);
  });
  await refresh();
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refresh();
  });
  window.addEventListener('beforeunload', e => {
    if (failed.size || pending) e.preventDefault();
  });
}
