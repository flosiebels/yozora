// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {find, pictureFrom, pictureIn, put, titleOf} from './board_clipboard.js';
import type {Kept} from './board_clipboard.js';
import {fitted, narrowest, noteHeight} from './board_text.js';
import type {Style, Tool} from './board_tools.js';
import {controls, keyTool, openMenu} from './board_tools.js';
import type {Camera, End} from './board_view.js';
import {BoardView} from './board_view.js';
import {text} from './language.js';
import type {BoardItem, Handle, LineItem, Point, Rect, ShapeItem, Whiteboard, Written} from './whiteboard.js';
import {allowedMove, boardUrl, boundsOf, boundsOfAll, broughtIn, copiesOf, dragHandle, fine, fontOf, isShape, isWritten, LINE_HEIGHT, MAX_ITEMS, MAX_PLACES, moved, NOTE, NOTE_COLOR, overlaps, rectFrom, resized, scaled, TEXT_SIZES} from './whiteboard.js';
import {ALL_EDGES, areaOf, attached, crosses, holderAt, holdOn, holdsOthers, isLine, linedUp, loosened, pickAt, pointOn, touches} from './whiteboard_geometry.js';
import type {Edges} from './whiteboard_geometry.js';
import type {Sample} from './whiteboard_ink.js';
import {inkOf} from './whiteboard_ink.js';

const uid = () => crypto.randomUUID();

// How it feels under the hand, in points of the screen whatever the zoom.

/** This near to a line is on it. */
const REACH = 6;
/** A press that stays within this is a click. */
const STILL = 3;
/** Things that are this near to being in line are put in line. */
const SNAP = 6;
/** What is dragged this near to the edge of the view takes the board along, after a moment. */
const EDGE = 24;
const EDGE_WAIT = 250;
/** An end of an arrow this near to the middle of a thing points at its middle. */
const MIDDLE_REACH = 40;

/** Lines of new text are no longer than this, on the board. */
const HUG = 600;
/** How often what is being typed is saved: this long after the last letter, in milliseconds. */
const TYPED_WAIT = 300;
const STEPS = 100;

/** What a new thing looks like. It stays as it is from one board to the next. */
const style: Style = {color: 'ink', note: NOTE_COLOR, size: 4, fill: 'none', scale: 'm'};

/** What the board held before a change, and what was picked out. */
interface Step { items: BoardItem[]; select: ReadonlySet<string>; }

/** What is known of a board only as long as its page is open. */
interface Session {
  camera: Camera|null;
  undo: Step[];
  redo: Step[];
  /** Puts things on the board, in the editor that was opened for it last. */
  add: (items: BoardItem[]) => void;
}
const sessions = new WeakMap<Whiteboard, Session>();

function sessionOf(board: Whiteboard): Session {
  const session = sessions.get(board) ?? {camera: null, undo: [], redo: [], add: () => {}};
  sessions.set(board, session);
  return session;
}

/**
 * Takes in what was put on a board from elsewhere, whether the board is open
 * or not. None of it is undone with what was done here.
 */
export function takeIn(board: Whiteboard, added: readonly BoardItem[], underWay: readonly Step[] = []) {
  const {undo, redo} = sessionOf(board);
  const names = new Set(added.map(item => item.id));
  for (const holds of [board, ...undo, ...redo, ...underWay]) {
    holds.items = [...holds.items.filter(item => !names.has(item.id)), ...added];
  }
}

/** Forgets what was done to a board here, for it was changed elsewhere since. */
export function forget(board: Whiteboard) {
  const {undo, redo} = sessionOf(board);
  undo.length = redo.length = 0;
}

/** What an editor needs of the page it is on. */
export interface Host {
  persist: () => void;
  notify: (message: string) => void;
  /** Puts a picture into the whiteboard's folder. */
  keepPicture: (name: string, png: string) => Promise<boolean>;
  /** Has the browser paste, as its menu does. */
  paste: () => void;
}

export interface Editor {
  /** Takes in what was put on the board from elsewhere. */
  absorb: (added: readonly BoardItem[]) => void;
  /** Shows the board with what it was changed to elsewhere. */
  renew: (items: BoardItem[]) => void;
  /** Saves what is being typed. */
  keep: () => void;
  dispose: () => void;
}

/** Where the pointer is, and which keys are held with it. */
type At = Pick<PointerEvent, 'clientX'|'clientY'|'shiftKey'|'altKey'|'metaKey'>;

/** What a press turned out to be the start of. */
interface Way {
  /** Shows what it comes to with the pointer at a place on the board. */
  follow?: (p: Point, at: At, event?: PointerEvent) => void;
  /** The pointer was let go; `went` if it was more than a click. */
  drop: (went: boolean, at: At) => void;
  /** It has begun with the press, and does not wait for the pointer to go anywhere. */
  atOnce?: boolean;
  /** The board comes along when the pointer is at its edge. */
  edges?: boolean;
}

interface Drag extends Way {
  pointer: number;
  from: At;
  at: At;
  went: boolean;
  /** Since when the pointer is at the edge; 0 if it is not. */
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
  session.add = add;
  // How large text comes out is only known here, and a board may come from
  // another Mac, or from before texts were as wide as their words.
  board.items = attached(settled(board.items, fitted(board.items)));
  const view = new BoardView(panel, board);
  const surface = view.element;
  let tool: Tool = 'select';
  let hand = false;
  let drag: Drag|null = null;
  /** What is being typed in, and what undoing it goes back to. */
  let typing: {item: Written, least: number|undefined, step: Step, timer: number}|null = null;
  /** The last change by keys, to which the next may belong. */
  let nudge = {time: 0, select: view.select as ReadonlySet<string>};
  /** Where the pointer was last, for what is pasted, and where a menu was that pasted. */
  let pointer: At|null = null;
  let landing: {at: At, time: number}|null = null;
  const listeners = new AbortController();
  const options = {signal: listeners.signal};

  // ── Changes ──

  /** Keeps what the board held before a change, to go back to. */
  function remember(step: Step) {
    undo.push(step);
    if (undo.length > STEPS) undo.shift();
    redo.length = 0;
  }

  /** Makes a change of the board one that is kept, and can be undone. */
  function commit(items: BoardItem[], select: Iterable<string> = view.select, step?: Step) {
    const old = new Set(board.items);
    const next = attached(items.map(item => old.has(item) ? item : broughtIn(item)));
    const before = step ?? {items: board.items, select: view.select};
    if (settled(before.items, next) !== before.items) remember(before);
    if (settled(board.items, next) !== board.items) {
      board.items = next;
      host.persist();
    }
    nudge.time = 0;
    show(select);
  }

  /** Shows the board as it is kept, with nothing under way. */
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
    const [was, will] = [new Set(board.items), new Set(step.items)];
    to.push({items: board.items, select: view.select});
    board.items = step.items;
    host.persist();
    nudge.time = 0;
    show(step.select);
    // Something changed, and that has to be seen.
    const changed = [...was].filter(item => !will.has(item)).concat([...will].filter(item => !was.has(item)));
    if (!changed.some(item => overlaps(boundsOf(item), view.seen()))) view.reveal(boundsOfAll(changed));
  }

  function pick(ids: Iterable<string>) {
    view.select = new Set(ids);
    view.draw();
  }

  function choose(next: Tool) {
    finish();
    cancel();
    tool = next;
    if (next !== 'select' && next !== 'hand') view.select = new Set();
    view.near = null;
    view.holders = [];
    surface.style.cursor = '';
    surface.dataset['tool'] = hand ? 'hand' : next;
    view.draw();
  }

  /** Whether there is room for so many more things; says so if there is not. */
  function room(count = 1): boolean {
    if (board.items.length + count <= MAX_ITEMS) return true;
    host.notify(text('“{whiteboard}” is full. Nothing more fits on it.', {whiteboard: board.name}));
    return false;
  }

  function add(items: BoardItem[]) {
    if (!items.length || !room(items.length)) return;
    if (typing || drag) {
      // A picture that took a moment to be read. What was begun meanwhile
      // goes on, and is undone by itself.
      remember(typing ? {...typing.step} : {items: board.items, select: drag!.select});
      if (typing) typing.step.items = [...typing.step.items, ...items];
      board.items = [...board.items, ...items];
      host.persist();
      again();
      return;
    }
    commit([...board.items, ...items], items.map(item => item.id));
    if (!items.some(item => overlaps(boundsOf(item), view.seen()))) view.reveal(boundsOfAll(items));
  }

  function remove(ids: ReadonlySet<string> = view.select) {
    commit(board.items.filter(item => !ids.has(item.id)), [...view.select].filter(id => !ids.has(id)));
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

  /** The items with some of them replaced by what they have become. */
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
      // Its lines end where they did.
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

  /** What is typed in with a text in it, as large as that makes it. */
  function written(words: string): Written {
    const {item, least} = typing!;
    if (words === (item.text ?? '')) return fitted([item], least)[0]!;
    if (!isShape(item)) return fitted([{...item, text: words}], least)[0]!;
    const {text: _, ...bare} = item;
    return words ? fitted([{...bare, text: words}])[0]! : bare;
  }

  function withItem(item: BoardItem): BoardItem[] {
    if (board.items.some(({id}) => id === item.id)) return replaced([item]);
    // One that was emptied is back where it was among the others.
    const place = typing?.step.items.findIndex(({id}) => id === item.id) ?? -1;
    return place < 0 ? [...board.items, item] : board.items.toSpliced(place, 0, item);
  }

  function type(item: Written, fresh = false, at?: At) {
    choose('select');
    // A note that grew with its text gets smaller with it again.
    const grew = item.kind === 'note' && item.height > NOTE.height && item.height <= noteHeight(item);
    typing = {
      item, least: grew ? NOTE.height : undefined, timer: 0,
      step: {items: board.items, select: fresh ? view.select : new Set([item.id])},
    };
    view.select = new Set([item.id]);
    if (fresh) view.items = withItem(item);
    view.type(item, typed, left, at);
    // Where something was clicked on it is seen, and stays where it is.
    if (!at) view.reveal(boundsOf(item));
  }

  function typed() {
    if (!typing) return;
    view.items = attached(withItem(written(view.typed)));
    view.draw();
    window.clearTimeout(typing.timer);
    typing.timer = window.setTimeout(keep, TYPED_WAIT);
  }

  /** What the board holds with what has been typed so far. An empty text is nothing. */
  function soFar(words: string): BoardItem[] {
    const {item} = typing!;
    if (item.kind !== 'text' || words.trim()) return attached(withItem(written(words)));
    return board.items.filter(({id}) => id !== item.id);
  }

  function keep() {
    if (!typing) return;
    window.clearTimeout(typing.timer);
    const items = soFar(view.typed);
    if (settled(board.items, items) === board.items) return;
    board.items = items;
    host.persist();
  }

  /** The field no longer has the keyboard. If it is only the window that has not, typing goes on after. */
  function left() {
    if (document.activeElement?.matches('.wb-field')) keep();
    else finish();
  }

  function finish() {
    if (!typing) return;
    const {step, item} = typing;
    const items = soFar(view.typed.trimEnd());
    stop();
    commit(items, [item.id], step);
  }

  /** Ends typing, and leaves the board as it is. */
  function stop() {
    window.clearTimeout(typing?.timer);
    typing = null;
    view.leave();
  }

  /** Puts down a new text, or a note, and has it typed in. */
  function place(p: Point, note: boolean) {
    if (!room()) return;
    const {scale, color} = style;
    if (note) {
      const [x, y] = [grain(p.x - NOTE.width / 2), grain(p.y - NOTE.height / 2)];
      type({id: uid(), kind: 'note', text: '', x, y, ...NOTE, color: style.note, scale}, true);
    } else {
      const y = grain(p.y - TEXT_SIZES[scale] * LINE_HEIGHT / 2);
      type(fitted([{id: uid(), kind: 'text', text: '', x: grain(p.x), y, width: 4, height: 4, color, scale, hug: HUG}])[0]!, true);
    }
  }

  // ── What the pointer is on ──

  const near = (distance: number) => distance / view.camera.zoom;

  /** Things sit on whole points of the board, or on finer ones when it is looked at from near. */
  function grain(value: number): number {
    const least = view.camera.zoom <= 1 ? 1 : view.camera.zoom <= 2 ? 0.5 : 0.25;
    return Math.round(value / least) * least;
  }

  /**
   * What a press at a place takes. `item` is what a click there picks out.
   * `held` says that all that is picked out is taken: anywhere within the
   * frame around it, unless on something that is clearly meant instead. And
   * `open` that the place is only the inside of a frame around other things,
   * where a press begins to pick out some of those.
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
    const open = !held && !direct && item !== undefined && holdsOthers(item as ShapeItem, board.items);
    return {item, direct, held, open};
  }

  function hover(at: At) {
    if (drag || typing) return;
    const selecting = tool === 'select' && !hand;
    const handle = selecting ? view.handleAt(at) : null;
    surface.style.cursor = handle ? CURSORS[handle] : '';
    const {item, held} = selecting && !handle ? under(at) : {item: undefined, held: false};
    const next = item && !held ? item : null;
    const holder = tool === 'arrow' && !hand && !at.metaKey ? holderFor(view.point(at)) : undefined;
    const address = item && 'url' in item ? item.url : '';
    if (surface.title !== address) surface.title = address;
    if (next === view.near && holder === view.holders[0]) return;
    view.near = next;
    view.holders = holder ? [holder] : [];
    view.draw();
  }

  /** What could be lined up with: what is seen, but for some, and but for lines. */
  function neighbors(but: ReadonlySet<string>): Rect[] {
    const seen = view.seen();
    return board.items.filter(item => !but.has(item.id) && !isLine(item)).map(boundsOf).filter(box => overlaps(box, seen));
  }

  // ── What a press starts ──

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

  /** With the tool that picks things out. */
  function pressing(p: Point, at: At): Way {
    const handle = view.handleAt(at);
    if (handle === 'from' || handle === 'to') return aiming(handle);
    if (handle) return resizing(handle, p);
    const {item, held, open} = under(at);
    if (at.shiftKey) {
      const has = item && view.select.has(item.id);
      if (!item || (open && !has)) return surrounding(p, view.select, () => pick([...view.select, ...item ? [item.id] : []]));
      // Taking something out waits for the release: it may be the start of a move.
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

  /** Draws a rectangle around things to pick them out. */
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

  /** Moves what is picked out, or copies of it while ⌥ is held. */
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
        const edges = {...ALL_EDGES} as {-readonly [Key in keyof Edges]: Edges[Key]};
        if (at.shiftKey) {
          if (Math.abs(p.x - start.x) >= Math.abs(p.y - start.y)) [dy, edges.y] = [0, []];
          else [dx, edges.x] = [0, []];
        }
        view.guides = [];
        if (!at.metaKey && !picked.every(isLine)) {
          const by = linedUp({...box, x: box.x + dx, y: box.y + dy}, neighbors(ids), near(SNAP), edges);
          [dx, dy, view.guides] = [dx + by.dx, dy + by.dy, by.guides];
        }
        ({dx, dy} = allowedMove(picked, dx, dy));
        view.moving = true;
        if (at.altKey && board.items.length + picked.length <= MAX_ITEMS) {
          copies ??= copiesOf(picked, uid, 0);
          view.select = new Set(copies.map(item => item.id));
          view.items = attached([...board.items, ...copies.map(item => moved(item, dx, dy))]);
          return;
        }
        view.select = ids;
        // An arrow that is taken away from what it is held by is held no longer.
        view.items = dx || dy ? attached(board.items.map(item => !ids.has(item.id) ? item :
            moved(item.kind === 'line' ? loosened(item, ids) : item, dx, dy))) : board.items;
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
    // The corners of a text, and of several things, make all of it larger.
    const whole = !only || (only.kind === 'text' && handle.length === 2);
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
        let [x, y] = [grain(grip.x + p.x - start.x), grain(grip.y + p.y - start.y)];
        const others = keepShape || at.metaKey ? [] : neighbors(view.select);
        const by = linedUp({x, y, width: 0, height: 0}, others, near(SNAP), {x: edges.x.length ? [0] : [], y: edges.y.length ? [0] : []});
        [x, y] = [x + by.dx, y + by.dy];
        const to = dragHandle(from, handle, x, y, keepShape, at.altKey);
        view.guides = linedUp(to, others, 0.01, edges).guides;
        view.moving = true;
        const next = only ? one(only, to, at.altKey) : null;
        view.items = attached(replaced(next ? [next] : fitted(before.map(item => scaled(item, from, to)))));
      },
      drop: went => {
        surface.style.cursor = '';
        if (went) commit(view.items);
      },
    };

    /** A single item in its new rectangle. What its text makes of it may be larger than that. */
    function one(item: BoardItem, to: Rect, aboutMiddle: boolean): BoardItem {
      let next = whole ? scaled(item, from, to) : resized(item, from, to);
      if ((next.kind === 'text' && !whole) || next.kind === 'note') next = {...next, width: Math.max(next.width, narrowest(next))};
      [next] = fitted([next]) as [BoardItem];
      if (next.kind === 'text' && whole && next.width > 0) {
        // Large letters are set closer than small ones, so the size that was
        // reckoned is a little off.
        const box = boundsOf(next);
        [next] = fitted([scaled(next, box, {...box, width: to.width})]) as [BoardItem];
      }
      if (isLine(next) || !('x' in next)) return next;
      // The side across from the one that is dragged stays where it is.
      const {width, height} = boundsOf(next);
      const [middleX, middleY] = [to.x + (to.width - width) / 2, to.y + (to.height - height) / 2];
      return {
        ...next,
        x: fine(aboutMiddle ? middleX : west ? to.x + to.width - width : edges.x.length ? to.x : next.x),
        y: fine(aboutMiddle ? middleY : north ? to.y + to.height - height : edges.y.length ? to.y : next.y),
      };
    }
  }

  /** What would hold an arrow that ends at a place. */
  const holderFor = (p: Point) => holderAt(board.items, p.x, p.y, near(REACH));

  /** A place that is in one of eight directions from another. */
  function turned(from: Point, to: Point): Point {
    const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * Math.PI / 4;
    const length = (to.x - from.x) * Math.cos(angle) + (to.y - from.y) * Math.sin(angle);
    return {x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length};
  }

  /**
   * A line with one end put to a place, and held there by what is under it if
   * it is an arrow. One thing does not hold both ends.
   */
  function aimed(line: LineItem, end: End, p: Point, free: boolean): LineItem {
    const {from, to, ...rest} = line;
    const other = end === 'to' ? from : to;
    const holder = line.arrow && !free ? holderFor(p) : undefined;
    const [x, y] = [fine(p.x), fine(p.y)];
    const bare = {...rest, ...(end === 'to' ? {x2: x, y2: y} : {x1: x, y1: y})};
    view.holders = [holder, board.items.find(item => item.id === other?.id)].filter(item => item !== undefined);
    if (holder && holder.id === other?.id) return bare;
    const hold = holder && holdOn(holder, p.x, p.y, near(MIDDLE_REACH));
    const [first, last] = end === 'to' ? [other, hold] : [hold, other];
    return {...bare, ...(first && {from: first}), ...(last && {to: last})};
  }

  /** Where an end of a line comes from: the place on what holds it, or where it is seen. */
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
        view.items = attached(replaced([aimed(line, end, place, at.metaKey)]));
      },
      drop: went => {
        if (went) commit(view.items);
      },
    };
  }

  /** Shows something that is being drawn, over everything else. */
  function draft(item: BoardItem) {
    view.drawing = true;
    view.items = attached([...board.items, item]);
  }

  /** Keeps what was drawn, picked out so that it can be put right. */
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
      ({id, kind, ...area, width: Math.max(area.width, 4), height: Math.max(area.height, 4), color, size, fill});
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
        view.guides = now.shiftKey || now.metaKey ? [] : linedUp(area, neighbors(nothing), 0.01, {x: [0, 1], y: [0, 1]}).guides;
        draft(shape(area));
      },
      drop: went => {
        // A click puts one of an ordinary size around the pointer.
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
      follow: (p, at, event) => {
        if (event && event.type !== 'pointerdown') {
          const all = event.type === 'pointermove' ? event.getCoalescedEvents() : [];
          samples.push(...(all.length ? all : [event]).map(sample));
          // A line that goes on and on gets coarser. It does not come to an end.
          if (samples.length > MAX_PLACES) samples = samples.filter((_, index) => index % 2 === 0 || index === samples.length - 1);
        }
        const first = samples[0]!;
        // One thickness from end to end: a straight line is not a quick one.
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
      follow: (p, _, event) => {
        const places = event?.type === 'pointermove' ? event.getCoalescedEvents().map(one => view.point(one)) : [];
        for (const next of [...places, p]) {
          for (const item of board.items) {
            if (!view.fading.has(item.id) && crosses(item, last, next, near(REACH))) view.fading.add(item.id);
          }
          last = next;
        }
      },
      drop: () => remove(new Set(view.fading)),
    };
  }

  /** With the tools that put down something to be typed in. */
  function placing(note: boolean): Way {
    return {
      drop: (_, at) => {
        const p = view.point(at);
        const {item, direct} = pickAt(board.items, p.x, p.y, 0);
        // On a text that is there already, that is meant.
        if (!note && direct && item && isWritten(item) && (item.text || item.kind === 'note')) type(item, false, at);
        else place(p, note);
      },
    };
  }

  function begin(p: Point, e: PointerEvent): Way|null {
    if (hand || tool === 'hand' || e.button === 1) return panning(e);
    if (tool === 'select') return pressing(p, e);
    if (tool === 'eraser') return erasing(p);
    if (tool === 'text') return placing(false);
    if (!room()) return null;
    if (tool === 'note') return placing(true);
    if (tool === 'pen') return drawing(e);
    return tool === 'line' || tool === 'arrow' ? lining(p, e) : shaping(tool, p, e);
  }

  // ── The pointer ──

  const inField = (e: Event) => (e.target as Element).matches?.('.wb-field');

  function follow(event?: PointerEvent) {
    if (!drag) return;
    drag.went ||= Math.hypot(drag.at.clientX - drag.from.clientX, drag.at.clientY - drag.from.clientY) >= STILL;
    if (!drag.went && !drag.atOnce) return;
    drag.follow?.(view.point(drag.at), drag.at, event);
    view.draw();
  }

  function atOf(e: At): At {
    const {clientX, clientY, shiftKey, altKey, metaKey} = e;
    return {clientX, clientY, shiftKey, altKey, metaKey};
  }

  /** How far the board is to go for the pointer to be off its edge, each way. */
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
    // With ⌃ it is the other button.
    if (inField(e) || drag || e.button === 2 || (e.button === 0 && e.ctrlKey)) return;
    finish();
    const at = atOf(e);
    const {select} = view;
    view.near = null;
    const way = begin(view.point(e), e);
    if (!way) return;
    drag = {...way, pointer: e.pointerId, from: at, at, went: false, edge: 0, select};
    surface.setPointerCapture(e.pointerId);
    follow(e);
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

  /** Gives up what the pointer has begun. */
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
    if (inField(e) || typing || tool !== 'select' || hand) return;
    const handle = view.handleAt(e);
    const [only] = view.selected();
    if (only?.kind === 'text' && (handle === 'e' || handle === 'w')) {
      // A text that was given a width is as wide as its words again.
      commit(replaced(fitted([{...only, hug: only.hug ?? fine(HUG * fontOf(only) / TEXT_SIZES.m)}])));
      return;
    }
    if (handle) return;
    const {item, direct} = under(e);
    if (item && (direct || !holdsOthers(item as ShapeItem, board.items))) visit(item, e);
    else place(view.point(e), false);
  });

  /** What a double click on a thing does, and ↩ when it is picked out. */
  function visit(item: BoardItem, at?: At) {
    if (isWritten(item)) type(item, false, at);
    else if ('url' in item && boardUrl(item.url)) window.open(item.url, '_blank', 'noopener');
  }

  // Over the bars as well: a pinch there would enlarge the page with them. Only
  // tools that there is no room for are scrolled themselves.
  panel.addEventListener('wheel', e => {
    const bar = (e.target as Element).closest('.wb-menu, .wb-tools');
    if (bar && !e.ctrlKey && (bar.matches('.wb-menu') || bar.scrollWidth > bar.clientWidth)) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // A pinch arrives as ⌃ and the wheel, and is followed exactly. The steps
      // of a real wheel are far larger, and are held back.
      const most = e.ctrlKey ? 0.5 : 0.25;
      const by = Math.max(-most, Math.min(most, -e.deltaY * 0.01));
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

  /** Moves what is picked out by keys. Several presses after each other are one change. */
  function push(dx: number, dy: number) {
    const ids = view.select;
    const picked = view.selected();
    const by = allowedMove(picked, dx, dy);
    if (!by.dx && !by.dy) return;
    const items = attached(board.items.map(item => !ids.has(item.id) ? item :
        moved(item.kind === 'line' ? loosened(item, ids) : item, by.dx, by.dy)));
    const now = performance.now();
    if (now - nudge.time < 800 && nudge.select === ids) {
      board.items = items;
      host.persist();
      view.items = items;
      view.draw();
    } else {
      commit(items);
    }
    nudge = {time: now, select: view.select};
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
      // What the keys held mean may change with the pointer where it is.
      drag.at = {...drag.at, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey};
      follow();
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
      hand = true;
      surface.dataset['tool'] = 'hand';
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
      // ↩ makes a new line, so these end what is typed.
      if (e.key !== 'Escape' && e.key !== 'Tab' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return;
      finish();
    } else if (target.matches?.('input, textarea') || target.closest?.('.wb-menu') ||
        (target.matches?.('button') && [' ', 'Enter'].includes(e.key)) || !key(e)) {
      return;
    }
    e.preventDefault();
  }, options);

  const release = () => {
    hand = false;
    surface.dataset['tool'] = tool;
  };
  window.addEventListener('keyup', e => {
    if (e.key === ' ') release();
    if (!drag) return;
    drag.at = {...drag.at, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey};
    follow();
  }, options);
  window.addEventListener('blur', release, options);

  // ── The clipboard ──

  const elsewhere = (e: Event) =>
    typing !== null || drag !== null || (e.target as Element).matches?.('input, textarea');

  for (const kind of ['copy', 'cut'] as const) {
    // Without anything marked in the page there is nothing to copy as far as
    // the browser knows, unless it is told otherwise.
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
    // Never a move: what is dropped is to stay where it came from.
    if (e.dataTransfer) e.dataTransfer.dropEffect = e.dataTransfer.effectAllowed.startsWith('link') ? 'link' : 'copy';
  });
  surface.addEventListener('drop', e => {
    e.preventDefault();
    finish();
    if (e.dataTransfer) void take(e.dataTransfer, view.point(e));
  });

  /** Puts what was pasted or dropped onto the board, around a place. */
  async function take(data: DataTransfer, p: Point) {
    const found = find(data);
    if (tool !== 'select') choose('select');
    if (found.items) {
      await bring(found.items, found.board!, p);
    } else if (found.pictures) {
      await hang(found.pictures, p);
    } else if (found.address) {
      land([{id: uid(), kind: 'link', x: 0, y: 0, width: 280, url: found.address, title: titleOf(found.address)}], p);
    } else if (found.words) {
      const {color, scale} = style;
      land(fitted([{id: uid(), kind: 'text', x: 0, y: 0, width: 4, height: 4, text: found.words, color, scale, hug: HUG}]), p);
    }
  }

  /** Adds items with their middle at a place, but not right over some that are the same. */
  function land(items: BoardItem[], p: Point) {
    const box = boundsOfAll(items);
    if (!box) return;
    let [dx, dy] = [grain(p.x - box.width / 2) - box.x, grain(p.y - box.height / 2) - box.y];
    const taken = new Set(board.items.map(item => JSON.stringify(boundsOf(item))));
    const over = () => items.every(item => taken.has(JSON.stringify(boundsOf(moved(item, dx, dy)))));
    while (over()) [dx, dy] = [dx + 24, dy + 24];
    ({dx, dy} = allowedMove(items, dx, dy));
    // A picture takes a moment, and the board may have been left and opened again.
    session.add(items.map(item => moved(item, dx, dy)));
  }

  /** Things from this or another whiteboard. Their pictures are in its folder, and are copied into this one's. */
  async function bring(items: BoardItem[], from: string, p: Point) {
    const names = new Map<string, string>();
    if (from !== board.id) {
      for (const item of items) {
        if (item.kind !== 'capture' || names.has(item.image)) continue;
        const name = await keepPicture(await pictureFrom(from, item));
        if (name) names.set(item.image, name);
      }
    }
    const whole = items.filter(item => item.kind !== 'capture' || from === board.id || names.has(item.image));
    if (whole.length < items.length) host.notify(text('It could not be copied'));
    land(copiesOf(whole, uid, 0).map(item => item.kind === 'capture' ?
        {...item, image: names.get(item.image) ?? item.image} : item), p);
  }

  async function keepPicture(picture: Kept|null): Promise<string|null> {
    const name = uid() + '.png';
    return picture && await host.keepPicture(name, picture.png) ? name : null;
  }

  /** Pictures, side by side, and none larger than is easily seen. */
  async function hang(files: File[], p: Point) {
    const seen = view.seen();
    const items: BoardItem[] = [];
    let x = 0;
    for (const file of files.slice(0, 20)) {
      const picture = await pictureIn(file);
      const image = await keepPicture(picture);
      if (!picture || !image) {
        host.notify(text('It could not be copied'));
        continue;
      }
      const by = Math.min(1 / devicePixelRatio, seen.width * 0.6 / picture.width, seen.height * 0.6 / picture.height);
      const [width, height] = [Math.max(4, Math.round(picture.width * by)), Math.max(4, Math.round(picture.height * by))];
      items.push({id: uid(), kind: 'capture', x, y: 0, width, height, image, url: '', title: ''});
      x += width + 24;
    }
    land(items, p);
  }

  // ── The bars, and the page ──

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

  /** What the board was changed to elsewhere, while something may be under way here. */
  function again() {
    if (typing) typed();
    else if (drag) follow();
    else show();
  }

  return {
    absorb: added => {
      const fresh = fitted(added);
      takeIn(board, fresh, typing ? [typing.step] : []);
      again();
      if (!drag && !typing) view.reveal(boundsOfAll(fresh));
    },
    renew: items => {
      cancel();
      forget(board);
      const typedIn = (all: BoardItem[]) => all.find(({id}) => id === typing?.item.id) as Written|undefined;
      const [was, is] = [typedIn(board.items), typedIn(items)];
      board.items = attached(settled(items, fitted(items)));
      if (typing && Boolean(was) === Boolean(is) && was?.text === is?.text) {
        // Its text was not changed elsewhere, wherever it is now, and more can be typed.
        Object.assign(typing, {item: typedIn(board.items) ?? typing.item, step: {items: board.items, select: view.select}});
        typed();
      } else {
        stop();
        show();
      }
    },
    keep,
    dispose: () => {
      finish();
      cancel();
      listeners.abort();
      session.camera = view.unseen ? null : view.camera;
      view.dispose();
    },
  };
}

/** The second of two lists, or the first if there is no difference. */
function settled(before: BoardItem[], after: BoardItem[]): BoardItem[] {
  return before.length === after.length && before.every((item, index) =>
    item === after[index] || JSON.stringify(item) === JSON.stringify(after[index])) ? before : after;
}
