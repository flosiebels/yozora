// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {roomOf} from './board_text.js';
import type {BoardItem, CaptureItem, Handle, LinkItem, NoteItem, Point, Rect, ShapeItem, Whiteboard, Written} from './whiteboard.js';
import {between, boundsOf, boundsOfAll, cut, fontOf, handlesOf, imageAddress, isLine, isShape, isWritten, MAX_TEXT, MIDDLE, NOTE_PADDING, onBoard, overlaps, siteOf, zoomStep, zoomToFit, ZOOM_LEAST, ZOOM_MOST} from './whiteboard.js';
import type {Guide} from './whiteboard_geometry.js';
import {grown, halfOf, within} from './whiteboard_geometry.js';
import {strokePath} from './whiteboard_ink.js';
import {arrowHead, letteringIn, linePath, shapePath, TINT} from './whiteboard_svg.js';

export function glyph(name: string) {
  const icons = document.querySelector<HTMLTemplateElement>('#board-icons')!;
  return icons.content.querySelector<SVGElement>('[data-icon="' + name + '"]')!.cloneNode(true) as SVGElement;
}

export function box(parent: Element, style: string) {
  const el = document.createElement('div');
  el.className = style;
  parent.append(el);
  return el;
}

function svg<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, style = ''): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (style) el.setAttribute('class', style);
  parent.append(el);
  return el;
}

function place(el: HTMLElement|SVGElement, rect: Rect) {
  el.style.left = rect.x + 'px';
  el.style.top = rect.y + 'px';
  el.style.width = rect.width + 'px';
  el.style.height = rect.height + 'px';
}

/** A board colour as CSS. */
export const ink = (color: string) => color === 'ink' ? 'currentColor' : color;

/** The text colour of a note or a shape as CSS; empty for the board's own text colour. */
const letteringOf = (item: NoteItem|ShapeItem) => letteringIn(item, 'var(--yz-page)', '');

// ─── Items ───────────────────────────────────────────────────────────────────

/** Creates the element of a page's card. */
function card(item: LinkItem) {
  const el = document.createElement('div');
  el.className = 'wb-item wb-card';
  const icon = document.createElement('span');
  icon.className = 'favicon';
  const fallback = glyph('Globe');
  fallback.classList.add('favicon-fallback');
  icon.append(fallback);
  if (location.protocol === 'chrome:') {
    const image = new Image();
    image.alt = '';
    image.draggable = false;
    image.onload = () => icon.replaceChildren(image);
    image.src = 'chrome://favicon2/?size=16&scaleFactor=2x&pageUrl=' +
        encodeURIComponent(item.url) + '&allowGoogleServerFallback=0&forceEmptyDefaultFavicon=1';
  }
  const host = siteOf(item.url);
  const title = document.createElement('span');
  title.className = 'wb-card-title';
  title.textContent = item.title || host;
  const site = document.createElement('span');
  site.className = 'wb-card-site';
  site.textContent = host;
  el.append(icon, title, site);
  return el;
}

function picture(item: CaptureItem, boardId: string) {
  const el = new Image();
  el.className = 'wb-item wb-picture';
  el.src = imageAddress(boardId, item);
  el.alt = item.title;
  el.draggable = false;
  return el;
}

/** Creates the element of an item. Its style and text are set by `show`. */
function make(item: BoardItem, boardId: string): HTMLElement|SVGElement {
  if (item.kind === 'link') return card(item);
  if (item.kind === 'capture') return picture(item, boardId);
  if (isLine(item)) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('class', 'wb-item wb-drawn');
    el.setAttribute('aria-hidden', 'true');
    svg(el, 'path');
    return el;
  }
  const el = document.createElement('div');
  el.className = 'wb-item wb-' + (isShape(item) ? 'shape' : item.kind + ' wb-set');
  if (isShape(item)) {
    svg(svg(el, 'svg', 'wb-drawn'), 'path');
    box(box(el, 'wb-label'), 'wb-set');
  }
  return el;
}

/** Whether two versions of an item differ only in their position. */
function onlyMoved(from: BoardItem, to: BoardItem): boolean {
  const [a, b] = [boundsOf(from), boundsOf(to)];
  if (Math.abs(a.width - b.width) > 0.02 || Math.abs(a.height - b.height) > 0.02) return false;
  if (from.kind === 'stroke' && to.kind === 'stroke') {
    return from.widths === to.widths && from.points.length === to.points.length &&
        from.color === to.color && from.size === to.size;
  }
  // Lines with the same size can still have different directions.
  if (from.kind === 'line' && to.kind === 'line' &&
      ((from.x1 < from.x2) !== (to.x1 < to.x2) || (from.y1 < from.y2) !== (to.y1 < to.y2))) {
    return false;
  }
  const [old, next] = [from, to] as unknown as [Record<string, unknown>, Record<string, unknown>];
  return Object.keys({...old, ...next}).every(key =>
    ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'from', 'to'].includes(key) || old[key] === next[key]);
}

/** Updates the element of an item. `before` is the version that it shows now. */
function show(el: HTMLElement|SVGElement, item: BoardItem, before?: BoardItem) {
  const rect = boundsOf(item);
  el.style.left = rect.x + 'px';
  el.style.top = rect.y + 'px';
  if (before && onlyMoved(before, item)) return;
  if (isLine(item)) {
    const path = el.firstElementChild!;
    const drawn = item.kind === 'stroke' ? strokePath(item, -rect.x, -rect.y) : {
      path: linePath(item, -rect.x, -rect.y) + (item.arrow ? arrowHead(item, -rect.x, -rect.y) : ''),
      filled: false,
    };
    path.setAttribute('d', drawn.path);
    path.setAttribute('fill', drawn.filled ? ink(item.color) : 'none');
    path.setAttribute('stroke', drawn.filled ? 'none' : ink(item.color));
    path.setAttribute('stroke-width', String(item.size));
    return;
  }
  if (item.kind === 'text') {
    el.style.color = ink(item.color);
    el.style.fontSize = fontOf(item) + 'px';
    el.style.maxWidth = (item.hug ?? item.width) + 'px';
    // A fixed width matters for right-to-left text, which starts at its end.
    el.style.width = item.hug ? '' : item.width + 'px';
    el.textContent = item.text;
    return;
  }
  el.style.width = item.width + 'px';
  if (item.kind === 'link') return;
  el.style.height = item.height + 'px';
  if (item.kind === 'note') {
    el.style.background = ink(item.color);
    el.style.fontSize = fontOf(item) + 'px';
    el.style.setProperty('--wb-lettering', letteringOf(item));
    el.textContent = item.text;
  } else if (isShape(item)) {
    const path = el.querySelector('path')!;
    path.setAttribute('d', shapePath(item.kind, {x: 0, y: 0, width: item.width, height: item.height}));
    path.setAttribute('stroke', ink(item.color));
    path.setAttribute('stroke-width', String(item.size));
    path.setAttribute('fill', item.fill === 'none' ? 'none' : ink(item.color));
    path.setAttribute('fill-opacity', String(item.fill === 'tint' ? TINT : 1));
    const label = el.lastElementChild as HTMLElement;
    const room = roomOf(item);
    place(label, {...room, x: room.x - item.x, y: room.y - item.y});
    const words = label.firstElementChild as HTMLElement;
    words.style.fontSize = fontOf(item) + 'px';
    words.style.color = letteringOf(item);
    words.textContent = item.text ?? '';
  }
}

/** The path of the outline that highlights an item. */
function markOf(item: BoardItem): string {
  if (item.kind === 'stroke') return strokePath({points: item.points, size: item.size}).path;
  if (item.kind === 'line') return linePath(item);
  if (isShape(item)) return shapePath(item.kind, item);
  // Leave a gap around text, or the line would touch the letters.
  const {x, y, width, height} = grown(boundsOf(item), item.kind === 'text' ? 3 : 0);
  return 'M' + x + ' ' + y + 'h' + width + 'v' + height + 'h' + -width + 'z';
}

// ─── View ────────────────────────────────────────────────────────────────────

/** The visible part of a board: the point in the top left corner of the view, and the zoom. */
export interface Camera { x: number; y: number; zoom: number; }

/** An end of a line. It can be dragged like a handle. */
export type End = 'from'|'to';

/** The distance in screen pixels between the selection and its frame, for one and for several items. */
const FRAME = 5;
const FRAME_OF_MANY = 9;
/** How close to a handle a press hits it, in screen pixels. */
const REACH = 10;

export class BoardView {
  /** Receives the pointer events. No element inside does, except for a text field. */
  readonly element: HTMLDivElement;
  readonly surface: HTMLDivElement;
  readonly board: Whiteboard;
  /** The items that are shown. During a drag they differ from those of the board. */
  items: BoardItem[];
  camera: Camera = {x: 0, y: 0, zoom: 1};
  select = new Set<string>();
  fading = new Set<string>();
  /** The highlighted items: the one that a click selects, and those that an arrow is attached to. */
  near: BoardItem|null = null;
  holders: BoardItem[] = [];
  guides: readonly Guide[] = [];
  marquee: Rect|null = null;
  /** Whether an item is being drawn, which hides the frame, or moved, which hides its handles. */
  drawing = false;
  moving = false;
  /** Whether the view has no size yet, as in a background tab. `fit` runs again once it has one. */
  unseen = false;
  update = () => {};

  private readonly grid: HTMLDivElement;
  private readonly layer: HTMLDivElement;
  private readonly marks: SVGGElement;
  private readonly paths: Record<'near'|'holders'|'guides'|'picked', SVGPathElement>;
  private readonly frame: HTMLDivElement;
  private readonly area: HTMLDivElement;
  private readonly nodes = new Map<string, {item: BoardItem, el: HTMLElement|SVGElement}>();
  /** The outlines of the selected items, so that a frame only computes those of items that changed. */
  private marked = new Map<BoardItem, string>();
  private readonly watch: ResizeObserver;
  private field: {id: string, el: HTMLTextAreaElement, room: HTMLElement|null}|null = null;
  private pending = 0;

  constructor(panel: HTMLElement, board: Whiteboard) {
    this.board = board;
    this.items = board.items;
    this.element = box(panel, 'wb-view');
    this.grid = box(this.element, 'wb-grid');
    this.layer = box(this.element, 'wb-camera');
    this.surface = box(this.layer, 'wb-board');
    const over = svg(this.element, 'svg', 'wb-marks');
    over.setAttribute('aria-hidden', 'true');
    this.marks = svg(over, 'g');
    this.paths = {
      picked: svg(this.marks, 'path', 'wb-picked'), near: svg(this.marks, 'path', 'wb-near'),
      holders: svg(this.marks, 'path', 'wb-holder'), guides: svg(this.marks, 'path', 'wb-guide'),
    };
    this.area = box(this.element, 'wb-marquee');
    this.frame = box(this.element, 'wb-frame');
    this.watch = new ResizeObserver(() => this.unseen ? this.fit() : this.draw());
    this.watch.observe(this.element);
    // The browser scrolls this element to keep the caret visible during typing.
    // Move the camera instead.
    this.element.addEventListener('scroll', () => {
      const {scrollLeft, scrollTop} = this.element;
      if (!scrollLeft && !scrollTop) return;
      this.element.scrollTo(0, 0);
      this.pan(scrollLeft, scrollTop);
    });
  }

  dispose() {
    this.watch.disconnect();
    cancelAnimationFrame(this.pending);
  }

  selected() {
    return this.items.filter(item => this.select.has(item.id));
  }

  // ── Coordinates ──

  /** The point on the board at a position in the window, or the closest one on the board. */
  point(at: {clientX: number, clientY: number}): Point {
    const rect = this.element.getBoundingClientRect();
    return onBoard({
      x: this.camera.x + (at.clientX - rect.x) / this.camera.zoom,
      y: this.camera.y + (at.clientY - rect.y) / this.camera.zoom,
    });
  }

  /** The visible part of the board. */
  seen(): Rect {
    const {x, y, zoom} = this.camera;
    return {x, y, width: this.element.clientWidth / zoom, height: this.element.clientHeight / zoom};
  }

  /** The centre of the visible part of the board. */
  center(): Point {
    const seen = this.seen();
    return {x: seen.x + seen.width / 2, y: seen.y + seen.height / 2};
  }

  /** Converts a rectangle from board coordinates to those of the view. */
  private inView(rect: Rect): Rect {
    const {x, y, zoom} = this.camera;
    return {x: (rect.x - x) * zoom, y: (rect.y - y) * zoom, width: rect.width * zoom, height: rect.height * zoom};
  }

  /** The selection with its bounds (`inner`) and its frame (`outer`) in the view; `null` if no frame is shown. */
  private framed() {
    const picked = this.selected();
    const rect = boundsOfAll(picked);
    if (!rect || this.drawing) return null;
    const inner = this.inView(rect);
    const only = picked.length === 1 ? picked[0]! : null;
    // Several items also have an outline each, so their frame is farther out.
    const gap = only ? FRAME + halfOf(only) * this.camera.zoom : FRAME_OF_MANY;
    const handles = only ? handlesOf(only) : ['nw', 'ne', 'se', 'sw'] as const;
    return {only, picked, inner, outer: grown(inner, gap), handles};
  }

  /** The handle under the pointer. A side can be dragged at any point of its length. */
  handleAt(at: {clientX: number, clientY: number}): Handle|End|null {
    const framed = !this.field && this.framed();
    if (!framed) return null;
    const {only, inner, outer, handles} = framed;
    const view = this.element.getBoundingClientRect();
    const [x, y] = [at.clientX - view.x, at.clientY - view.y];
    if (only?.kind === 'line') {
      const {camera: {x: left, y: top, zoom}} = this;
      const from = Math.hypot((only.x1 - left) * zoom - x, (only.y1 - top) * zoom - y);
      const to = Math.hypot((only.x2 - left) * zoom - x, (only.y2 - top) * zoom - y);
      return Math.min(from, to) > REACH ? null : to <= from ? 'to' : 'from';
    }
    // Ignore the handles inside the bounds, so that a small item can still be
    // moved.
    const depth = Math.min(x - inner.x, inner.x + inner.width - x, y - inner.y, inner.y + inner.height - y);
    if (depth > Math.min(4, inner.width / 5, inner.height / 5)) return null;
    const [left, top, right, bottom] = [outer.x, outer.y, outer.x + outer.width, outer.y + outer.height];
    for (const handle of handles) {
      if (handle.length === 2 && Math.abs(x - (handle.includes('w') ? left : right)) <= REACH &&
          Math.abs(y - (handle.includes('n') ? top : bottom)) <= REACH) {
        return handle;
      }
    }
    for (const handle of handles) {
      if (handle.length !== 1) continue;
      const along = handle === 'e' || handle === 'w' ? y >= top && y <= bottom : x >= left && x <= right;
      const across = handle === 'e' ? x - right : handle === 'w' ? x - left : handle === 'n' ? y - top : y - bottom;
      if (along && Math.abs(across) <= REACH * 0.7) return handle;
    }
    return null;
  }

  /** Whether a position in the window is inside the selection frame. A single line has none. */
  inFrame(at: {clientX: number, clientY: number}): boolean {
    const framed = this.framed();
    if (!framed || framed.only?.kind === 'line') return false;
    const view = this.element.getBoundingClientRect();
    return within(framed.outer, at.clientX - view.x, at.clientY - view.y);
  }

  // ── Camera ──

  /** Moves the camera, but never the centre of the view off the board. */
  private look(x: number, y: number, zoom: number) {
    const [width, height] = [this.element.clientWidth / zoom / 2, this.element.clientHeight / zoom / 2];
    const middle = onBoard({x: x + width, y: y + height});
    this.camera = {x: middle.x - width, y: middle.y - height, zoom};
    this.draw();
  }

  /** Moves the camera by a distance in screen pixels. */
  pan(dx: number, dy: number) {
    const {x, y, zoom} = this.camera;
    this.look(x + dx / zoom, y + dy / zoom, zoom);
  }

  /** Changes the zoom. The point at `at`, or in the centre of the view, stays in place. */
  zoomTo(zoom: number, at?: {clientX: number, clientY: number}) {
    const next = between(zoom, ZOOM_LEAST, ZOOM_MOST);
    const {x, y} = at ? this.point(at) : this.center();
    const by = this.camera.zoom / next;
    this.look(x - (x - this.camera.x) * by, y - (y - this.camera.y) * by, next);
  }

  changeZoom(direction: 1|-1|0) {
    this.zoomTo(direction ? zoomStep(this.camera.zoom, direction) : 1);
  }

  /** Shows all items, or the centre of an empty board. */
  fit() {
    const rect = boundsOfAll(this.items) ?? {...MIDDLE, width: 0, height: 0};
    const {clientWidth: width, clientHeight: height} = this.element;
    this.unseen = !width;
    if (this.unseen) return;
    // The toolbar at the bottom is taller than those at the top.
    const zoom = zoomToFit(rect, width, height - 30, 72);
    this.camera = {
      zoom, x: rect.x + rect.width / 2 - width / 2 / zoom, y: rect.y + rect.height / 2 - (height - 30) / 2 / zoom,
    };
    this.draw();
  }

  /** Moves the camera no farther than necessary to show a part of the board. */
  reveal(rect: Rect|null) {
    if (!rect || this.unseen) return;
    const {zoom} = this.camera;
    const {x, y, width, height} = this.inView(rect);
    const by = (start: number, length: number, least: number, most: number) =>
      start < least || length > most - least ? start - least : Math.max(0, start + length - most);
    const [dx, dy] = [by(x, width, 24, this.element.clientWidth - 24), by(y, height, 64, this.element.clientHeight - 120)];
    if (dx || dy) this.camera = {x: this.camera.x + dx / zoom, y: this.camera.y + dy / zoom, zoom};
    this.draw();
  }

  /** Whether any of the items is in view. */
  sees(items: readonly BoardItem[]) {
    const seen = this.seen();
    return items.some(item => overlaps(boundsOf(item), seen));
  }

  /** Whether the board has items but none of them is in view. */
  get lost() {
    return this.items.length > 0 && !this.sees(this.items);
  }

  // ── Typing ──

  get typing() {
    return this.field?.id ?? '';
  }

  get typed() {
    return cut(this.field?.el.value ?? '', MAX_TEXT);
  }

  /**
   * Replaces the text of an item by a text field, with the caret at a position
   * in the window or at the end. Calls `typed` after every change, and `left`
   * when the field loses focus.
   */
  type(item: Written, typed: () => void, left: () => void, at?: {clientX: number, clientY: number}) {
    const el = document.createElement('textarea');
    el.className = 'wb-field wb-set';
    el.spellcheck = false;
    el.value = item.text ?? '';
    el.maxLength = MAX_TEXT;
    const room = isShape(item) ? box(this.surface, 'wb-label') : null;
    (room ?? this.surface).append(el);
    this.field = {id: item.id, el, room};
    this.fieldTo(item);
    el.oninput = typed;
    el.onblur = left;
    el.focus({preventScroll: true});
    const caret = at && document.caretPositionFromPoint(at.clientX, at.clientY);
    const place = caret && caret.offsetNode === el ? caret.offset : el.value.length;
    el.setSelectionRange(place, place);
    this.draw();
  }

  /** Removes the text field. */
  leave() {
    const {field} = this;
    this.field = null;
    if (field) (field.room ?? field.el).remove();
    this.draw();
  }

  private fieldTo(item: Written) {
    const {el, room} = this.field!;
    el.style.fontSize = fontOf(item) + 'px';
    if (isShape(item)) {
      place(room!, roomOf(item));
      el.style.color = letteringOf(item);
      return;
    }
    el.style.left = item.x + 'px';
    el.style.top = item.y + 'px';
    if (item.kind === 'text') {
      // Leave room for the caret after spaces at the end of a line, which are
      // not part of its measured width.
      const room = fontOf(item);
      el.style.paddingInlineEnd = room + 'px';
      el.style.color = ink(item.color);
      if (item.hug) {
        // Without the 2 extra pixels the caret would cover the last letter.
        el.style.minWidth = Math.min(item.width + 2, item.hug) + room + 'px';
        el.style.maxWidth = item.hug + room + 'px';
      } else {
        el.style.width = item.width + room + 'px';
      }
      return;
    }
    el.style.width = item.width + 'px';
    el.style.minHeight = item.height + 'px';
    el.style.padding = NOTE_PADDING + 'px';
    el.style.color = letteringOf(item);
  }

  // ── Rendering ──

  draw() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = 0;
      this.paint();
      this.update();
    });
  }

  private paint() {
    const {x, y, zoom} = this.camera;
    const sharp = (value: number) => Math.round(value * devicePixelRatio) / devicePixelRatio;
    const [left, top] = [sharp(-x * zoom), sharp(-y * zoom)];
    this.layer.style.transform = 'translate(' + left + 'px,' + top + 'px)';
    this.surface.style.transform = 'scale(' + zoom + ')';
    this.marks.setAttribute('transform', 'translate(' + left + ' ' + top + ') scale(' + zoom + ')');
    // Keep the dots 22 to 56 pixels apart at every zoom level.
    let step = 32 * zoom;
    while (step < 22) step *= 2;
    while (step > 56) step /= 2;
    const dot = (start: number) => sharp((((start + 64) % step) + step) % step);
    this.grid.style.backgroundSize = step + 'px ' + step + 'px';
    this.grid.style.transform = 'translate(' + dot(left) + 'px,' + dot(top) + 'px)';
    this.paintItems();

    const mark = (path: SVGPathElement, d: string) => {
      if (path.getAttribute('d') !== d) path.setAttribute('d', d);
    };
    const framed = this.framed();
    const several = framed && !framed.only && framed.picked.length <= 300 ? framed.picked : [];
    this.marked = new Map(several.map(item => [item, this.marked.get(item) ?? markOf(item)]));
    mark(this.paths.picked, [...this.marked.values()].join(''));
    mark(this.paths.near, this.near ? markOf(this.near) : '');
    mark(this.paths.holders, this.holders.map(markOf).join(''));
    mark(this.paths.guides, this.guides.map(guide => linePath(guide)).join(''));

    this.area.hidden = !this.marquee;
    if (this.marquee) place(this.area, this.inView(this.marquee));
    this.paintFrame(framed);
  }

  private paintItems() {
    const root = this.surface;
    const gone = new Set(this.nodes.keys());
    let next: ChildNode|null = root.firstChild;
    for (const item of this.items) {
      let node = this.nodes.get(item.id);
      if (!node) {
        node = {item, el: make(item, this.board.id)};
        show(node.el, item);
        this.nodes.set(item.id, node);
      } else if (node.item !== item) {
        show(node.el, item, node.item);
        node.item = item;
      }
      const {el} = node;
      gone.delete(item.id);
      if (el !== next) root.insertBefore(el, next);
      next = el.nextSibling;
      el.toggleAttribute('data-fading', this.fading.has(item.id));
      // The style sheet hides the text of the item behind the text field.
      const typing = this.field?.id === item.id;
      el.toggleAttribute('data-typing', typing);
      if (typing && isWritten(item)) this.fieldTo(item);
    }
    for (const id of gone) {
      this.nodes.get(id)?.el.remove();
      this.nodes.delete(id);
    }
  }

  private paintFrame(framed: ReturnType<BoardView['framed']>) {
    this.frame.hidden = !framed;
    if (!framed) return;
    const {only, inner, outer, handles} = framed;
    const line = only?.kind === 'line' ? only : null;
    this.frame.toggleAttribute('data-line', Boolean(line));
    place(this.frame, line ? inner : outer);
    // Sides can be dragged anywhere, so only show handles at the corners. A card
    // has no corner handles and shows those at its sides.
    const corners = handles.filter(handle => handle.length === 2);
    const shown: readonly (Handle|End)[] = this.field || this.moving ? [] : line ? ['from', 'to'] : corners.length ? corners : handles;
    if (this.frame.dataset['handles'] !== shown.join()) {
      this.frame.dataset['handles'] = shown.join();
      this.frame.replaceChildren();
      for (const handle of shown) box(this.frame, 'wb-handle').dataset['handle'] = handle;
    }
    if (!line) return;
    const {camera: {x, y, zoom}} = this;
    for (const el of this.frame.children as HTMLCollectionOf<HTMLElement>) {
      const start = el.dataset['handle'] === 'from';
      el.style.left = ((start ? line.x1 : line.x2) - x) * zoom - inner.x + 'px';
      el.style.top = ((start ? line.y1 : line.y2) - y) * zoom - inner.y + 'px';
    }
  }
}
