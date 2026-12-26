// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// The C++ frame owns controls and their actions. Only the presentation state
// that must survive a repaint (focus, animation and scroll) belongs here.
import {glyph} from './glyphs.js';
import {applyTheme} from './theme.js';
import {buildNote, buildAgeDays} from './build.js';
import {Winter} from './winter.js';

const attributes = /^(?:aria-[a-z-]+|data-[a-z-]+|type|role|alt|title|tabindex|placeholder|checked|disabled|hidden|inert|value|id|autocomplete|spellcheck|autocapitalize|draggable|dir)$/;
const tags = new Set(['div', 'aside', 'nav', 'header', 'section', 'span', 'label',
  'input', 'button', 'kbd', 'p', 'img', 'h2', 'search']);
const old = new WeakMap();
const fills = new WeakMap();
// The stylesheet has a way in and a way out for these, [data-arriving] and
// [data-leaving], for when the parent is already on screen. Painted along
// with it, as in a second window, they are simply there.
const moving = new Set(['update-card squircle no-drag', 'update-title',
  'update-note', 'update-size', 'update-cue', 'update-mark', 'build-note no-drag',
  'library-news no-drag', 'library-dot']);
const leaving = new WeakSet();
// The ids of the tabs in the previous and in the current frame. A tab in a row
// is only animated when it opens or closes, not when it moves to another list.
let before = new Set();
let present = new Set();
let covered = false;

function background(box, theme) {
  const previous = fills.get(box);
  const color = theme.background;
  if (previous?.color === color) {
    previous.scene?.refresh();
    return;
  }
  const layer = document.createElement('div');
  layer.className = 'background-layer';
  layer.style.background = color;
  box.querySelector('.background-leaving')?.remove();
  box.prepend(layer);
  if (previous) {
    previous.layer.classList.add('background-leaving');
    previous.layer.addEventListener('animationend', () => previous.layer.remove(), {once: true});
  }
  // It stops by itself once its layer is gone.
  fills.set(box, {color, layer, scene: theme.scene === 'winter' ? new Winter(layer, theme.scheme) : null});
}

// Never parse markup from the browser or a site. In particular URLs, titles
// and extension names are plain strings, even if they look like tags.
function create(c) {
  if (c.tag === 'text') return document.createTextNode(c.text);
  if (c.tag === 'svg') return glyph(c.glyph, c.classes);
  const el = document.createElement(tags.has(c.tag) ? c.tag : 'div');
  if (c.classes) el.className = c.classes;
  if (c.tag === 'img') {
    el.addEventListener('error', () => {
      if (!el.dataset.fallback || !el.parentNode) return;
      const replacement = glyph(el.dataset.fallback, 'favicon-fallback');
      // Keep the failed URL keyed until it changes. Loading an empty icon
      // again on every tab-progress event makes the row flash.
      const saved = old.get(el);
      if (saved) old.set(replacement, saved);
      el.replaceWith(replacement);
    });
  }
  return el;
}

function update(el, c, prev) {
  if (c.tag === 'text') {
    if (el.data !== c.text) el.data = c.text;
    return;
  }
  const attrs = c.attrs || {};
  for (const key in prev?.attrs) {
    if (!(key in attrs)) el.removeAttribute(key);
  }
  for (const key in attrs) {
    if (prev?.attrs?.[key] === attrs[key]) continue;
    if (attributes.test(key)) el.setAttribute(key, attrs[key]);
    if (key === 'src' && c.tag === 'img' &&
        /^(?:data:image\/(?:png|webp|jpeg|gif|x-icon);base64,|chrome:\/\/favicon2\/|file-icon\/)/i.test(attrs[key])) {
      el.src = attrs[key];
    }
  }
  for (const key in prev?.style) {
    if (!(key in (c.style || {}))) el.style.removeProperty(key);
  }
  for (const key in c.style) {
    if (prev?.style?.[key] !== c.style[key]) el.style.setProperty(key, c.style[key]);
  }
  if (c.glyph === 'Progress') {
    el.lastElementChild.setAttribute('stroke-dashoffset',
        Math.PI * 26 * (1 - Math.max(0.03, Number(attrs['data-progress']))));
  }
  if (c.children || prev?.children) patch(el, c.children || []);
  if (attrs['data-initial'] !== undefined) {
    el.textContent = Array.from(attrs['data-initial'])[0] || '?';
  }
  if (c.classes === 'favorite squircle') {
    const src = el.querySelector('img')?.src;
    el.style.setProperty('--tile-icon', src ? 'url("' + src.replaceAll('"', '%22') + '")' : 'none');
  }
  // A new shared find string replaces the local edit without stealing
  // keyboard focus from the page. Ordinary result updates leave it alone.
  if (prev && attrs['data-action'] === 'find' &&
      attrs['data-replaced'] !== prev.attrs?.['data-replaced']) {
    el.value = attrs.value;
    el.setSelectionRange(0, el.value.length);
  }
  if (c.tag === 'input' && !prev && el.type !== 'checkbox') {
    queueMicrotask(() => {
      if (el.isConnected) {el.focus(); el.select();}
    });
  }
  if (!prev && c.classes === 'quit-button quit-main') queueMicrotask(() => el.focus());
}

function collectIds(controls, ids = new Set()) {
  for (const c of controls || []) {
    if (c.attrs?.['data-node-id']) ids.add(c.attrs['data-node-id']);
    collectIds(c.children, ids);
  }
  return ids;
}

// `others` are the tabs of the frame in which this control is missing.
function isTabChange(parent, control, others) {
  const id = control?.attrs?.['data-node-id'];
  return !!id && !others.has(id) && control.classes === 'tab-strip-tab no-drag' &&
      parent.classList.contains('tab-strip-tabs');
}

function openTab(el) {
  if (document.hidden) return;
  el.dataset.arriving = '';
  // Otherwise the animation would restart when the element is moved.
  el.addEventListener('animationend', e => {
    if (e.target === el) delete el.dataset.arriving;
  });
}

function leave(el) {
  // Animations wait while the window is hidden, so there nothing should.
  const control = old.get(el)?.control;
  if (document.hidden || !moving.has(control?.classes) &&
      !isTabChange(el.parentNode, control, present)) return el.remove();
  leaving.add(el);
  el.inert = true;
  el.dataset.leaving = '';
  // Dragging looks up tabs by this id.
  delete el.dataset.nodeId;
  queueMicrotask(() => Promise.allSettled(el.getAnimations().map(a => a.finished))
      .then(() => el.remove()));
}

const staying = el => {
  while (leaving.has(el)) el = el.nextSibling;
  return el;
};

function patch(parent, controls) {
  const wanted = new Map();
  const occurrences = new Map();
  for (const c of controls) {
    const prefix = JSON.stringify([c.tag, c.classes, c.glyph, c.key,
        c.tag === 'img' ? c.attrs?.src : null]);
    const count = occurrences.get(prefix) || 0;
    occurrences.set(prefix, count + 1);
    wanted.set(prefix + '/' + count, c);
  }
  const live = new Map();
  for (const el of [...parent.childNodes]) {
    if (leaving.has(el)) continue;
    const key = old.get(el)?.key;
    if (wanted.has(key)) live.set(key, el);
    else leave(el);
  }
  const shown = old.has(parent);
  let next = staying(parent.firstChild);
  for (const [key, c] of wanted) {
    const el = live.get(key) || create(c);
    const prev = old.get(el)?.control;
    if (el !== next) parent.insertBefore(el, next);
    next = staying(el.nextSibling);
    if (c.tag !== 'img' || el instanceof HTMLImageElement) update(el, c, prev);
    if (shown && !prev) {
      if (moving.has(c.classes)) el.dataset.arriving = '';
      else if (isTabChange(parent, c, before)) openTab(el);
    }
    old.set(el, {key, control: c});
  }
}

export function paint(root, frame) {
  const theme = applyTheme(frame.theme, frame.accent);
  before = present;
  present = collectIds(frame.controls);
  patch(root, frame.controls);
  // What was open over the find bar had the focus, and nothing has it once
  // that is gone. The field takes it back, with the caret where it was.
  if (covered && !frame.modal) {
    queueMicrotask(() => {
      if (document.activeElement === document.body) root.querySelector('[data-action=find]')?.focus();
    });
  }
  covered = frame.modal;
  const boxes = root.querySelectorAll('.background');
  if (boxes.length && theme.scene) root.dataset.scene = theme.scene;
  else delete root.dataset.scene;
  for (const box of boxes) background(box, theme);
  refreshBuildNote(root, frame.builtAt);
}

export function refreshBuildNote(root, builtAt) {
  const note = root.querySelector('.build-note:not([data-leaving])');
  if (note) {
    const info = buildNote(buildAgeDays(builtAt, Date.now()));
    note.style.display = info ? '' : 'none';
    note.hidden = !info;
    if (info) {
      note.dataset.level = info.level;
      note.title = info.long;
      note.textContent = info.short;
    }
  }
}
