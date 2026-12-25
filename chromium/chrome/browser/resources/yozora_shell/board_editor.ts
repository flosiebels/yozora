// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {find, pictureIn, put, titleOf} from './board_clipboard.js';
import {fit, fitted, narrowest, ungrown} from './board_text.js';
import type {Style, Tool} from './board_tools.js';
import {controls, keyTool, openMenu} from './board_tools.js';
import type {Camera, End} from './board_view.js';
import {BoardView} from './board_view.js';
import {text} from './language.js';
import type {BoardItem, Handle, LineItem, Point, Rect, ShapeItem, TextItem, Whiteboard, Written} from './whiteboard.js';
import {allowedMove, between, boardUrl, boundsOf, boundsOfAll, broughtIn, CARD_WIDTH, copiesOf, dragHandle, fine, fontOf, heldBy, isLine, isShape, isWritten, LINE_HEIGHT, MAX_ITEMS, MAX_PLACES, moved, NOTE, NOTE_COLOR, overlaps, rectFrom, resized, scaled, SMALLEST, TEXT_SIZES} from './whiteboard.js';
import {ALL_EDGES, areaOf, attached, crosses, guidesOf, holderAt, holdOn, holdsOthers, linedUp, pickAt, pointOn, shifted, touches} from './whiteboard_geometry.js';
import type {Sample} from './whiteboard_ink.js';
import {inkOf} from './whiteboard_ink.js';

const uid = () => crypto.randomUUID();

// Distances in screen pixels, which do not depend on the zoom.

/** How close to a line a press hits it. */
const REACH = 6;
/** How far the pointer moves before a press becomes a drag. */
const STILL = 3;
/** The distance at which dragged items snap to others. */
const SNAP = 6;
/** Dragging this close to the edge of the view scrolls the board after EDGE_WAIT milliseconds. */
const EDGE = 24;
const EDGE_WAIT = 250;
/** The distance at which an end of an arrow snaps to the centre of an item, see `holdOn`. */
const MIDDLE_REACH = 40;

/** The maximum line length of new text, in board coordinates. */
const HUG = 600;
/** Typed text is saved this many milliseconds after the last keystroke. */
const TYPED_WAIT = 300;
/** The maximum number of undo steps. */
const STEPS = 100;

/** The style of new items. All boards share it. */
const style: Style = {color: 'ink', note: NOTE_COLOR, size: 4, fill: 'none', scale: 'm'};

/** An undo or redo step: the items and the selection it goes back to. */
interface Step { items: BoardItem[]; select: ReadonlySet<string>; }

/** The state of a board that is kept until the page is closed, even while another board is open. */
interface Session {
  camera: Camera|null;
  undo: Step[];
  redo: Step[];
  /** The editor of the board, or `null` while the board is not open. */
  open: {
    add: (items: BoardItem[]) => void,
    /** Items were added to the board from outside the editor. */
    came: (added: BoardItem[]) => void,
    /** The items of the board were replaced from outside the editor. */
    renewed: (before: BoardItem[]) => void,
  }|null;
}
const sessions = new WeakMap<Whiteboard, Session>();

function sessionOf(board: Whiteboard): Session {
  const session = sessions.get(board) ?? {camera: null, undo: [], redo: [], open: null};
  sessions.set(board, session);
  return session;
}

/**
 * Adds items that another window or the browser put on a board. They are added
 * to every undo step as well, so that undo does not remove them.
 */
export function takeIn(board: Whiteboard, added: readonly BoardItem[]) {
  const {undo, redo, open} = sessionOf(board);
  const fresh = fitted(added);
  const ids = new Set(fresh.map(item => item.id));
  for (const holds of [board, ...undo, ...redo]) {
    holds.items = [...holds.items.filter(item => !ids.has(item.id)), ...fresh];
  }
  open?.came(fresh);
}

/** Replaces the items of a board that was changed in another window. Its undo steps no longer apply. */
export function renew(board: Whiteboard, items: BoardItem[]) {
  const {undo, redo, open} = sessionOf(board);
  undo.length = redo.length = 0;
  const before = board.items;
  board.items = attached(fitted(items));
  open?.renewed(before);
}

/** The functions that the page provides for an editor. */
export interface Host {
  persist: () => void;
  notify: (message: string) => void;
  /** Stores a PNG in the whiteboard's folder and returns its file name, or `null` if that failed. */
  keepPicture: (png: string) => Promise<string|null>;
  /** Copies a picture of another whiteboard, with the same result. */
  copyPicture: (from: string, name: string) => Promise<string|null>;
  /** Runs the browser's Paste command. */
  paste: () => void;
}

export interface Editor {
  /** Saves the text that is being typed. */
  keep: () => void;
  dispose: () => void;
}

/** The position of the pointer in the window, and the modifier keys. */
type At = Pick<PointerEvent, 'clientX'|'clientY'|'shiftKey'|'altKey'|'metaKey'>;

/** An action that a press starts, such as moving items or drawing a line. */
interface Way {
  /**
   * Shows the action with the pointer at a point on the board. `passed` are the
   * pointer events since the last call, as the browser combines several
   * movements into one event.
   */
  follow?: (p: Point, at: At, passed: readonly PointerEvent[]) => void;
  /** Finishes the action when the pointer is released. `went` is false for a click. */
  drop: (went: boolean, at: At) => void;
  /** Whether the action starts with the press instead of the first movement. */
  atOnce?: boolean;
  /** Whether the board scrolls while the pointer is at the edge of the view. */
  edges?: boolean;
}

interface Drag extends Way {
  pointer: number;
  from: At;
  at: At;
  went: boolean;
  /** The time at which the pointer reached the edge of the view; 0 if it is not there. */
  edge: number;
  select: ReadonlySet<string>;
}

const CURSORS: Record<Handle|End, string> = {
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  nw: 'nwse-resize', se: 'nwse-resize', from: 'move', to: 'move',
};

export function editBoard(panel: HTMLElement, board: Whiteboard, host: Host): Editor {
  const session = sessionOf(board);
  const {undo, redo, camera} = session;
  // Measure all text again: fonts differ between Macs, and older versions gave
  // every text the same width.
  board.items = attached(fitted(board.items));
  const view = new BoardView(panel, board);
  const surface = view.element;
  let tool: Tool = 'select';
  let hand = false;
  let drag: Drag|null = null;
  /**
   * The item that is being edited, the item as it `was` before, its `place` in
   * the list of items (-1 for a new item), and the selection before.
   */
  let typing: {
    item: Written, was: Written|undefined, place: number, select: ReadonlySet<string>, timer: number,
  }|null = null;
  /** The time and the selection of the last move with the arrow keys, see `push`. */
  let nudge = {time: 0, select: view.select as ReadonlySet<string>};
  /** Where to paste: the last position of the pointer, or of the context menu if Paste was chosen there. */
  let pointer: At|null = null;
  let landing: {at: At, time: number}|null = null;
  const listeners = new AbortController();
  const options = {signal: listeners.signal};

  // ── Changes ──

  /** Shows items without storing them, such as during a drag. */
  function preview(items: BoardItem[]) {
    view.items = attached(items);
  }

  /** Stores the items of the board, if they differ from those it has. */
  function store(items: BoardItem[]) {
    if (same(board.items, items)) return;
    board.items = items;
    host.persist();
  }

  /** Adds an undo step. */
  function remember(step: Step) {
    if (undo.at(-1) === step) return;
    undo.push(step);
    if (undo.length > STEPS) undo.shift();
    redo.length = 0;
  }

  /** Stores a change that can be undone. Undo goes back to `step`. */
  function commit(items: BoardItem[], select: Iterable<string> = view.select,
                  step: Step = {items: board.items, select: view.select}) {
    const old = new Set(board.items);
    const next = attached(items.map(item => old.has(item) ? item : broughtIn(item)));
    if (!same(step.items, next)) remember(step);
    store(next);
    nudge.time = 0;
    show(select);
  }

  /** Shows the stored items, and removes everything that an unfinished action shows. */
  function show(select: Iterable<string> = view.select) {
    const there = new Set(board.items.map(item => item.id));
    view.items = board.items;
    view.select = new Set([...select].filter(id => there.has(id)));
    view.fading.clear();
    view.near = view.marquee = null;
    view.holders = [];
    view.guides = [];
    view.drawing = view.moving = false;
    delete surface.dataset['held'];
    view.draw();
  }

  function history(from: Step[], to: Step[]) {
    finish();
    cancel();
    const step = from.pop();
    if (!step) return;
    const changed = [...new Set(board.items).symmetricDifference(new Set(step.items))];
    to.push({items: board.items, select: view.select});
    store(step.items);
    nudge.time = 0;
    show(step.select);
    if (!view.sees(changed)) view.reveal(boundsOfAll(changed));
  }

  function pick(ids: Iterable<string>) {
    view.select = new Set(ids);
    view.draw();
  }

  /** The tool a press uses. The hand replaces the chosen one while the space bar is held. */
  const inUse = (): Tool => hand ? 'hand' : tool;

  function choose(next: Tool) {
    finish();
    cancel();
    tool = next;
    if (next !== 'select' && next !== 'hand') view.select = new Set();
    view.near = null;
    view.holders = [];
    surface.style.cursor = '';
    surface.dataset['tool'] = inUse();
    view.draw();
  }

  function hold(space: boolean) {
    hand = space;
    surface.dataset['tool'] = inUse();
  }

  /** Whether `count` more items fit on the board. Shows a message if they do not. */
  function room(count = 1): boolean {
    if (board.items.length + count <= MAX_ITEMS) return true;
    host.notify(text('“{whiteboard}” is full. Nothing more fits on it.', {whiteboard: board.name}));
    return false;
  }

  function add(items: BoardItem[]) {
    if (!items.length || !room(items.length)) return;
    if (typing || drag) {
      // A pasted picture can arrive during the next action. It gets an undo
      // step of its own, and the action goes on.
      remember(typing ? untyped() : {items: board.items, select: drag!.select});
      store([...board.items, ...items]);
      again();
      return;
    }
    commit([...board.items, ...items], items.map(item => item.id));
    if (!view.sees(items)) view.reveal(boundsOfAll(items));
  }

  function remove(ids: ReadonlySet<string> = view.select) {
    commit(board.items.filter(item => !ids.has(item.id)));
  }

  function duplicate() {
    finish();
    add(copiesOf(view.selected(), uid));
  }

  function reorder(front: boolean) {
    finish();
    const [rest, picked] = [board.items.filter(item => !view.select.has(item.id)), view.selected()];
    commit(front ? [...rest, ...picked] : [...picked, ...rest]);
  }

  /** The items of the board with new versions of some of them. */
  const replaced = (changed: readonly BoardItem[]) => {
    const byId = new Map(changed.map(item => [item.id, item]));
    return board.items.map(item => byId.get(item.id) ?? item);
  };

  function restyled(item: BoardItem, values: Partial<Style>): BoardItem {
    const next = {...item};
    if (values.color && 'color' in next) next.color = values.color;
    if (values.fill && 'fill' in next) next.fill = values.fill;
    if (values.size && 'size' in next) next.size = values.size;
    if (values.scale && isWritten(next) && (!isShape(next) || next.text || typing)) {
      const font = fontOf(next);
      next.scale = values.scale;
      delete next.font;
      // Scale the line length as well, so that the line breaks stay the same.
      if (next.kind === 'text' && next.hug) next.hug = fine(next.hug * fontOf(next) / font);
    }
    return next;
  }

  function change(values: Partial<Style>) {
    const picked = view.selected();
    const {color, ...others} = values;
    Object.assign(style, others);
    if (color) {
      const notes = picked.length ? picked.every(item => item.kind === 'note') : tool === 'note';
      style[notes ? 'note' : 'color'] = color;
    }
    if (typing) {
      typing.item = restyled(typing.item, values) as Written;
      typed();
    } else if (picked.length) {
      commit(replaced(fitted(picked.map(item => restyled(item, values)))));
    }
    view.draw();
  }

  // ── Typing ──

  /** The edited item with the given text, resized to fit it. */
  function written(words: string): Written {
    const {item} = typing!;
    if (words === (item.text ?? '')) return fit(item);
    if (!isShape(item)) return fit({...item, text: words});
    const {text: _, ...bare} = item;
    return words ? fit({...bare, text: words}) : bare;
  }

  /** The items of the board with the edited one, in its old place if it was removed. */
  function withItem(item: Written): BoardItem[] {
    if (board.items.some(({id}) => id === item.id)) return replaced([item]);
    const {place} = typing!;
    return place < 0 ? [...board.items, item] : board.items.toSpliced(place, 0, item);
  }

  const without = ({id}: Written) => board.items.filter(item => item.id !== id);

  /** The board with the typed text. A text item without text is removed. */
  function soFar(words: string): BoardItem[] {
    const {item} = typing!;
    // Not attached(): arrows would come off a text that is only being replaced.
    if (item.kind === 'text' && !words.trim()) return without(item);
    return attached(withItem(written(words)));
  }

  /** The board without the typed text. Undo goes back to this. */
  function untyped(): Step {
    const {item, was, select} = typing!;
    return {items: was ? attached(withItem(was)) : without(item), select};
  }

  function type(item: Written, at?: At) {
    choose('select');
    const place = board.items.findIndex(({id}) => id === item.id);
    const was = board.items[place] as Written|undefined;
    typing = {item: ungrown(item), was, place, select: was ? new Set([item.id]) : view.select, timer: 0};
    view.select = new Set([item.id]);
    if (!was) preview(withItem(item));
    view.type(item, typed, left, at);
    // After a click the item is in view already and must not move.
    if (!at) view.reveal(boundsOf(item));
  }

  function typed() {
    if (!typing) return;
    preview(withItem(written(view.typed)));
    view.draw();
    window.clearTimeout(typing.timer);
    typing.timer = window.setTimeout(keep, TYPED_WAIT);
  }

  function keep() {
    if (!typing) return;
    window.clearTimeout(typing.timer);
    store(soFar(view.typed));
  }

  /** Runs when the text field loses focus. If only the window lost focus, the field stays open. */
  function left() {
    if (document.activeElement?.matches('.wb-field')) keep();
    else finish();
  }

  function finish() {
    if (!typing) return;
    const {item: {id}} = typing;
    const [items, step] = [soFar(view.typed.trimEnd()), untyped()];
    stop();
    commit(items, [id], step);
  }

  /** Closes the text field without storing its text. */
  function stop() {
    window.clearTimeout(typing?.timer);
    typing = null;
    view.leave();
  }

  function newText(words: string, x = 0, y = 0): TextItem {
    const {color, scale} = style;
    return fit({id: uid(), kind: 'text', x, y, width: SMALLEST, height: SMALLEST, text: words, color, scale, hug: HUG});
  }

  /** Puts a new text or note on the board and starts typing in it. */
  function place(p: Point, note: boolean) {
    if (!room()) return;
    const {scale} = style;
    if (note) {
      const [x, y] = [grain(p.x - NOTE.width / 2), grain(p.y - NOTE.height / 2)];
      type({id: uid(), kind: 'note', x, y, ...NOTE, text: '', color: style.note, scale});
    } else {
      type(newText('', grain(p.x), grain(p.y - TEXT_SIZES[scale] * LINE_HEIGHT / 2)));
    }
  }

  // ── Hit testing ──

  const near = (distance: number) => distance / view.camera.zoom;

  /** Rounds a coordinate to a whole number, or to a fraction if the board is zoomed in. */
  function grain(value: number): number {
    const least = view.camera.zoom <= 1 ? 1 : view.camera.zoom <= 2 ? 0.5 : 0.25;
    return Math.round(value / least) * least;
  }

  /**
   * Determines what a press at a position does. `item` is the item that a click
   * selects. If `held` is true, a drag moves the selection. That is the case
   * anywhere inside its frame, unless another item is clearly meant. If `open`
   * is true, the position is inside an unfilled shape around other items, and a
   * drag starts a selection rectangle.
   */
  function under(at: At) {
    const p = view.point(at);
    const {item, direct} = pickAt(board.items, p.x, p.y, near(REACH));
    const picked = view.selected();
    const own = Boolean(item && view.select.has(item.id));
    let held = own;
    if (!own && picked.length && view.inFrame(at)) {
      const box = boundsOfAll(picked)!;
      const onTop = () => !board.items.slice(board.items.indexOf(item!)).some(({id}) => view.select.has(id));
      const meant = item && (isLine(item) || areaOf(item) < box.width * box.height || (direct && onTop()));
      held = !meant;
    }
    const open = !held && !direct && item !== undefined && holdsOthers(item, board.items);
    return {item, direct, held, open};
  }

  function hover(at: At) {
    if (drag || typing) return;
    const selecting = inUse() === 'select';
    const handle = selecting ? view.handleAt(at) : null;
    surface.style.cursor = handle ? CURSORS[handle] : '';
    const {item, held} = selecting && !handle ? under(at) : {item: undefined, held: false};
    const next = item && !held ? item : null;
    const holder = inUse() === 'arrow' && !at.metaKey ? holderFor(view.point(at)) : undefined;
    const address = item && 'url' in item ? item.url : '';
    if (surface.title !== address) surface.title = address;
    if (next === view.near && holder === view.holders[0]) return;
    view.near = next;
    view.holders = holder ? [holder] : [];
    view.draw();
  }

  /** The bounds of the items to snap to: the visible ones, except for lines and the items in `but`. */
  function neighbors(but: ReadonlySet<string>): Rect[] {
    const seen = view.seen();
    return board.items.filter(item => !but.has(item.id) && !isLine(item)).map(boundsOf).filter(box => overlaps(box, seen));
  }

  // ── Pointer actions ──

  const nothing: ReadonlySet<string> = new Set();

  function panning(from: At): Way {
    let last = from;
    surface.dataset['held'] = 'true';
    return {
      atOnce: true,
      follow: (_, at) => {
        view.pan(last.clientX - at.clientX, last.clientY - at.clientY);
        last = at;
      },
      drop: () => {
        delete surface.dataset['held'];
      },
    };
  }

  /** Starts an action with the selection tool. */
  function pressing(p: Point, at: At): Way {
    const handle = view.handleAt(at);
    if (handle === 'from' || handle === 'to') return aiming(handle);
    if (handle) return resizing(handle, p);
    const {item, held, open} = under(at);
    if (at.shiftKey) {
      const has = item && view.select.has(item.id);
      if (!item || (open && !has)) return surrounding(p, view.select, () => pick([...view.select, ...item ? [item.id] : []]));
      // Deselect the item on release only, as this can be the start of a drag.
      if (has) return moving(p, () => pick([...view.select].filter(id => id !== item.id)));
      pick([...view.select, item.id]);
      return moving(p, () => {});
    }
    const click = () => pick(item ? [item.id] : []);
    if (held) return moving(p, click);
    if (!item || open) return surrounding(p, nothing, click);
    pick([item.id]);
    return moving(p, () => {});
  }

  /** Selects items with a rectangle, in addition to those in `kept`. */
  function surrounding(start: Point, kept: ReadonlySet<string>, click: () => void): Way {
    pick(kept);
    return {
      edges: true,
      follow: p => {
        const area = rectFrom(start.x, start.y, p.x, p.y);
        view.marquee = area;
        view.select = new Set([...kept, ...board.items.filter(item => touches(item, area)).map(item => item.id)]);
      },
      drop: went => {
        if (!went) click();
      },
    };
  }

  /** Moves the selected items, or copies of them while ⌥ is held. */
  function moving(start: Point, click: () => void): Way {
    const ids = view.select;
    let copies: BoardItem[]|null = null;
    return {
      edges: true,
      follow: (p, at) => {
        const picked = board.items.filter(item => ids.has(item.id));
        const box = boundsOfAll(picked);
        if (!box) return;
        let [dx, dy] = [grain(box.x + p.x - start.x) - box.x, grain(box.y + p.y - start.y) - box.y];
        const edges = {...ALL_EDGES};
        if (at.shiftKey) {
          if (Math.abs(p.x - start.x) >= Math.abs(p.y - start.y)) [dy, edges.y] = [0, []];
          else [dx, edges.x] = [0, []];
        }
        view.guides = [];
        if (!at.metaKey && !picked.every(isLine)) {
          const others = neighbors(ids);
          const by = linedUp({...box, x: box.x + dx, y: box.y + dy}, others, near(SNAP), edges);
          [dx, dy] = [dx + by.dx, dy + by.dy];
          view.guides = guidesOf({...box, x: box.x + dx, y: box.y + dy}, others, edges);
        }
        ({dx, dy} = allowedMove(picked, dx, dy));
        view.moving = true;
        if (at.altKey && board.items.length + picked.length <= MAX_ITEMS) {
          copies ??= copiesOf(picked, uid, 0);
          view.select = new Set(copies.map(item => item.id));
          preview([...board.items, ...copies.map(item => moved(item, dx, dy))]);
          return;
        }
        view.select = ids;
        preview(shifted(board.items, ids, dx, dy));
      },
      drop: went => {
        if (went) commit(view.items);
        else click();
      },
    };
  }

  function resizing(handle: Handle, start: Point): Way {
    const before = view.selected();
    const from = boundsOfAll(before)!;
    const only = before.length === 1 ? before[0]! : null;
    // The corners of a text and of several items scale them as a whole.
    const whole = !only || (only.kind === 'text' && handle.length === 2);
    // Keep notes and texts at least as wide as their longest word.
    const least = only?.kind === 'note' || (only?.kind === 'text' && !whole) ? narrowest(only) : 0;
    const [west, north] = [handle.includes('w'), handle.includes('n')];
    const edges = {
      x: west ? [0] : handle.includes('e') ? [1] : [], y: north ? [0] : handle.includes('s') ? [1] : [],
    };
    const grip = {x: west ? from.x : from.x + from.width, y: north ? from.y : from.y + from.height};
    surface.style.cursor = CURSORS[handle];
    return {
      edges: true,
      follow: (p, at) => {
        const keepShape = whole || only.kind === 'capture' || at.shiftKey;
        const [x, y] = [grain(grip.x + p.x - start.x), grain(grip.y + p.y - start.y)];
        const others = keepShape || at.metaKey ? [] : neighbors(view.select);
        const by = linedUp({x, y, width: 0, height: 0}, others, near(SNAP), edges);
        const to = dragHandle(from, handle, x + by.dx, y + by.dy, keepShape, at.altKey);
        view.guides = guidesOf(to, others, edges);
        view.moving = true;
        preview(replaced(only ? [one(only, to, at.altKey)] : fitted(before.map(item => scaled(item, from, to)))));
      },
      drop: went => {
        surface.style.cursor = '';
        if (went) commit(view.items);
      },
    };

    /** Resizes a single item. The result can be larger than `to`, so that the text fits. */
    function one(item: BoardItem, to: Rect, aboutMiddle: boolean): BoardItem {
      let next = whole ? scaled(item, from, to) : resized(item, from, to);
      if (isWritten(next)) next = {...next, width: Math.max(next.width, least)};
      next = fit(next);
      if (next.kind === 'text' && whole) {
        // Letter spacing changes with the font size, so the width is slightly
        // off after scaling. Correct it.
        const box = boundsOf(next);
        next = fit(scaled(next, box, {...box, width: to.width}));
      }
      if (isLine(next)) return next;
      // Keep the opposite side in place.
      const {width, height} = boundsOf(next);
      const [middleX, middleY] = [to.x + (to.width - width) / 2, to.y + (to.height - height) / 2];
      return {
        ...next,
        x: fine(aboutMiddle ? middleX : west ? to.x + to.width - width : edges.x.length ? to.x : next.x),
        y: fine(aboutMiddle ? middleY : north ? to.y + to.height - height : edges.y.length ? to.y : next.y),
      };
    }
  }

  /** The item to which an arrow's end at a point is attached. */
  const holderFor = (p: Point) => holderAt(board.items, p.x, p.y, near(REACH));

  /** Moves `to` so that its direction from `from` is a multiple of 45°. */
  function turned(from: Point, to: Point): Point {
    const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * Math.PI / 4;
    const length = (to.x - from.x) * Math.cos(angle) + (to.y - from.y) * Math.sin(angle);
    return {x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length};
  }

  /**
   * Moves an end of a line to a point. Arrows are attached to the item there,
   * unless `free` is true. An arrow with both ends on the same item is not
   * attached at all.
   */
  function aimed(line: LineItem, end: End, p: Point, free: boolean): LineItem {
    const other = end === 'to' ? line.from : line.to;
    const holder = line.arrow && !free ? holderFor(p) : undefined;
    const [x, y] = [fine(p.x), fine(p.y)];
    const next = {...line, ...(end === 'to' ? {x2: x, y2: y} : {x1: x, y1: y})};
    view.holders = [holder, board.items.find(item => item.id === other?.id)].filter(item => item !== undefined);
    if (holder && holder.id === other?.id) return heldBy(next);
    const hold = holder && holdOn(holder, p.x, p.y, near(MIDDLE_REACH));
    return end === 'to' ? heldBy(next, other, hold) : heldBy(next, hold, other);
  }

  /** The position of the attachment at an end of a line, or the end itself if it is not attached. */
  function rootOf(line: LineItem, end: End): Point {
    const hold = line[end];
    const holder = hold && board.items.find(item => item.id === hold.id);
    return holder ? pointOn(holder, hold) : end === 'to' ? {x: line.x2, y: line.y2} : {x: line.x1, y: line.y1};
  }

  /** Drags one end of a line. */
  function aiming(end: End): Way {
    const line = view.selected()[0] as LineItem;
    const root = rootOf(line, end === 'to' ? 'from' : 'to');
    return {
      edges: true,
      follow: (p, at) => {
        const place = at.shiftKey ? turned(root, p) : p;
        preview(replaced([aimed(line, end, place, at.metaKey)]));
      },
      drop: went => {
        if (went) commit(view.items);
      },
    };
  }

  /** Shows an item that is being drawn, in front of all others. */
  function draft(item: BoardItem) {
    view.drawing = true;
    preview([...board.items, item]);
  }

  /** Stores the new item and selects it, so that it can be adjusted. */
  function drawn(id: string) {
    const items = view.items;
    choose('select');
    commit(items, [id]);
  }

  function lining(start: Point, at: At): Way {
    const id = uid();
    const {color, size} = style;
    const [x, y] = [fine(start.x), fine(start.y)];
    const empty: LineItem = {id, kind: 'line', x1: x, y1: y, x2: x, y2: y, color, size, arrow: tool === 'arrow'};
    const line = aimed(empty, 'from', start, at.metaKey);
    const root = rootOf(line, 'from');
    return {
      edges: true,
      follow: (p, now) => draft(aimed(line, 'to', now.shiftKey ? turned(root, p) : p, now.metaKey)),
      drop: went => {
        if (went) drawn(id);
      },
    };
  }

  function shaping(kind: ShapeItem['kind'], start: Point, at: At): Way {
    const id = uid();
    const {color, size, fill} = style;
    const corner = (p: Point, now: At) => {
      const [x, y] = [grain(p.x), grain(p.y)];
      const by = linedUp({x, y, width: 0, height: 0}, now.metaKey ? [] : neighbors(nothing), near(SNAP), {x: [0], y: [0]});
      return {x: x + by.dx, y: y + by.dy};
    };
    const first = corner(start, at);
    const shape = (area: Rect): ShapeItem =>
      ({id, kind, ...area, width: Math.max(area.width, SMALLEST), height: Math.max(area.height, SMALLEST), color, size, fill});
    return {
      edges: true,
      follow: (p, now) => {
        const last = now.shiftKey ? p : corner(p, now);
        let [width, height] = [last.x - first.x, last.y - first.y];
        if (now.shiftKey) {
          const side = grain(Math.max(Math.abs(width), Math.abs(height)));
          [width, height] = [width < 0 ? -side : side, height < 0 ? -side : side];
        }
        const area = now.altKey ? rectFrom(first.x - width, first.y - height, first.x + width, first.y + height) :
            rectFrom(first.x, first.y, first.x + width, first.y + height);
        view.guides = now.shiftKey || now.metaKey ? [] : guidesOf(area, neighbors(nothing), {x: [0, 1], y: [0, 1]});
        draft(shape(area));
      },
      drop: went => {
        // A click adds a shape of the default size around the pointer.
        if (!went) draft(shape({x: grain(start.x - 80), y: grain(start.y - 55), width: 160, height: 110}));
        drawn(id);
      },
    };
  }

  function drawing(e: PointerEvent): Way {
    const id = uid();
    const {color, size} = style;
    const {zoom} = view.camera;
    const sample = (from: PointerEvent): Sample =>
      ({...view.point(from), time: from.timeStamp, force: from.pointerType === 'pen' ? from.pressure : 0});
    let samples = [sample(e)];
    return {
      atOnce: true,
      follow: (p, at, passed) => {
        samples.push(...passed.map(sample));
        // Thin out a very long stroke instead of ending it.
        if (samples.length > MAX_PLACES) samples = samples.filter((_, index) => index % 2 === 0 || index === samples.length - 1);
        const first = samples[0]!;
        // A straight line has the same thickness everywhere.
        const line = at.shiftKey ? {points: [first.x, first.y, p.x, p.y].map(fine), widths: [1, 1]} : inkOf(samples, zoom);
        draft({id, kind: 'stroke', ...line, color, size});
      },
      drop: () => commit(view.items, []),
    };
  }

  function erasing(start: Point): Way {
    let last = start;
    return {
      atOnce: true,
      follow: (p, _, passed) => {
        for (const next of [...passed.map(event => view.point(event)), p]) {
          for (const item of board.items) {
            if (!view.fading.has(item.id) && crosses(item, last, next, near(REACH))) view.fading.add(item.id);
          }
          last = next;
        }
      },
      drop: () => remove(new Set(view.fading)),
    };
  }

  /** Adds a text or a note where the pointer is released. */
  function placing(note: boolean): Way {
    return {
      drop: (_, at) => {
        const p = view.point(at);
        const {item, direct} = pickAt(board.items, p.x, p.y, 0);
        // Edit an existing text instead of adding one on top of it.
        if (!note && direct && item && isWritten(item) && (item.text || item.kind === 'note')) type(item, at);
        else place(p, note);
      },
    };
  }

  function begin(p: Point, e: PointerEvent): Way|null {
    const used = inUse();
    if (used === 'hand' || e.button === 1) return panning(e);
    if (used === 'select') return pressing(p, e);
    if (used === 'eraser') return erasing(p);
    if (used === 'text') return placing(false);
    if (!room()) return null;
    if (used === 'note') return placing(true);
    if (used === 'pen') return drawing(e);
    return used === 'line' || used === 'arrow' ? lining(p, e) : shaping(used, p, e);
  }

  // ── Pointer events ──

  const inField = (e: Event) => (e.target as Element).matches?.('.wb-field');

  function follow(event?: PointerEvent) {
    if (!drag) return;
    drag.went ||= Math.hypot(drag.at.clientX - drag.from.clientX, drag.at.clientY - drag.from.clientY) >= STILL;
    if (!drag.went && !drag.atOnce) return;
    const all = event?.type === 'pointermove' ? event.getCoalescedEvents() : [];
    drag.follow?.(view.point(drag.at), drag.at, all.length || !event ? all : [event]);
    view.draw();
  }

  function atOf(e: At): At {
    const {clientX, clientY, shiftKey, altKey, metaKey} = e;
    return {clientX, clientY, shiftKey, altKey, metaKey};
  }

  /** How far the pointer is within or beyond the edge of the view, which sets the scrolling speed. */
  function beyond({clientX, clientY}: At): Point {
    const {left, top, right, bottom} = surface.getBoundingClientRect();
    const by = (at: number, start: number, end: number) =>
      at < start + EDGE ? Math.max(at - start - EDGE, -2 * EDGE) : at > end - EDGE ? Math.min(at - end + EDGE, 2 * EDGE) : 0;
    return {x: by(clientX, left, right), y: by(clientY, top, bottom)};
  }

  function watchEdge() {
    if (!drag?.edges || !drag.went) return;
    const {x, y} = beyond(drag.at);
    if (!x && !y) {
      drag.edge = 0;
    } else if (!drag.edge) {
      const since = drag.edge = performance.now();
      let last = since;
      const step = (now: number) => {
        if (drag?.edge !== since) return;
        if (now - since > EDGE_WAIT) {
          const by = beyond(drag.at);
          const share = Math.min(now - last, 50) * 0.02;
          view.pan(by.x * share, by.y * share);
          follow();
        }
        last = now;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  surface.addEventListener('pointerdown', e => {
    // On a Mac, a click with ⌃ is a right click.
    if (inField(e) || drag || e.button === 2 || (e.button === 0 && e.ctrlKey)) return;
    finish();
    const at = atOf(e);
    const {select} = view;
    view.near = null;
    const way = begin(view.point(e), e);
    if (!way) return;
    drag = {...way, pointer: e.pointerId, from: at, at, went: false, edge: 0, select};
    surface.setPointerCapture(e.pointerId);
    follow();
    view.draw();
  });
  surface.addEventListener('pointermove', e => {
    pointer = atOf(e);
    if (!drag) {
      hover(e);
    } else if (drag.pointer === e.pointerId) {
      drag.at = pointer;
      follow(e);
      watchEdge();
    }
  });
  surface.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.at = atOf(e);
    follow(e);
    const {went, drop, at} = drag;
    drag = null;
    drop(went, at);
    if (!typing) show();
    hover(e);
  });
  surface.addEventListener('pointerleave', () => {
    pointer = null;
    if (drag || (!view.near && !view.holders.length)) return;
    view.near = null;
    view.holders = [];
    view.draw();
  });

  /** Cancels the current pointer action. Returns false if there is none. */
  function cancel(): boolean {
    if (!drag) return false;
    const {select, pointer: id} = drag;
    drag = null;
    if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
    surface.style.cursor = '';
    show(select);
    return true;
  }
  surface.addEventListener('pointercancel', cancel);

  surface.addEventListener('dblclick', e => {
    if (inField(e) || typing || inUse() !== 'select') return;
    const handle = view.handleAt(e);
    const [only] = view.selected();
    if (only?.kind === 'text' && (handle === 'e' || handle === 'w')) {
      // Reset a fixed width, so that the text is as wide as its longest line.
      commit(replaced(fitted([{...only, hug: only.hug ?? fine(HUG * fontOf(only) / TEXT_SIZES.m)}])));
      return;
    }
    if (handle) return;
    const {item, direct} = under(e);
    if (item && (direct || !holdsOthers(item, board.items))) visit(item, e);
    else place(view.point(e), false);
  });

  /** Handles a double click on an item, and ↩ if it is selected: edits its text or opens its address. */
  function visit(item: BoardItem, at?: At) {
    if (isWritten(item)) type(item, at);
    else if ('url' in item && boardUrl(item.url)) window.open(item.url, '_blank', 'noopener');
  }

  // Include the toolbars, where a pinch would zoom the page otherwise. Only
  // menus and tools that do not fit into the window scroll themselves.
  panel.addEventListener('wheel', e => {
    const bar = (e.target as Element).closest('.wb-menu, .wb-tools');
    if (bar && !e.ctrlKey && (bar.matches('.wb-menu') || bar.scrollWidth > bar.clientWidth)) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // A pinch is reported as a wheel event with ⌃, in small steps. Those of a
      // mouse wheel are much larger and need a lower limit.
      const most = e.ctrlKey ? 0.5 : 0.25;
      const by = between(-e.deltaY * 0.01, -most, most);
      view.zoomTo(view.camera.zoom * Math.exp(by), e);
    } else {
      const line = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      view.pan(e.deltaX * line, e.deltaY * line);
    }
    if (drag) follow();
    else if (surface.contains(e.target as Node)) hover(e);
  }, {passive: false});

  surface.addEventListener('contextmenu', e => {
    if (inField(e)) return;
    e.preventDefault();
    if (drag) return;
    finish();
    if (tool !== 'select') choose('select');
    const {item, held} = under(e);
    if (!held) pick(item ? [item.id] : []);
    const at = atOf(e);
    const some = view.select.size > 0;
    const edit = (command: 'cut'|'copy') => () => document.execCommand(command);
    openMenu(panel, {x: e.clientX, y: e.clientY}, [
      [
        ...(some ? [{label: text('Cut'), run: edit('cut')}, {label: text('Copy'), run: edit('copy')}] : []),
        {label: text('Paste'), run: () => {
          landing = {at, time: performance.now()};
          host.paste();
        }},
        ...(some ? [{label: text('Duplicate'), run: duplicate}] : []),
      ],
      some ? [
        {label: text('Bring to front'), run: () => reorder(true)},
        {label: text('Send to back'), run: () => reorder(false)},
      ] : board.items.length ? [
        {label: text('Select all'), run: selectAll}, {label: text('Show everything'), run: () => view.fit()},
      ] : [],
      some ? [{label: text('Delete'), run: () => remove()}] : [],
    ]);
  });

  // ── The keyboard ──

  function selectAll() {
    choose('select');
    pick(board.items.map(item => item.id));
  }

  /** Moves the selection with the arrow keys. Presses in quick succession share one undo step. */
  function push(dx: number, dy: number) {
    const ids = view.select;
    const by = allowedMove(view.selected(), dx, dy);
    if (!by.dx && !by.dy) return;
    const now = performance.now();
    const goesOn = now - nudge.time < 800 && nudge.select === ids;
    commit(shifted(board.items, ids, by.dx, by.dy), ids, goesOn ? undo.at(-1) : undefined);
    nudge = {time: now, select: view.select};
  }

  /** Updates the current pointer action after a modifier key was pressed or released. */
  function withKeys({shiftKey, altKey, metaKey}: KeyboardEvent) {
    if (!drag) return;
    drag.at = {...drag.at, shiftKey, altKey, metaKey};
    follow();
  }

  function key(e: KeyboardEvent): boolean {
    const name = e.key.toLowerCase();
    const command = e.ctrlKey || e.metaKey;
    if (name === 'escape') {
      if (cancel()) return true;
      if (tool !== 'select') choose('select');
      else pick([]);
      return true;
    }
    if (drag) {
      withKeys(e);
      return name === ' ';
    }
    if (command) {
      const zoom = name === '+' || name === '=' ? 1 : name === '-' ? -1 : name === '0' ? 0 : null;
      if (zoom !== null) view.changeZoom(zoom);
      else if (name === 'z' && e.shiftKey) history(redo, undo);
      else if (name === 'z') history(undo, redo);
      else if (name === 'a') selectAll();
      else if (name === 'd') duplicate();
      else return false;
      return true;
    }
    const [only, more] = view.selected();
    if (name === ' ') {
      hold(true);
      surface.style.cursor = '';
    } else if (name === 'delete' || name === 'backspace') {
      remove();
    } else if (name === 'enter') {
      if (!only || more) return false;
      visit(only);
    } else if (name.startsWith('arrow')) {
      const by = e.shiftKey ? 10 : 1;
      const [dx, dy] = [name === 'arrowleft' ? -1 : name === 'arrowright' ? 1 : 0, name === 'arrowup' ? -1 : name === 'arrowdown' ? 1 : 0];
      if (only) push(dx * by, dy * by);
      else view.pan(dx * 60, dy * 60);
    } else if (e.shiftKey && e.code === 'Digit1') {
      view.fit();
    } else if (!e.altKey && keyTool(name)) {
      choose(keyTool(name)!);
    } else {
      return false;
    }
    return true;
  }

  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing) return;
    const target = e.target as Element;
    if (inField(e)) {
      // ↩ inserts a line break. Escape, Tab and ⌘↩ end typing.
      if (e.key !== 'Escape' && e.key !== 'Tab' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return;
      finish();
    } else if (target.matches?.('input, textarea') || target.closest?.('.wb-menu') ||
        (target.matches?.('button') && [' ', 'Enter'].includes(e.key)) || !key(e)) {
      return;
    }
    e.preventDefault();
  }, options);

  window.addEventListener('keyup', e => {
    if (e.key === ' ') hold(false);
    withKeys(e);
  }, options);
  window.addEventListener('blur', () => hold(false), options);

  // ── The clipboard ──

  const elsewhere = (e: Event) =>
    typing !== null || drag !== null || (e.target as Element).matches?.('input, textarea');

  for (const kind of ['copy', 'cut'] as const) {
    // The browser disables Copy and Cut if no text is selected in the page.
    // Cancelling this event enables them.
    document.addEventListener(('before' + kind) as 'copy', e => {
      if (!elsewhere(e) && view.select.size) e.preventDefault();
    }, options);
    document.addEventListener(kind, e => {
      if (elsewhere(e) || !view.select.size || !e.clipboardData) return;
      e.preventDefault();
      put(e.clipboardData, board.id, view.selected());
      if (kind === 'cut') remove();
    }, options);
  }
  document.addEventListener('paste', e => {
    if (elsewhere(e) || !e.clipboardData) return;
    e.preventDefault();
    const at = landing && performance.now() - landing.time < 1000 ? landing.at : pointer;
    landing = null;
    void take(e.clipboardData, at ? view.point(at) : view.center());
  }, options);
  surface.addEventListener('dragover', e => {
    e.preventDefault();
    // Never request a move, which would remove the data from its source.
    if (e.dataTransfer) e.dataTransfer.dropEffect = e.dataTransfer.effectAllowed.startsWith('link') ? 'link' : 'copy';
  });
  surface.addEventListener('drop', e => {
    e.preventDefault();
    finish();
    if (e.dataTransfer) void take(e.dataTransfer, view.point(e));
  });

  /** Adds pasted or dropped data to the board, centred on a point. */
  async function take(data: DataTransfer, p: Point) {
    const found = find(data);
    if (tool !== 'select') choose('select');
    if (found.items) {
      await bring(found.items, found.board!, p);
    } else if (found.pictures) {
      await hang(found.pictures, p);
    } else if (found.address) {
      const [url, title] = [found.address, titleOf(found.address)];
      land([{id: uid(), kind: 'link', x: 0, y: 0, width: CARD_WIDTH, url, title}], p);
    } else if (found.words) {
      land([newText(found.words)], p);
    }
  }

  /** Adds items centred on a point. Shifts them if they would exactly cover existing ones. */
  function land(items: BoardItem[], p: Point) {
    const box = boundsOfAll(items);
    if (!box) return;
    let [dx, dy] = [grain(p.x - box.width / 2) - box.x, grain(p.y - box.height / 2) - box.y];
    const taken = new Set(board.items.map(item => JSON.stringify(boundsOf(item))));
    const over = () => items.every(item => taken.has(JSON.stringify(boundsOf(moved(item, dx, dy)))));
    while (over()) [dx, dy] = [dx + 24, dy + 24];
    ({dx, dy} = allowedMove(items, dx, dy));
    // Reading a picture takes a moment. The board may have been closed since,
    // or opened again in another editor.
    (session.open?.add ?? add)(items.map(item => moved(item, dx, dy)));
  }

  /** Adds items from this or another whiteboard. Every whiteboard has picture files of its own, so copy those first. */
  async function bring(items: BoardItem[], from: string, p: Point) {
    const names = new Map<string, string>();
    if (from !== board.id) {
      for (const item of items) {
        if (item.kind !== 'capture' || names.has(item.image)) continue;
        const name = await host.copyPicture(from, item.image);
        if (name) names.set(item.image, name);
      }
    }
    const whole = items.filter(item => item.kind !== 'capture' || from === board.id || names.has(item.image));
    if (whole.length < items.length) host.notify(text('It could not be copied'));
    land(copiesOf(whole, uid, 0).map(item => item.kind === 'capture' ?
        {...item, image: names.get(item.image) ?? item.image} : item), p);
  }

  /** Adds pictures side by side, scaled down to fit into the view. */
  async function hang(files: File[], p: Point) {
    const seen = view.seen();
    const items: BoardItem[] = [];
    let x = 0;
    for (const file of files.slice(0, 20)) {
      const picture = await pictureIn(file);
      const image = picture && await host.keepPicture(picture.png);
      if (!image) {
        host.notify(text('It could not be copied'));
        continue;
      }
      const by = Math.min(1 / devicePixelRatio, seen.width * 0.6 / picture.width, seen.height * 0.6 / picture.height);
      const [width, height] = [picture.width, picture.height].map(side => Math.max(SMALLEST, Math.round(side * by))) as [number, number];
      items.push({id: uid(), kind: 'capture', x, y: 0, width, height, image, url: '', title: ''});
      x += width + 24;
    }
    land(items, p);
  }

  // ── Toolbars and camera ──

  const update = controls(panel, view, {
    choose, style: change, delete: () => {
      finish();
      remove();
    }, reorder, duplicate, undo: () => history(undo, redo), redo: () => history(redo, undo), notify: host.notify,
  });
  view.update = () => update(tool, style, undo.length > 0, redo.length > 0);
  choose('select');
  if (camera) {
    view.camera = camera;
    view.draw();
  } else {
    view.fit();
  }

  // ── Changes from outside ──

  /** Shows the changed board. An action that is under way goes on. */
  function again() {
    if (typing) typed();
    else if (drag) follow();
    else show();
  }

  session.open = {
    add,
    came: added => {
      again();
      if (!drag && !typing) view.reveal(boundsOfAll(added));
    },
    renewed: before => {
      cancel();
      const typedIn = (items: BoardItem[]) => items.find(({id}) => id === typing?.item.id) as Written|undefined;
      const [was, is] = [typedIn(before), typedIn(board.items)];
      if (typing && Boolean(was) === Boolean(is) && was?.text === is?.text) {
        // Its text was not changed, so typing can go on.
        const [item, place] = is ? [ungrown(is), board.items.indexOf(is)] : [typing.item, -1];
        Object.assign(typing, {item, was: is, place});
        typed();
      } else {
        stop();
        show();
      }
    },
  };

  return {
    keep,
    dispose: () => {
      finish();
      cancel();
      listeners.abort();
      session.camera = view.unseen ? null : view.camera;
      // The session outlives the editor and must not keep it in memory.
      session.open = null;
      view.dispose();
    },
  };
}

/** Whether two lists of items have the same contents. */
const same = (a: readonly BoardItem[], b: readonly BoardItem[]): boolean =>
  a.length === b.length && a.every((item, index) => item === b[index] || JSON.stringify(item) === JSON.stringify(b[index]));
