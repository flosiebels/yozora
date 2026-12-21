// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {box, glyph} from './board_view.js';
import type {BoardView} from './board_view.js';
import {BOARD_COLORS, LINE_SIZES} from './whiteboard.js';
import type {Fill, TextScale} from './whiteboard.js';
import {fileName, lookOf, pictureOf, pngOf, save} from './board_export.js';

const tools = [
  [['select', 'Select and move', 'V', 'MousePointer2'], ['hand', 'Move the board', 'H', 'Hand']],
  [['pen', 'Draw', 'P', 'Pencil'], ['eraser', 'Rub out', 'E', 'Eraser']],
  [['rect', 'Rectangle', 'R', 'Square'], ['ellipse', 'Ellipse', 'O', 'Circle'],
   ['diamond', 'Diamond', 'D', 'Diamond'], ['arrow', 'Arrow', 'A', 'MoveUpRight'],
   ['line', 'Line', 'L', 'Minus']],
  [['text', 'Text', 'T', 'Type'], ['note', 'Sticky note', 'N', 'StickyNote']],
] as const;

export type Tool = typeof tools[number][number][0];
export interface Style {
  color: string;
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
  return bar;
}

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
  const bar = toolbar(panel, 'wb-tools', 'Tools');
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
  const history = toolbar(corner, 'wb-view-bar', 'History and zoom');
  const steps = box(history, 'wb-group');
  const undo = button(steps, 'Undo (⌘Z)', 'Undo2', actions.undo);
  const redo = button(steps, 'Redo (⇧⌘Z)', 'Redo2', actions.redo);
  const zoom = box(history, 'wb-group');
  button(zoom, 'Zoom out', 'ZoomOut', () => view.changeZoom(-1));
  const actual = button(zoom, 'Actual size', '', () => view.changeZoom(0), 'wb-button wb-zoom');
  button(zoom, 'Zoom in', 'ZoomIn', () => view.changeZoom(1));
  button(zoom, 'Show everything', 'Maximize', () => view.fit());
  const output = box(corner, 'wb-bar wb-export');
  const exportButton = button(output, '', 'Download', () => {
    if (output.querySelector('.wb-menu')) {
      close();
      return;
    }
    const menu = box(output, 'wb-menu');
    menu.role = 'menu';
    const what = view.selected().length ? 'Selection' : 'Board';
    exportButton.setAttribute('aria-expanded', 'true');
    for (const [kind, icon, label] of [
      ['PNG', 'Image', [what, ' as PNG image']],
      ['SVG', 'FileCode2', [what, ' as SVG drawing']],
      ['Copy', 'ClipboardCopy', ['Copy ', what.toLowerCase(), ' as image']],
    ] as const) {
      const choice = button(menu, '', icon, () => {
        close();
        void exportItems(view, kind, actions.notify);
      }, '');
      choice.role = 'menuitem';
      choice.append(...label);
    }
  }, 'wb-button wb-export-button');
  exportButton.append('Export');
  exportButton.setAttribute('aria-haspopup', 'menu');
  exportButton.setAttribute('aria-expanded', 'false');
  function close() {
    output.querySelector('.wb-menu')?.remove();
    exportButton.setAttribute('aria-expanded', 'false');
  }
  panel.addEventListener('pointerdown', e => {
    if (!output.contains(e.target as Node)) close();
  });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') close();
  });
  let signature = '';
  let previousLook = '';
  let selectionTools: HTMLElement|undefined;
  const pressed = new Map<HTMLButtonElement, (style: Style) => boolean>();
  return (tool: Tool, style: Style, canUndo: boolean, canRedo: boolean) => {
    actual.textContent = Math.round(view.zoom * 100) + '%';
    undo.disabled = !canUndo;
    redo.disabled = !canRedo;
    exportButton.disabled = !view.board.items.length;
    const picked = view.drawing ? [] : view.selected();
    const kinds: string[] = picked.length ? picked.map(i => i.kind) : [tool];
    const first = picked[0];
    const current: Style = {
      color: first && 'color' in first ? first.color : style.color,
      size: first && 'size' in first ? first.size : style.size,
      fill: first && 'fill' in first ? first.fill : style.fill,
      scale: first?.kind === 'text' ? first.scale : style.scale,
    };
    const next = JSON.stringify([kinds, current, picked.length, tool]);
    if (signature === next) return;
    signature = next;
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === tool));
    const last = panel.querySelector<HTMLElement>('.wb-style');
    const fill = kinds.some(k => ['rect', 'ellipse', 'diamond'].includes(k));
    const line = fill || kinds.some(k => ['stroke', 'pen', 'line', 'arrow'].includes(k));
    const text = kinds.includes('text');
    const colored = text || line || kinds.includes('note');
    if (!colored && !picked.length) {
      last?.remove();
      return;
    }
    const looks = last || toolbar(panel, 'wb-style', 'Look');
    if (!last) bar.before(looks);
    const layout = JSON.stringify([colored, line, fill, text]);
    // Keep focus, hover state and the backdrop layer through a selection
    // change. Only replace groups when the applicable tools change.
    if (!last || previousLook !== layout) {
      previousLook = layout;
      looks.replaceChildren();
      selectionTools = undefined;
      pressed.clear();
      addGroups(looks, colored, line, fill, text);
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
      button(group, 'Bring to front', 'BringToFront', () => actions.reorder(true));
      button(group, 'Send to back', 'SendToBack', () => actions.reorder(false));
      button(group, 'Duplicate', 'Copy', actions.duplicate);
      button(group, 'Delete (⌫)', 'Trash2', actions.delete);
    }
  };

  function addGroups(looks: HTMLElement, colored: boolean, line: boolean, fill: boolean, text: boolean) {
    if (colored) {
      const group = box(looks, 'wb-group');
      for (const color of BOARD_COLORS) {
        const name = color === 'ink' ? 'Ink' : color;
        const swatch = button(group, name, '', () => actions.style({color}), 'wb-swatch');
        swatch.setAttribute('aria-label', color === 'ink' ? name : 'Colour ' + color);
        pressed.set(swatch, style => style.color === color);
        swatch.style.color = color === 'ink' ? 'currentColor' : color;
      }
    }
    if (line) {
      const group = box(looks, 'wb-group');
      LINE_SIZES.forEach((size, index) => {
        const label = ['Fine', 'Medium', 'Bold'][index]!;
        const b = button(group, label, '', () => actions.style({size}));
        b.setAttribute('aria-label', label + ' line');
        pressed.set(b, style => style.size === size);
        const sample = document.createElement('span');
        sample.className = 'wb-line-sample';
        sample.style.height = size + 'px';
        b.append(sample);
      });
    }
    if (fill) {
      const group = box(looks, 'wb-group');
      for (const [key, label] of [['none', 'No fill'], ['tint', 'Light fill'], ['solid', 'Solid fill']] as const) {
        const b = button(group, label, '', () => actions.style({fill: key}));
        pressed.set(b, style => style.fill === key);
        const sample = document.createElement('span');
        sample.className = 'wb-fill-sample';
        sample.dataset['fill'] = key;
        b.append(sample);
      }
    }
    if (text) {
      const group = box(looks, 'wb-group');
      for (const [scale, label] of [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] as const) {
        const b = button(group, label + ' text', '', () => actions.style({scale}), 'wb-button wb-letter');
        pressed.set(b, style => style.scale === scale);
        b.dataset['scale'] = scale;
        b.textContent = 'A';
      }
    }
  }
}

async function exportItems(view: BoardView, kind: string, notify: (message: string) => void) {
  const selected = view.selected();
  const picture = await pictureOf(view.board.id,
      selected.length ? selected : view.board.items, lookOf(view.surface));
  if (!picture) {
    notify('Add something to your board first.');
    return;
  }
  if (kind === 'SVG') {
    save(new Blob([picture.svg], {type: 'image/svg+xml'}), fileName(view.board.name, 'svg'));
    return;
  }
  const image = await pngOf(picture);
  if (image && kind === 'Copy') {
    try {
      await navigator.clipboard.write([new ClipboardItem({'image/png': image})]);
      notify('Copied as an image.');
    } catch {
      notify('Clipboard unavailable. Save as a PNG instead.');
    }
  } else if (image) {
    save(image, fileName(view.board.name, 'png'));
  } else {
    notify('Could not export this board.');
  }
}
