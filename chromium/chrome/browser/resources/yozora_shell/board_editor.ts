// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import type {Style, Tool} from './board_tools.js';
import {controls, keyTool} from './board_tools.js';
import type {Point} from './board_view.js';
import {BoardView} from './board_view.js';
import {text} from './language.js';
import type {BoardItem, Handle, NoteItem, Rect, TextItem, Whiteboard} from './whiteboard.js';
import {allowedMove, boardUrl, boundsOf, boundsOfAll, copiesOf, dragHandle, LINE_HEIGHT, MAX_ITEMS, moved, NOTE_COLOR, overlaps, rectFrom, resized, TEXT_SIZES} from './whiteboard.js';

const uid = () => crypto.randomUUID();

interface Drag {
  mode: Tool|'move'|'resize';
  pointer: number;
  id: string;
  handle: string;
  start: Point;
  screen: Point;
  scroll: Point;
  box: Rect|null;
  before: BoardItem[];
  points: number[];
}

// The board clipboard stays in this tab. A captured image belongs to
// its source board's directory and cannot be referenced by a different board.
let clip: {boardId: string, items: BoardItem[]} = {boardId: '', items: []};

export function editBoard(panel: HTMLElement, board: Whiteboard,
                          persist: () => void, notify: (message: string) => void) {
  const view = new BoardView(panel, board);
  const surface = view.surface;
  const scroll = view.element;
  const undo: BoardItem[][] = [];
  const redo: BoardItem[][] = [];
  let tool: Tool = 'select';
  const style: Style = {color: 'ink', size: 4, fill: 'none', scale: 'm'};
  let hand = false;
  let drag: Drag|null = null;
  const listeners = new AbortController();
  const options = {signal: listeners.signal};

  function commit(items: BoardItem[], before = board.items) {
    if (items === before) return;
    undo.push(before);
    if (undo.length > 80) undo.shift();
    redo.length = 0;
    board.items = items;
    view.draw();
    persist();
  }

  function history(from: BoardItem[][], to: BoardItem[][]) {
    const next = from.pop();
    if (!next) return;
    to.push(board.items);
    board.items = next;
    view.select.clear();
    view.draw();
    persist();
  }

  function choose(next: Tool) {
    tool = next;
    view.select.clear();
    surface.dataset['tool'] = next;
    view.draw();
  }

  function remove(ids = view.select) {
    const rest = board.items.filter(item => !ids.has(item.id));
    if (rest.length === board.items.length) return;
    for (const id of ids) view.select.delete(id);
    commit(rest);
  }

  function add(items: BoardItem[]) {
    const valid = items.slice(0, MAX_ITEMS - board.items.length);
    if (!valid.length) return;
    view.select = new Set(valid.map(item => item.id));
    commit([...board.items, ...valid]);
  }

  function order(front: boolean) {
    const rest = board.items.filter(item => !view.select.has(item.id));
    const picked = view.selected();
    commit(front ? [...rest, ...picked] : [...picked, ...rest]);
  }

  function change(values: Partial<Style>) {
    Object.assign(style, values);
    if (view.select.size) {
      commit(board.items.map(item => {
        if (!view.select.has(item.id)) return item;
        const next = {...item};
        if (values.color && 'color' in next) next.color = values.color;
        if (values.fill && 'fill' in next) next.fill = values.fill;
        if (values.size && 'size' in next) next.size = values.size;
        if (values.scale && next.kind === 'text') next.scale = values.scale;
        return next;
      }));
    }
    view.draw();
  }

  function type(item: TextItem|NoteItem, fresh: boolean) {
    choose('select');
    view.edit(item, (text, height) => {
      if (!text.trim()) {
        if (!fresh) remove(new Set([item.id]));
        return;
      }
      const updated = {...item, text, height: item.kind === 'note' ? item.height : height};
      if (fresh) add([updated]);
      else {
        view.select = new Set([item.id]);
        commit(board.items.map(one => one.id === item.id ? updated : one));
      }
    });
  }

  function place(p: Point, note: boolean) {
    const color = style.color;
    const h = Math.round(TEXT_SIZES[style.scale] * LINE_HEIGHT);
    type(note ? {id: uid(), kind: 'note', text: '', x: Math.max(0, p.x - 100),
      y: Math.max(0, p.y - 80), width: 200, height: 160, color: color === 'ink' ? NOTE_COLOR : color} :
      {id: uid(), kind: 'text', text: '', x: p.x, y: Math.max(0, p.y - Math.round(h / 2)),
        width: 260, height: h, color, scale: style.scale}, true);
  }

  function visit(item: BoardItem) {
    if (item.kind === 'text' || item.kind === 'note') {
      type(item, false);
    } else if ('url' in item && boardUrl(item.url)) {
      window.open(item.url, '_blank', 'noopener');
    }
  }

  function move(items: BoardItem[], x: number, y: number) {
    const selected = items.filter(item => view.select.has(item.id));
    const {dx, dy} = allowedMove(selected, x, y);
    return dx || dy ? items.map(item =>
      view.select.has(item.id) ? moved(item, dx, dy) : item) : items;
  }

  const update = controls(panel, view, {
    choose, style: change, delete: () => remove(), reorder: order,
    duplicate: () => add(copiesOf(view.selected(), uid)),
    undo: () => history(undo, redo), redo: () => history(redo, undo), notify,
  });
  view.update = () => update(tool, style, undo.length > 0, redo.length > 0);
  choose('select');

  surface.addEventListener('pointerdown', e => {
    if (drag || view.typing || e.button === 2) return;
    const p = view.point(e);
    const handle = (e.target as Element).closest('[data-handle]')?.getAttribute('data-handle') ?? '';
    let mode: Drag['mode'] = hand || e.button === 1 ? 'hand' : tool;
    const hit = view.itemAt(e);
    if (mode === 'select') {
      if (handle) {
        mode = 'resize';
      } else if (hit) {
        if (e.shiftKey && view.select.has(hit.id)) {
          view.select.delete(hit.id);
          view.draw();
          return;
        }
        if (!e.shiftKey && !view.select.has(hit.id)) view.select.clear();
        view.select.add(hit.id);
        mode = 'move';
      } else if (!e.shiftKey) {
        view.select.clear();
      }
    } else if (mode === 'eraser') {
      if (hit) view.fading.add(hit.id);
    } else if (mode === 'hand') {
      surface.dataset['held'] = 'true';
    } else {
      view.drawing = true;
    }
    drag = {
      mode, handle, pointer: e.pointerId, id: uid(), start: p,
      screen: {x: e.clientX, y: e.clientY},
      scroll: {x: scroll.scrollLeft, y: scroll.scrollTop},
      before: board.items, box: boundsOfAll(view.selected()), points: [p.x, p.y],
    };
    surface.setPointerCapture(e.pointerId);
    view.draw();
  });

  function preview(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const {mode, start, screen, box: frame, before, id, points, handle} = drag;
    const p = view.point(e);
    const {color, fill, size} = style;
    let next: BoardItem|null = null;
    switch (mode) {
      case 'hand':
        scroll.scrollLeft = drag.scroll.x + screen.x - e.clientX;
        scroll.scrollTop = drag.scroll.y + screen.y - e.clientY;
        break;
      case 'select':
        view.marquee = rectFrom(start.x, start.y, p.x, p.y);
        break;
      case 'move':
        board.items = move(before, p.x - start.x, p.y - start.y);
        break;
      case 'resize':
        if (frame) {
          const only = view.selected()[0];
          if (handle === 'p1' || handle === 'p2') {
            board.items = before.map(item => !view.select.has(item.id) || item.kind !== 'line' ? item :
              handle === 'p1' ? {...item, x1: p.x, y1: p.y} : {...item, x2: p.x, y2: p.y});
          } else {
            const x = handle.includes('e') ? frame.x + frame.width : frame.x;
            const y = handle.includes('s') ? frame.y + frame.height : frame.y;
            const target = dragHandle(frame, handle as Handle,
              x + p.x - start.x, y + p.y - start.y,
              e.shiftKey || (view.select.size === 1 && only?.kind === 'capture'));
            board.items = before.map(item => view.select.has(item.id) ?
                resized(item, frame, target) : item);
          }
        }
        break;
      case 'eraser': {
        const hit = view.itemAt(e);
        if (hit) view.fading.add(hit.id);
        break;
      }
      case 'pen':
        if (points.length < 20000 && (points.at(-2) !== p.x || points.at(-1) !== p.y)) {
          points.push(p.x, p.y);
        }
        next = {kind: 'stroke', id, points, size, color};
        break;
      case 'line':
      case 'arrow':
        if (e.shiftKey) {
          if (Math.abs(p.x - start.x) > Math.abs(p.y - start.y)) p.y = start.y;
          else p.x = start.x;
        }
        if (Math.hypot(p.x - start.x, p.y - start.y) * view.zoom >= 3) {
          next = {kind: 'line', id, x1: start.x, x2: p.x, y1: start.y, y2: p.y,
            color, size, arrow: mode === 'arrow'};
        } else {
          board.items = before;
        }
        break;
      case 'rect':
      case 'ellipse':
      case 'diamond': {
        const area = rectFrom(start.x, start.y, p.x, p.y);
        if (e.shiftKey) area.width = area.height = Math.min(area.width, area.height);
        if (e.type === 'pointerup' && Math.max(area.width, area.height) * view.zoom < 3) {
          area.x = Math.max(0, start.x - 80);
          area.y = Math.max(0, start.y - 55);
          area.width = 160;
          area.height = 110;
        }
        next = {id, kind: mode, ...area, color, size, fill};
        break;
      }
    }
    if (next && before.length < MAX_ITEMS) board.items = [...before, next];
    view.draw();
  }

  surface.addEventListener('pointermove', preview);
  surface.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const {mode, id, before, start} = drag;
    preview(e);
    drag = null;
    view.drawing = false;
    surface.removeAttribute('data-held');
    if (mode === 'select' && view.marquee) {
      const area = view.marquee;
      for (const item of board.items) {
        if (overlaps(boundsOf(item), area)) view.select.add(item.id);
      }
      view.marquee = null;
    } else if (mode === 'note' || mode === 'text') {
      place(start, mode === 'note');
      return;
    } else if (mode === 'eraser') {
      remove(view.fading);
      view.fading.clear();
      view.draw();
      return;
    } else if (['line', 'arrow', 'ellipse', 'rect', 'diamond'].includes(mode)) {
      // Change tool and selection in the same paint. A transient empty
      // selection tears down the style bar in the middle of the stroke.
      tool = 'select';
      surface.dataset['tool'] = tool;
      view.select.clear();
      if (board.items !== before) view.select.add(id);
    }
    commit(board.items, before);
    view.draw();
  });

  function cancel() {
    if (drag) board.items = drag.before;
    drag = null;
    view.drawing = false;
    view.marquee = null;
    view.fading.clear();
    surface.removeAttribute('data-held');
    choose('select');
  }
  surface.addEventListener('pointercancel', cancel);
  surface.addEventListener('dblclick', e => {
    const item = view.itemAt(e);
    if (item) visit(item);
    else if (tool === 'select') place(view.point(e), false);
  });
  scroll.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const rect = scroll.getBoundingClientRect();
    view.zoomTo(view.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - rect.x, e.clientY - rect.y);
  }, {passive: false});
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || (e.target as Element).matches?.('input, textarea')) return;
    const key = e.key.toLowerCase();
    const command = e.ctrlKey || e.metaKey;
    if (key === 'escape') {
      cancel();
    } else if (drag) {
      return;
    } else if (key === ' ') {
      hand = true;
      surface.dataset['tool'] = 'hand';
    } else if (key === 'delete' || key === 'backspace') {
      remove();
    } else if (command && key === 'z') {
      if (e.shiftKey) history(redo, undo);
      else history(undo, redo);
    } else if (command && key === 'a') {
      choose('select');
      view.select = new Set(board.items.map(item => item.id));
      view.draw();
    } else if (command && (key === 'c' || key === 'x')) {
      const items = view.selected();
      if (!items.length) return;
      clip = {boardId: board.id, items};
      if (key === 'x') remove();
    } else if (command && key === 'v' && clip.items.length) {
      const transferable = clip.boardId === board.id ?
          clip.items : clip.items.filter(item => item.kind !== 'capture');
      if (transferable.length < clip.items.length) {
        notify(text('Pictures of pages stay on their whiteboard'));
      }
      if (!transferable.length) return;
      clip = {boardId: board.id, items: copiesOf(transferable, uid)};
      choose('select');
      add(clip.items);
    } else if (command && key === 'd') {
      add(copiesOf(view.selected(), uid));
    } else if (key === 'enter' && view.select.size === 1) {
      const item = view.selected()[0];
      if (item) visit(item);
    } else if (key.startsWith('arrow') && view.select.size) {
      const step = e.shiftKey ? 10 : 1;
      commit(move(board.items, key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0,
        key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0));
    } else if (!command && keyTool(key)) {
      choose(keyTool(key)!);
    } else {
      return;
    }
    e.preventDefault();
  }, options);

  const release = () => {
    surface.dataset['tool'] = tool;
    hand = false;
  };
  window.addEventListener('keyup', e => {
    if (e.key === ' ') release();
  }, options);
  window.addEventListener('blur', release, options);
  return () => {
    listeners.abort();
    view.dispose();
  };
}
