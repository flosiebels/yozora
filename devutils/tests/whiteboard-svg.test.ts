// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import { type BoardItem, roomIn } from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard.ts';
import {
  arrowHead,
  boardSvg,
  diamondPoints,
  lettersOf,
  shapePath,
} from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard_svg.ts';

const look = { ink: '#111111', page: '#ffffff', card: '#fafafa', muted: '#888888' };
/** Lines of at most twenty letters, as a stand-in for measuring them. */
const wrap = (text: string) => text.split('\n').map((line) => line.match(/.{1,20}/g) ?? ['']);
const room = (item: Parameters<typeof roomIn>[0]) => roomIn(item, 25);
const picture = (items: BoardItem[], images: Record<string, string> = {}) =>
  boardSvg(items, { look, images, wrap, room });

describe('shapes that need computing', () => {
  it("puts the diamond's corners at the middle of each side", () => {
    assert.equal(diamondPoints({ x: 0, y: 0, width: 100, height: 60 }), '50,0 100,30 50,60 0,30');
    assert.equal(shapePath('diamond', { x: 0, y: 0, width: 100, height: 60 }), 'M50 0L100 30L50 60L0 30Z');
  });

  it('rounds the corners of a rectangle, no further than there is room', () => {
    assert.match(shapePath('rect', { x: 0, y: 0, width: 100, height: 60 }), /^M8 0H92A8 8 0 0 1 100 8V52A.*Z$/);
    assert.match(shapePath('rect', { x: 0, y: 0, width: 100, height: 6 }), /^M3 0H97A3 3 /);
  });

  it('gives an arrow a head at its end, and none to a zero-length line', () => {
    const head = arrowHead({ x1: 0, y1: 0, x2: 100, y2: 0, size: 4 });
    // Two strokes that meet at the point of the arrow.
    assert.match(head, /^M\S+ \S+L100 0L\S+ \S+$/);
    assert.equal(arrowHead({ x1: 5, y1: 5, x2: 5, y2: 5, size: 4 }), '');
    // Never longer than the line it is on.
    const short = arrowHead({ x1: 0, y1: 0, x2: 10, y2: 0, size: 8 });
    assert.ok(Number(short.slice(1).split(' ')[0]) > 3);
  });
});

describe('board as an image', () => {
  it('is empty when there is nothing to draw', () => {
    assert.equal(picture([]), null);
  });

  it('fits its content with a margin, on the board background', () => {
    const made = picture([
      {
        id: 'r',
        kind: 'rect',
        x: 1000,
        y: 2000,
        width: 200,
        height: 100,
        color: 'ink',
        size: 4,
        fill: 'none',
      },
    ]);
    assert.partialDeepStrictEqual(made, { width: 264, height: 164 });
    assert.ok(made?.svg.includes('<rect width="264" height="164" fill="#ffffff"/>'));
    // Moved to the corner of the picture, in the board's ink.
    assert.ok(made?.svg.includes('<rect x="32" y="32" width="200" height="100"'));
    assert.ok(made?.svg.includes('stroke="#111111"'));
  });

  it('draws every item type', () => {
    const made = picture(
      [
        { id: 's', kind: 'stroke', points: [0, 0, 10, 10], color: '#ff6b6b', size: 4 },
        {
          id: 'e',
          kind: 'ellipse',
          x: 0,
          y: 0,
          width: 80,
          height: 40,
          color: '#5aa9ff',
          size: 2,
          fill: 'tint',
        },
        {
          id: 'd',
          kind: 'diamond',
          x: 0,
          y: 0,
          width: 80,
          height: 40,
          color: 'ink',
          size: 2,
          fill: 'solid',
        },
        { id: 'a', kind: 'line', x1: 0, y1: 0, x2: 50, y2: 50, color: 'ink', size: 4, arrow: true },
        {
          id: 't',
          kind: 'text',
          x: 0,
          y: 60,
          width: 200,
          height: 50,
          text: 'two\nlines',
          color: 'ink',
          scale: 'l',
        },
        {
          id: 'n',
          kind: 'note',
          x: 100,
          y: 0,
          width: 200,
          height: 160,
          text: 'a note',
          color: '#f5d547',
        },
        {
          id: 'k',
          kind: 'link',
          x: 0,
          y: 200,
          width: 280,
          url: 'https://www.example.com/',
          title: 'Example',
        },
        {
          id: 'c',
          kind: 'capture',
          x: 0,
          y: 300,
          width: 40,
          height: 30,
          image: 'c.png',
          url: 'https://a.example/',
          title: '',
        },
      ],
      { 'c.png': 'data:image/png;base64,AAAA' },
    )?.svg;
    assert.ok(made.includes('<ellipse'));
    assert.ok(made.includes('fill-opacity="0.18"'));
    assert.ok(made.includes('<polygon'));
    assert.equal(made?.match(/<tspan/g).length, 5);
    assert.ok(made.includes('>two</tspan>'));
    assert.ok(made.includes('fill="#f5d547"'));
    assert.ok(made.includes('>Example</tspan>'));
    assert.ok(made.includes('>example.com</tspan>'));
    assert.ok(made.includes('href="data:image/png;base64,AAAA"'));
  });

  it('sets the text of a shape in its middle, in letters that can be read on it', () => {
    const shape = { id: 'r', kind: 'rect', x: 0, y: 0, width: 200, height: 100, color: '#5aa9ff', size: 4, text: 'Label' };
    const lettering = (more: object) =>
      picture([{ ...shape, ...more } as BoardItem])?.svg.match(/<text .*?>/)?.[0] ?? '';
    // Moved by the margin of 32 points.
    assert.match(lettering({ fill: 'none' }), /x="132" .* fill="#111111" text-anchor="middle"/);
    assert.match(lettering({ fill: 'solid' }), /fill="#1d1d1f"/);
    assert.match(lettering({ fill: 'solid', color: 'ink' }), /fill="#ffffff"/);
    assert.match(lettering({ fill: 'none', font: 40 }), /font-size="40"/);
    assert.equal(lettering({ fill: 'none', text: undefined }), '');
  });

  it('begins lines that are read from the right on the right', () => {
    const made = picture([
      {
        id: 't',
        kind: 'text',
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        text: 'שלום\nwith שלום\nand more\n(1) مرحبا',
        color: 'ink',
        scale: 'm',
      },
    ])?.svg;
    const texts = [...made.matchAll(/<text x="(\d+)" y="([\d.]+)"[^>]*?( direction="rtl")? xml:space="preserve">(.*?)<\/text>/g)];
    assert.deepEqual(texts.map(([, x, y, right, spans]) => [x, y, Boolean(right), spans?.match(/<tspan/g)?.length]),
        [['232', '51.4', true, 1], ['32', '76.6', false, 2], ['232', '127', true, 1]]);
  });

  it('shows that a title goes on where its card ends', () => {
    const card = { id: 'k', kind: 'link', x: 0, y: 0, width: 280, url: 'https://example.com/' } as const;
    const title = (words: string) => picture([{ ...card, title: words }])?.svg.match(/>([^<]*)<\/tspan>/)?.[1];
    assert.equal(title('A title of more than twenty letters'), 'A title of more than…');
    assert.equal(title('No longer\nthan that'), 'No longer than that');
  });

  it('writes text as text, whatever it contains', () => {
    const made = picture([
      {
        id: 't',
        kind: 'text',
        x: 0,
        y: 0,
        width: 200,
        height: 20,
        text: '<script>"&',
        color: 'ink',
        scale: 'm',
      },
    ])?.svg;
    assert.ok(made.includes('&lt;script&gt;&quot;&amp;'));
    assert.ok(!made.includes('<script>'));
  });

  it('drops characters XML cannot hold and keeps the rest', () => {
    const made = picture([
      {
        id: 't',
        kind: 'text',
        x: 0,
        y: 0,
        width: 200,
        height: 20,
        // A null, a bell, a form feed, an escape, half a pair, and the two that are no characters.
        text: 'a\u0000b\u0007c\u000Cd\u001Be\uD83Df\uDE00g\uFFFEh\uFFFF',
        color: 'ink',
        scale: 'm',
      },
      {
        id: 'n',
        kind: 'note',
        x: 0,
        y: 100,
        width: 200,
        height: 160,
        text: 'tab\there 😀 é',
        color: '#f5d547',
      },
    ])?.svg;
    assert.ok(made.includes('>abcdefgh</tspan>'));
    // A tab, a whole pair and a letter with an accent are text like any other.
    assert.ok(made.includes('>tab\there 😀 é</tspan>'));
    // Nothing is left in the file that would keep a program from reading it.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters looked for.
    assert.doesNotMatch(made, /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u);
  });

  it('marks where an unreadable image was', () => {
    const made = picture([
      {
        id: 'c',
        kind: 'capture',
        x: 0,
        y: 0,
        width: 40,
        height: 30,
        image: 'gone.png',
        url: 'https://a.example/',
        title: '',
      },
    ])?.svg;
    assert.ok(!made.includes('<image'));
    assert.ok(made.includes('stroke-dasharray'));
  });

  it('leaves out the background on request', () => {
    const made = boardSvg(
      [{ id: 's', kind: 'stroke', points: [0, 0, 10, 10], color: 'ink', size: 4 }],
      { look, images: {}, wrap, room, background: false },
    )?.svg;
    assert.ok(!made.includes('fill="#ffffff"'));
  });
});

describe('letters', () => {
  it('are whole however many characters make one: a family emoji, a flag, a letter with its accent', () => {
    assert.deepEqual(lettersOf('a👨‍👩‍👧🇩🇪e\u0301'), ['a', '👨‍👩‍👧', '🇩🇪', 'e\u0301']);
    assert.deepEqual(lettersOf(''), []);
  });
});
