// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import type {BoardItem, NoteItem, Rect, TextItem, Whiteboard} from './whiteboard.js';
import {BOARD, boundsOf, boundsOfAll, handlesOf, LINE_HEIGHT, MAX_TEXT, TEXT_SIZES, zoomStep, zoomToFit, ZOOM_LEAST, ZOOM_MOST} from './whiteboard.js';
import {arrowHead, diamondPoints, NOTE_INK, NOTE_PADDING, NOTE_TEXT_SIZE, strokePath, TINT} from './whiteboard_svg.js';

export interface Point {
  x: number;
  y: number;
}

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

function position(el: HTMLElement|SVGElement, x: number, y: number) {
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

function bounds(el: HTMLElement, rect: Rect) {
  position(el, rect.x, rect.y);
  el.style.width = rect.width + 'px';
  el.style.height = rect.height + 'px';
}

function svg(tag: string, attrs: Record<string, string|number>) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function ink(value: string) {
  return value === 'ink' ? 'currentColor' : value;
}

function typeStyle(el: HTMLElement, item: TextItem|NoteItem) {
  position(el, item.x, item.y);
  el.style.width = item.width + 'px';
  if (item.kind === 'note') {
    el.style.height = item.height + 'px';
    el.style.background = ink(item.color);
    el.style.color = NOTE_INK;
  } else {
    el.style.color = ink(item.color);
    el.style.fontSize = TEXT_SIZES[item.scale] + 'px';
    el.style.lineHeight = String(LINE_HEIGHT);
  }
}

// Each board item has the same SVG or HTML geometry as its exported picture.
// The transparent stroke makes narrow lines easier to pick without changing
// their visible width.
function render(item: BoardItem, boardId: string): HTMLElement|SVGElement {
  if (item.kind === 'note' || item.kind === 'text') {
    const el = document.createElement('div');
    el.className = 'wb-item wb-' + item.kind;
    typeStyle(el, item);
    el.textContent = item.text;
    return el;
  }
  if (item.kind === 'link') {
    const el = document.createElement('div');
    el.className = 'wb-item wb-card';
    position(el, item.x, item.y);
    el.style.width = item.width + 'px';
    el.title = item.url;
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
    const host = new URL(item.url).host.replace(/^www\./, '');
    const title = document.createElement('span');
    title.className = 'wb-card-title';
    title.textContent = item.title || host;
    const site = document.createElement('span');
    site.className = 'wb-card-site';
    site.textContent = host;
    el.append(icon, title, site);
    return el;
  }
  if (item.kind === 'capture') {
    const el = new Image();
    el.className = 'wb-item wb-picture';
    bounds(el, item);
    el.src = 'whiteboard-image/' + boardId + '/' + item.image;
    el.alt = item.title;
    el.title = item.title || item.url;
    el.draggable = false;
    return el;
  }
  const rect = boundsOf(item);
  const x = 24;
  const y = 24;
  const dx = x - rect.x;
  const dy = y - rect.y;
  const el = svg('svg', {class: 'wb-item wb-drawn', width: rect.width + 2 * x,
    height: rect.height + 2 * y, 'aria-hidden': 'true'});
  position(el, -dx, -dy);
  const color = ink(item.color);
  const line = {fill: 'none', stroke: color, 'stroke-width': item.size,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round'};
  const reach = {fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(14, item.size)};
  if (item.kind === 'stroke' || item.kind === 'line') {
    const d = item.kind === 'stroke' ? strokePath(item.points, dx, dy) :
        'M' + (item.x1 + dx) + ' ' + (item.y1 + dy) + 'L' + (item.x2 + dx) + ' ' + (item.y2 + dy);
    el.append(svg('path', {...reach, d}), svg('path', {...line, d}));
    if (item.kind === 'line' && item.arrow) {
      el.append(svg('path', {...line, d: arrowHead(item, dx, dy)}));
    }
  } else {
    const {width, height} = item;
    const shape = item.kind === 'rect' ? 'rect' : item.kind === 'ellipse' ? 'ellipse' : 'polygon';
    const attrs: Record<string, number|string> = shape === 'rect' ?
        {x, y, width, height, rx: Math.min(8, width / 2, height / 2)} : shape === 'ellipse' ?
        {cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2} :
        {points: diamondPoints({x, y, width, height})};
    const visible = svg(shape, {...line, ...attrs,
      fill: item.fill === 'none' ? 'none' : color, 'fill-opacity': item.fill === 'tint' ? TINT : 1});
    visible.style.pointerEvents = item.fill === 'none' ? 'stroke' : 'all';
    el.append(svg(shape, {...reach, ...attrs}), visible);
  }
  return el;
}

export class BoardView {
  readonly element: HTMLDivElement;
  readonly surface: HTMLDivElement;
  readonly board: Whiteboard;
  private readonly stage: HTMLDivElement;
  private readonly nodes = new Map<string, {value: BoardItem, el: HTMLElement|SVGElement}>();
  private pending = 0;
  zoom = 1;
  select = new Set<string>();
  fading = new Set<string>();
  drawing = false;
  marquee: Rect|null = null;
  typing = '';
  update = () => {};

  constructor(panel: HTMLElement, board: Whiteboard) {
    this.board = board;
    this.element = box(panel, 'wb-view');
    this.stage = box(this.element, '');
    this.surface = box(this.stage, 'wb-board');
    this.surface.style.width = BOARD.width + 'px';
    this.surface.style.height = BOARD.height + 'px';
    this.fit();
  }

  dispose() {
    cancelAnimationFrame(this.pending);
  }

  selected() {
    return this.board.items.filter(item => this.select.has(item.id));
  }

  point(event: MouseEvent): Point {
    const rect = this.surface.getBoundingClientRect();
    return {
      x: Math.round(Math.max(0, Math.min(BOARD.width, (event.clientX - rect.x) / this.zoom))),
      y: Math.round(Math.max(0, Math.min(BOARD.height, (event.clientY - rect.y) / this.zoom))),
    };
  }

  itemAt(event: MouseEvent) {
    const el = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-item]');
    const id = el && this.surface.contains(el) ? el.getAttribute('data-item') : null;
    return id ? this.nodes.get(id)?.value : undefined;
  }

  private size() {
    this.stage.style.width = BOARD.width * this.zoom + 'px';
    this.stage.style.height = BOARD.height * this.zoom + 'px';
    this.surface.style.transform = 'scale(' + this.zoom + ')';
    this.element.parentElement!.style.setProperty('--wb-unit', 1 / this.zoom + 'px');
  }

  fit() {
    const rect = boundsOfAll(this.board.items);
    const width = this.element.clientWidth;
    const height = this.element.clientHeight;
    this.zoom = rect ? Math.min(1, zoomToFit(rect, width, height)) : 1;
    this.size();
    this.element.scrollLeft = (rect ? rect.x + rect.width / 2 : BOARD.width / 2) * this.zoom - width / 2;
    this.element.scrollTop = (rect ? rect.y + rect.height / 2 : BOARD.height / 2) * this.zoom - height / 2;
    this.draw();
  }

  changeZoom(direction: 1|-1|0) {
    this.zoomTo(direction ? zoomStep(this.zoom, direction) : 1);
  }

  zoomTo(next: number, x = this.element.clientWidth / 2, y = this.element.clientHeight / 2) {
    const left = (this.element.scrollLeft + x) / this.zoom;
    const top = (this.element.scrollTop + y) / this.zoom;
    this.zoom = Math.max(ZOOM_LEAST, Math.min(ZOOM_MOST, next));
    this.size();
    this.element.scrollLeft = left * this.zoom - x;
    this.element.scrollTop = top * this.zoom - y;
    this.draw();
  }

  edit(item: TextItem|NoteItem, finish: (text: string, height: number) => void) {
    this.typing = item.id;
    this.draw();
    const input = document.createElement('textarea');
    input.className = 'wb-field wb-' + item.kind;
    input.spellcheck = false;
    input.value = item.text;
    input.maxLength = MAX_TEXT;
    typeStyle(input, item);
    if (item.kind === 'note') {
      input.style.padding = NOTE_PADDING + 'px';
      input.style.fontSize = NOTE_TEXT_SIZE + 'px';
    }
    const grow = () => {
      if (item.kind === 'note') return;
      input.style.height = 'auto';
      input.style.height = input.scrollHeight + 'px';
    };
    input.oninput = grow;
    input.onpointerdown = input.ondblclick = e => e.stopPropagation();
    input.onkeydown = e => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.blur();
      }
      e.stopPropagation();
    };
    input.onblur = () => {
      const h = input.offsetHeight;
      input.remove();
      this.typing = '';
      finish(input.value, h);
      this.draw();
    };
    this.surface.append(input);
    grow();
    input.focus({preventScroll: true});
    input.setSelectionRange(input.value.length, input.value.length);
  }

  draw() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = 0;
      this.paint();
      this.update();
    });
  }

  private paint() {
    const root = this.surface;
    const remaining = new Set(this.nodes.keys());
    let next = root.firstChild;
    for (const item of this.board.items) {
      let node = this.nodes.get(item.id);
      if (!node || node.value !== item) {
        const el = render(item, this.board.id);
        el.dataset['item'] = item.id;
        if (node) {
          if (node.el === next) next = el;
          node.el.replaceWith(el);
        }
        node = {value: item, el};
        this.nodes.set(item.id, node);
      }
      remaining.delete(item.id);
      if (node.el !== next) root.insertBefore(node.el, next);
      next = node.el.nextSibling;
      node.el.toggleAttribute('data-fading', this.fading.has(item.id));
      node.el.style.visibility = this.typing === item.id ? 'hidden' : '';
      if (item.kind === 'text' && node.el instanceof HTMLElement && node.el.offsetHeight) {
        item.height = node.el.offsetHeight;
      }
    }
    for (const id of remaining) {
      this.nodes.get(id)?.el.remove();
      this.nodes.delete(id);
    }
    root.querySelector('.wb-frame')?.remove();
    root.querySelector('.wb-marquee')?.remove();
    if (this.marquee) bounds(box(root, 'wb-marquee'), this.marquee);
    if (this.typing || this.drawing) return;
    const selected = this.selected();
    const rect = boundsOfAll(selected);
    if (!rect) return;
    const frame = box(root, 'wb-frame');
    bounds(frame, rect);
    const only = selected.length === 1 ? selected[0] : null;
    if (only?.kind === 'line') {
      frame.dataset['line'] = 'true';
      for (const key of [1, 2]) {
        const handle = document.createElement('span');
        handle.className = 'wb-handle';
        handle.dataset['handle'] = 'p' + key;
        position(handle, (key === 1 ? only.x1 : only.x2) - rect.x,
          (key === 1 ? only.y1 : only.y2) - rect.y);
        frame.append(handle);
      }
    } else {
      for (const key of only ? handlesOf(only) : ['nw', 'ne', 'se', 'sw']) {
        const handle = document.createElement('span');
        handle.className = 'wb-handle';
        handle.dataset['handle'] = key;
        frame.append(handle);
      }
    }
  }
}
