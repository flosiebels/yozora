// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {box, glyph} from './board_view.js';
import type {BoardView} from './board_view.js';
import {percent, text} from './language.js';
import {BOARD_COLORS, isShape, isWritten, LINE_SIZES} from './whiteboard.js';
import type {BoardItem, Fill, TextScale} from './whiteboard.js';
import {fileName, lookOf, pictureOf, pngOf, save} from './board_export.js';

const tools = [
  [['select', text('Select and move'), 'V', 'MousePointer2'], ['hand', text('Move the board'), 'H', 'Hand']],
  [['pen', text('Draw'), 'P', 'Pencil'], ['eraser', text('Rub out'), 'E', 'Eraser']],
  [['rect', text('Rectangle'), 'R', 'Square'], ['ellipse', text('Ellipse'), 'O', 'Circle'],
   ['diamond', text('Diamond'), 'D', 'Diamond'], ['arrow', text('Arrow'), 'A', 'MoveUpRight'],
   ['line', text('Line'), 'L', 'Minus']],
  [['text', text('Text'), 'T', 'Type'], ['note', text('Sticky note'), 'N', 'StickyNote']],
] as const;

const colors: Readonly<Record<string, string>> = {
  'ink': text('Ink'), '#ff6b6b': text('Red'), '#ffb84d': text('Orange'), '#f5d547': text('Yellow'),
  '#5ad67d': text('Green'), '#5aa9ff': text('Blue'), '#c58bff': text('Purple'),
};

export type Tool = typeof tools[number][number][0];
export interface Style {
  color: string;
  /** The colour of sticky notes, which is chosen for them alone. */
  note: string;
  size: number;
  fill: Fill;
  scale: TextScale;
}

export function button(parent: HTMLElement, label: string, icon: string, click: () => void,
                       className = 'wb-button') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  if (label) {
    b.title = label;
    b.setAttribute('aria-label', label);
  }
  if (icon) b.append(glyph(icon));
  b.onclick = click;
  parent.append(b);
  return b;
}

function toolbar(parent: HTMLElement, className: string, label: string) {
  const bar = box(parent, 'wb-bar ' + className);
  bar.role = 'toolbar';
  bar.setAttribute('aria-label', label);
  // What is typed goes on being typed while its look is changed.
  bar.addEventListener('mousedown', e => e.preventDefault());
  return bar;
}

// ─── Menus ───────────────────────────────────────────────────────────────────

export interface Choice { label: string; icon?: string; run: () => void; }

let shut = () => {};

/** Where a menu is in the window: its top left corner, or with `end` its top right one. */
interface Place { x: number; y: number; end?: boolean; }

/**
 * Opens a menu, for the button that has it if there is one. Only one is open
 * at a time, and it goes away with anything done elsewhere.
 */
export function openMenu(parent: HTMLElement, at: Place, groups: Choice[][], owner?: HTMLButtonElement) {
  shut();
  const menu = box(parent, 'wb-menu');
  menu.role = 'menu';
  menu.addEventListener('mousedown', e => e.preventDefault());
  menu.addEventListener('contextmenu', e => e.preventDefault());
  for (const group of groups) {
    if (!group.length) continue;
    const part = box(menu, 'wb-menu-part');
    for (const {label, icon, run} of group) {
      const choice = button(part, '', icon ?? '', () => {
        shut();
        run();
      }, '');
      choice.role = 'menuitem';
      choice.append(label);
    }
  }
  const area = parent.getBoundingClientRect();
  const x = at.x - area.x - (at.end ? menu.offsetWidth : 0);
  menu.style.left = Math.max(8, Math.min(x, area.width - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(at.y - area.y, area.height - menu.offsetHeight - 8)) + 'px';
  owner?.setAttribute('aria-expanded', 'true');

  const listeners = new AbortController();
  const options = {signal: listeners.signal, capture: true};
  shut = () => {
    shut = () => {};
    listeners.abort();
    if (menu.contains(document.activeElement)) owner?.focus();
    menu.remove();
    owner?.setAttribute('aria-expanded', 'false');
  };
  const away = (e: Event) => {
    if (!menu.contains(e.target as Node) && !owner?.contains(e.target as Node)) shut();
  };
  window.addEventListener('pointerdown', away, options);
  window.addEventListener('wheel', away, options);
  window.addEventListener('blur', () => shut(), options);
  window.addEventListener('keydown', e => {
    const choices = [...menu.querySelectorAll('button')];
    const now = choices.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') choices[(now + 1) % choices.length]?.focus();
    else if (e.key === 'ArrowUp') choices[(Math.max(now, 0) + choices.length - 1) % choices.length]?.focus();
    else if (e.key === 'Escape') shut();
    else if (now >= 0 && (e.key === 'Enter' || e.key === ' ')) return;
    else if (['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) return;
    else return shut();
    e.preventDefault();
    e.stopPropagation();
  }, options);
  // Opened from the keyboard, it is used from the keyboard.
  if (owner && owner === document.activeElement) menu.querySelector('button')?.focus();
}

/** Gives a button a menu, which another click on the button puts away. */
export function hasMenu(owner: HTMLButtonElement, parent: HTMLElement, place: () => Place, groups: () => Choice[][]) {
  owner.setAttribute('aria-haspopup', 'menu');
  owner.setAttribute('aria-expanded', 'false');
  owner.onclick = () => {
    if (owner.getAttribute('aria-expanded') === 'true') shut();
    else openMenu(parent, place(), groups(), owner);
  };
}

// ─── The bars ────────────────────────────────────────────────────────────────

interface Actions {
  choose: (next: Tool) => void;
  style: (change: Partial<Style>) => void;
  delete: () => void;
  duplicate: () => void;
  reorder: (front: boolean) => void;
  undo: () => void;
  redo: () => void;
  notify: (message: string) => void;
}

export function keyTool(key: string) {
  return tools.flat().find(tool => tool[2] === key.toUpperCase())?.[0];
}

export function controls(panel: HTMLElement, view: BoardView, actions: Actions) {
  // The tools, and right above them what goes with the one in use, or with
  // what is picked out.
  const dock = box(panel, 'wb-dock');
  const lost = button(dock, '', 'Maximize', () => view.fit(), 'wb-bar wb-lost');
  lost.append(text('Show everything'));
  const looks = toolbar(dock, 'wb-style', text('Look'));
  looks.hidden = true;
  const bar = toolbar(dock, 'wb-tools', text('Tools'));
  const buttons = new Map<Tool, HTMLButtonElement>();
  for (const group of tools) {
    const row = box(bar, 'wb-group');
    for (const [key, label, press, icon] of group) {
      const b = button(row, label, icon, () => actions.choose(key));
      b.title = label + ' (' + press + ')';
      buttons.set(key, b);
    }
  }
  const corner = box(panel, 'wb-corner');
  const history = toolbar(corner, 'wb-view-bar', text('History and zoom'));
  const steps = box(history, 'wb-group');
  const undo = button(steps, text('Undo (⌘Z)'), 'Undo2', actions.undo);
  const redo = button(steps, text('Redo (⇧⌘Z)'), 'Redo2', actions.redo);
  const zoom = box(history, 'wb-group');
  button(zoom, text('Zoom out'), 'ZoomOut', () => view.changeZoom(-1));
  const actual = button(zoom, text('Actual size'), '', () => view.changeZoom(0), 'wb-button wb-zoom');
  button(zoom, text('Zoom in'), 'ZoomIn', () => view.changeZoom(1));
  button(zoom, text('Show everything'), 'Maximize', () => view.fit());
  const output = box(corner, 'wb-bar wb-export');
  output.addEventListener('mousedown', e => e.preventDefault());
  const exportButton = button(output, '', 'Download', () => {}, 'wb-button wb-export-button');
  exportButton.append(text('Export'));
  const underExport = () => {
    const {right, bottom} = output.getBoundingClientRect();
    return {x: right, y: bottom + 6, end: true};
  };
  hasMenu(exportButton, panel, underExport, () => {
    const some = view.selected().length > 0;
    return [([
      ['PNG', 'Image', some ? text('Selection as PNG image') : text('Board as PNG image')],
      ['SVG', 'FileCode2', some ? text('Selection as SVG drawing') : text('Board as SVG drawing')],
      ['Copy', 'ClipboardCopy', some ? text('Copy selection as image') : text('Copy board as image')],
    ] as const).map(([kind, icon, label]) => ({label, icon, run: () => void exportItems(view, kind, actions.notify)}))];
  });
  let signature = '';
  let previousLook = '';
  let selectionTools: HTMLElement|undefined;
  const pressed = new Map<HTMLButtonElement, (look: ReturnType<typeof lookIn>) => boolean>();
  return (tool: Tool, style: Style, canUndo: boolean, canRedo: boolean) => {
    actual.textContent = percent(view.camera.zoom);
    undo.disabled = !canUndo;
    redo.disabled = !canRedo;
    exportButton.disabled = !view.items.length;
    lost.hidden = !view.lost || view.drawing || view.moving;
    const picked = view.drawing ? [] : view.selected();
    const kinds: string[] = picked.length ? picked.map(i => i.kind) : [tool];
    const current = lookIn(picked, tool, style);
    const fill = kinds.some(k => ['rect', 'ellipse', 'diamond'].includes(k));
    const line = fill || kinds.some(k => ['stroke', 'pen', 'line', 'arrow'].includes(k));
    const lettering = kinds.some(k => k === 'text' || k === 'note') ||
        picked.some(item => isShape(item) && (item.text || item.id === view.typing));
    const colored = lettering || line;
    const next = JSON.stringify([colored, fill, line, lettering, current, picked.length > 0, tool]);
    if (signature === next) return;
    signature = next;
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === tool));
    looks.hidden = !colored && !picked.length;
    if (looks.hidden) return;
    const layout = JSON.stringify([colored, line, fill, lettering]);
    // Keep focus, hover state and the backdrop layer through a selection
    // change. Only replace groups when the applicable tools change.
    if (previousLook !== layout) {
      previousLook = layout;
      looks.replaceChildren();
      selectionTools = undefined;
      pressed.clear();
      addGroups(looks, colored, line, fill, lettering);
    }
    for (const [b, test] of pressed) {
      b.setAttribute('aria-pressed', String(test(current)));
    }
    if (!picked.length && selectionTools) {
      selectionTools.remove();
      selectionTools = undefined;
    } else if (picked.length && !selectionTools) {
      const group = box(looks, 'wb-group');
      selectionTools = group;
      button(group, text('Bring to front'), 'BringToFront', () => actions.reorder(true));
      button(group, text('Send to back'), 'SendToBack', () => actions.reorder(false));
      button(group, text('Duplicate'), 'Copy', actions.duplicate);
      button(group, text('Delete (⌫)'), 'Trash2', actions.delete);
    }
  };

  function addGroups(looks: HTMLElement, colored: boolean, line: boolean, fill: boolean, lettering: boolean) {
    if (colored) {
      const group = box(looks, 'wb-group');
      for (const color of BOARD_COLORS) {
        const swatch = button(group, colors[color] ?? color, '', () => actions.style({color}), 'wb-swatch');
        pressed.set(swatch, style => style.color === color);
        swatch.style.color = color === 'ink' ? 'currentColor' : color;
      }
    }
    if (line) {
      const group = box(looks, 'wb-group');
      LINE_SIZES.forEach((size, index) => {
        const [label, about] = [
          [text('Fine'), text('Fine line')], [text('Medium'), text('Medium line')],
          [text('Bold'), text('Bold line')],
        ][index] as [string, string];
        const b = button(group, label, '', () => actions.style({size}));
        b.setAttribute('aria-label', about);
        pressed.set(b, style => style.size === size);
        const sample = document.createElement('span');
        sample.className = 'wb-line-sample';
        sample.style.height = size + 'px';
        b.append(sample);
      });
    }
    if (fill) {
      const group = box(looks, 'wb-group');
      for (const [key, label] of [['none', text('No fill')], ['tint', text('Light fill')], ['solid', text('Solid fill')]] as const) {
        const b = button(group, label, '', () => actions.style({fill: key}));
        pressed.set(b, style => style.fill === key);
        const sample = document.createElement('span');
        sample.className = 'wb-fill-sample';
        sample.dataset['fill'] = key;
        b.append(sample);
      }
    }
    if (lettering) {
      const group = box(looks, 'wb-group');
      for (const [scale, label] of [
        ['s', text('Small text')], ['m', text('Medium text')],
        ['l', text('Large text')],
      ] as const) {
        const b = button(group, label, '', () => actions.style({scale}), 'wb-button wb-letter');
        pressed.set(b, style => style.scale === scale);
        b.dataset['scale'] = scale;
        b.textContent = 'A';
      }
    }
  }
}

/** What the choices of looks stand at: the first of what is picked out, or what the next thing will have. */
function lookIn(picked: readonly BoardItem[], tool: Tool, style: Style) {
  const first = <T>(find: (item: BoardItem) => T|undefined) => {
    for (const item of picked) {
      const value = find(item);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  return {
    color: first(item => 'color' in item ? item.color : undefined) ?? (tool === 'note' ? style.note : style.color),
    size: first(item => 'size' in item ? item.size : undefined) ?? style.size,
    fill: first(item => 'fill' in item ? item.fill : undefined) ?? style.fill,
    // Letters that were made larger or smaller by hand are none of the sizes.
    scale: first(item => isWritten(item) ? item.font ? '' : item.scale ?? 'm' : undefined) ?? style.scale,
  };
}

async function exportItems(view: BoardView, kind: string, notify: (message: string) => void) {
  const selected = view.selected();
  const picture = await pictureOf(view.board.id,
      selected.length ? selected : view.board.items, lookOf(view.element));
  if (!picture) return;
  if (kind === 'SVG') {
    save(new Blob([picture.svg], {type: 'image/svg+xml'}), fileName(view.board.name, 'svg'));
    return;
  }
  const image = await pngOf(picture);
  if (image && kind === 'Copy') {
    try {
      await navigator.clipboard.write([new ClipboardItem({'image/png': image})]);
      notify(text('Copied'));
    } catch {
      notify(text('It could not be copied'));
    }
  } else if (image) {
    save(image, fileName(view.board.name, 'png'));
  } else {
    notify(text('The picture could not be made'));
  }
}
