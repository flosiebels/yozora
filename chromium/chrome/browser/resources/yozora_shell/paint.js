// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// The C++ frame owns controls and their actions. Only the presentation state
// that must survive a repaint (focus, animation and scroll) belongs here.
import {glyph} from './glyphs.js';
import {resolveTheme, gradientImage, grainImage, THEME_PRESETS} from './theme.js';
import {buildNote, buildAgeDays} from './build.js';
import {clampToPad, pointOf, detectHarmony, harmonyPoints, harmonyColors,
        nextHarmony, resizeHarmony} from './theme_picker.js';

const dark = matchMedia('(prefers-color-scheme: dark)');
const attributes = /^(?:aria-[a-z-]+|data-[a-z-]+|type|role|alt|title|tabindex|placeholder|checked|disabled|hidden|inert|value|min|max|step|id|autocomplete|spellcheck|autocapitalize|draggable)$/;
const tags = new Set(['div', 'aside', 'nav', 'header', 'section', 'span', 'label',
  'input', 'button', 'kbd', 'fieldset', 'p', 'img', 'h2', 'search']);
const old = new WeakMap();
const identities = new WeakMap();
const fills = new WeakMap();
const notes = new WeakMap();
// The stylesheet has a way in and a way out for these, [data-arriving] and
// [data-leaving], for when the parent is already on screen. Painted along
// with it, as in a second window, they are simply there.
const moving = new Set(['update-card squircle no-drag', 'update-title',
  'update-note', 'update-size', 'update-cue', 'update-mark', 'build-note no-drag']);
const leaving = new WeakSet();

function background(box, theme) {
  if (fills.get(box)?.theme === theme) return;
  const bg = theme.gradient ?
      'url("' + gradientImage(theme.gradient) + '") center / 100% 100% no-repeat' :
      theme.background;
  const previous = fills.get(box);
  if (!previous || previous.bg !== bg) {
    const layer = document.createElement('div');
    layer.className = 'background-layer';
    layer.style.background = bg;
    box.querySelector('.background-leaving')?.remove();
    box.prepend(layer);
    if (previous) {
      previous.layer.classList.add('background-leaving');
      previous.layer.addEventListener('animationend', () => previous.layer.remove(), {once: true});
    }
    fills.set(box, {bg, layer});
  }
  fills.get(box).theme = theme;
  let grain = box.querySelector('.background-grain');
  if (theme.grain <= 0) {
    grain?.remove();
  } else {
    if (!grain) {
      grain = document.createElement('div');
      grain.className = 'background-grain';
      grain.style.backgroundImage = 'url("' + grainImage() + '")';
      box.append(grain);
    }
    grain.style.opacity = theme.grain;
  }
}

// Every element inherits these, so setting them again would restyle the page.
let themed = {};
function paintTheme(theme, accent, systemDark = dark.matches) {
  const from = JSON.stringify([theme, accent, systemDark]);
  if (themed.from === from) return themed.current;
  const current = resolveTheme({colors: [], opacity: 0.5, grain: 0, ...theme},
      {systemDark, translucent: true, accent: accent || null});
  const style = document.documentElement.style;
  style.colorScheme = current.scheme;
  style.setProperty('--yz-text', current.text);
  style.setProperty('--yz-primary', current.primary);
  themed = {from, current};
  return current;
}

// After the first one, a drawing only says how it differs from the one before.
// In a list, [first, count] stands for controls that stayed as they were and
// [index, changes] for one that did not. What stayed is the same object as
// before, so patch() can tell without looking inside.
export function applyChanges(before, changes) {
  return changes.flatMap(c => {
    if (!Array.isArray(c)) return [c];
    const [index, what] = c;
    if (typeof what === 'number') return before.slice(index, index + what);
    const now = {...before[index], ...what};
    if (what.children) now.children = applyChanges(before[index].children || [], what.children);
    return [now];
  });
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
      const tile = replacement.closest('.favorite');
      if (tile) tint(tile);
    });
  }
  return el;
}

function tint(tile) {
  const src = tile.querySelector('img')?.src;
  tile.style.setProperty('--tile-icon', src ? 'url("' + src.replaceAll('"', '%22') + '")' : 'none');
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
        /^(?:data:image\/(?:png|webp|jpeg|gif|x-icon);base64,|chrome:\/\/favicon2\/)/i.test(attrs[key])) {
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
  if (c.children !== prev?.children) patch(el, c.children || []);
  if (attrs['data-initial'] !== undefined) {
    el.textContent = Array.from(attrs['data-initial'])[0] || '?';
  }
  if (c.classes === 'favorite squircle') tint(el);
  // A new shared find string replaces the local edit without stealing
  // keyboard focus from the page. Ordinary result updates leave it alone.
  if (prev && attrs['data-action'] === 'find' &&
      attrs['data-replaced'] !== prev.attrs?.['data-replaced']) {
    el.value = attrs.value;
    el.setSelectionRange(0, el.value.length);
  }
  if (c.tag === 'input' && !prev && !['range', 'checkbox'].includes(el.type)) {
    queueMicrotask(() => {
      if (el.isConnected) {el.focus(); el.select();}
    });
  }
  if (!prev && c.classes === 'quit-button quit-main') queueMicrotask(() => el.focus());
}

function leave(el) {
  // Animations wait while the window is hidden, so there nothing should.
  if (document.hidden || !moving.has(old.get(el)?.control.classes)) return el.remove();
  leaving.add(el);
  el.inert = true;
  el.dataset.leaving = '';
  queueMicrotask(() => Promise.allSettled(el.getAnimations().map(a => a.finished))
      .then(() => el.remove()));
}

const staying = el => {
  while (leaving.has(el)) el = el.nextSibling;
  return el;
};

function identity(c) {
  let id = identities.get(c);
  if (!id) {
    id = JSON.stringify([c.tag, c.classes, c.glyph, c.key, c.tag === 'img' ? c.attrs?.src : null]);
    identities.set(c, id);
  }
  return id;
}

function patch(parent, controls) {
  const wanted = new Map();
  const occurrences = new Map();
  for (const c of controls) {
    const id = identity(c);
    const count = occurrences.get(id) || 0;
    occurrences.set(id, count + 1);
    wanted.set(count ? id + '/' + count : id, c);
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
    const before = old.get(el)?.control;
    if (el !== next) parent.insertBefore(el, next);
    next = staying(el.nextSibling);
    if (before === c) continue;
    if (c.tag !== 'img' || el instanceof HTMLImageElement) update(el, c, before);
    if (shown && !before && moving.has(c.classes)) el.dataset.arriving = '';
    old.set(el, {key, control: c});
  }
}

const editors = new WeakMap();
function editor(panel, theme, send) {
  const pad = panel.querySelector('.theme-pad');
  const colored = theme.colors.length > 0;
  let ui = editors.get(panel);
  if (!ui) {
    ui = {point: colored ? pointOf(theme.colors[0]) : {x: -0.36, y: -0.42},
          harmony: detectHarmony(theme.colors), theme};
    editors.set(panel, ui);
    const set = changes => {
      ui.theme = {...ui.theme, ...changes};
      cancelAnimationFrame(ui.frame);
      ui.frame = requestAnimationFrame(() => {
        if (panel.isConnected) send('theme', panel.dataset.spaceId, JSON.stringify(ui.theme));
      });
    };
    const choose = (point, harmony) => {
      ui.point = point;
      ui.harmony = harmony;
      set({colors: harmonyColors(point, harmony)});
    };
    const drag = e => {
      if (e.type === 'pointerdown') pad.setPointerCapture(e.pointerId);
      if (!pad.hasPointerCapture(e.pointerId)) return;
      const r = pad.getBoundingClientRect();
      choose(clampToPad({x: (e.clientX - r.x - r.width / 2) / (r.width * .42),
                         y: (e.clientY - r.y - r.height / 2) / (r.width * .42)}), ui.harmony);
    };
    pad.addEventListener('pointerdown', drag);
    pad.addEventListener('pointermove', drag);
    const presets = panel.querySelector('.theme-presets');
    for (const preset of THEME_PRESETS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', preset.name);
      button.title = preset.name;
      const colors = preset.theme.colors;
      button.style.background = colors.length === 0 ? 'linear-gradient(135deg, #f2f2f2, #9a9a9a)' :
          colors.length === 1 ? colors[0] : 'linear-gradient(135deg, ' + colors.join(', ') + ')';
      button.onclick = () => {
        if (colors.length) ui.point = pointOf(colors[0]);
        ui.harmony = detectHarmony(colors);
        set({colors});
      };
      presets.append(button);
    }
    panel.querySelector('.theme-row').addEventListener('click', e => {
      const action = e.target.closest('button')?.dataset.action;
      if (action === 'harmony') choose(ui.point, nextHarmony(ui.harmony));
      if (action === 'more') choose(ui.point,
          ui.theme.colors.length ? resizeHarmony(ui.harmony, 1) || ui.harmony : ui.harmony);
      if (action === 'fewer') {
        const fewer = resizeHarmony(ui.harmony, -1);
        if (fewer) choose(ui.point, fewer);
        else set({colors: []});
      }
    });
    panel.addEventListener('input', e => {
      if (e.target.type === 'range') set({[e.target.dataset.action]: Number(e.target.value)});
    });
  }
  pad.replaceChildren();
  if (colored) {
    harmonyPoints(ui.point, ui.harmony).forEach(({x, y}, i) => {
      const dot = document.createElement('span');
      dot.className = 'theme-dot';
      dot.toggleAttribute('data-main', i === 0);
      dot.style.left = (50 + x * 42) + '%';
      dot.style.top = (50 + y * 42) + '%';
      dot.style.background = theme.colors[i];
      pad.append(dot);
    });
  } else {
    const hint = document.createElement('span');
    hint.className = 'theme-pad-hint';
    hint.textContent = 'Click to pick a colour';
    pad.append(hint);
  }
  const [fewer, harmony, more] = panel.querySelectorAll('.theme-row button');
  fewer.disabled = !colored;
  harmony.disabled = !colored || !ui.harmony.offsets.length;
  ui.name ??= document.createTextNode('');
  ui.name.data = colored ? ui.harmony.name : 'No colour';
  if (harmony.lastChild !== ui.name) harmony.append(ui.name);
  more.disabled = colored && !resizeHarmony(ui.harmony, 1);
  for (const input of panel.querySelectorAll('input[type=range]')) {
    if (!input.matches(':active')) input.value = theme[input.dataset.action];
    input.disabled = input.dataset.action === 'opacity' && !colored;
  }
}

export function paint(root, frame, send, systemDark) {
  const current = paintTheme(frame.theme, frame.accent, systemDark);
  patch(root, frame.controls);
  for (const box of root.querySelectorAll('.background')) background(box, current);
  const panel = root.querySelector('.theme-editor');
  if (panel) editor(panel, frame.editorTheme ?? frame.theme, send);
  refreshBuildNote(root, frame.builtAt);
}

export function refreshBuildNote(root, builtAt) {
  const note = root.querySelector('.build-note:not([data-leaving])');
  if (!note) return;
  const info = buildNote(buildAgeDays(builtAt, Date.now()));
  const long = info?.long ?? '';
  if (notes.get(note) === long) return;
  notes.set(note, long);
  note.style.display = info ? '' : 'none';
  note.hidden = !info;
  if (info) {
    note.dataset.level = info.level;
    note.title = info.long;
    note.textContent = info.short;
  }
}
