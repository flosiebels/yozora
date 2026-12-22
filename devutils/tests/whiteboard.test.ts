// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  allowedMove,
  BOARD,
  BOARD_COLORS,
  type BoardItem,
  boardName,
  boardUrl,
  boundsOf,
  boundsOfAll,
  captureRect,
  copiesOf,
  dragHandle,
  handlesOf,
  MAX_ITEMS,
  moved,
  NOTE_COLOR,
  nextFreeSpot,
  overlaps,
  readItems,
  readWhiteboard,
  rectFrom,
  resized,
  withAddedSince,
  zoomStep,
  zoomToFit,
} from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard.ts';

const text = (id: string, more: object = {}) => ({
  id,
  kind: 'text',
  x: 10,
  y: 20,
  width: 300,
  height: 25,
  text: 'hello',
  color: BOARD_COLORS[1],
  scale: 'm',
  ...more,
});
const rect = (id: string, more: object = {}): BoardItem =>
  ({
    id,
    kind: 'rect',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    color: 'ink',
    size: 4,
    fill: 'none',
    ...more,
  }) as BoardItem;
const line = (id: string, more: object = {}): BoardItem =>
  ({
    id,
    kind: 'line',
    x1: 10,
    y1: 10,
    x2: 110,
    y2: 60,
    color: 'ink',
    size: 4,
    arrow: true,
    ...more,
  }) as BoardItem;

describe('items from a page or file', () => {
  it('keeps every valid item type unchanged', () => {
    const items = [
      text('t1'),
      rect('r1', { fill: 'tint' }),
      rect('e1', { kind: 'ellipse', fill: 'solid' }),
      rect('d1', { kind: 'diamond' }),
      line('a1'),
      line('l1', { arrow: false }),
      { id: 's1', kind: 'stroke', points: [1, 2, 30, 40], color: 'ink', size: 8 },
      {
        id: 'n1',
        kind: 'note',
        x: 5,
        y: 6,
        width: 200,
        height: 160,
        text: 'note',
        color: NOTE_COLOR,
      },
      { id: 'k1', kind: 'link', x: 5, y: 6, width: 280, url: 'https://example.com/', title: 'Ex' },
      {
        id: 'c1',
        kind: 'capture',
        x: 1,
        y: 2,
        width: 400,
        height: 300,
        image: 'c1.png',
        url: 'https://example.com/a',
        title: 'A',
      },
    ];
    assert.deepEqual(readItems(items), items);
  });

  it('drops anything that is not an item', () => {
    assert.deepEqual(readItems([
        null,
        'text',
        { id: 'x', kind: 'nothing', x: 1, y: 1 },
        { id: '../up', kind: 'text', x: 1, y: 1, text: 'no' },
        text('t2', { text: 7 }),
        { id: 's', kind: 'stroke', points: [1, 2, 3], color: 'ink', size: 3 },
        rect('r', { width: 'wide' }),
        line('l', { x2: Number.NaN }),
        { id: 'n', kind: 'note', x: 1, y: 1 },
      ]), []);
    assert.deepEqual(readItems('nothing'), []);
  });

  it('never keeps a card or image that links anywhere but a web page', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'chrome://settings', 'nope']) {
      assert.deepEqual(readItems([{ id: 'k', kind: 'link', x: 0, y: 0, width: 280, url, title: '' }]), []);
    }
    assert.equal(boardUrl('https://example.com/a b'), 'https://example.com/a%20b');
  });

  it('never keeps an image whose source is a file path', () => {
    for (const image of ['../x.png', 'a/b.png', 'x.jpg', '.png', 'x.png/../../y']) {
      assert.deepEqual(readItems([
          {
            id: 'c',
            kind: 'capture',
            x: 0,
            y: 0,
            width: 50,
            height: 50,
            image,
            url: 'https://a.example/',
            title: '',
          },
        ]), []);
    }
  });

  it('moves out-of-bounds items back onto the board and resets unknown styles', () => {
    const [tidy] = readItems([
      text('t1', { x: -50, y: 1e9, width: 5, color: 'url(evil)', scale: 'huge' }),
    ]);
    assert.partialDeepStrictEqual(tidy, { x: 0, y: BOARD.height, width: 40, color: 'ink', scale: 'm' });
    const [shape] = readItems([rect('r', { fill: 'plaid', size: 900, width: 1 })]);
    assert.partialDeepStrictEqual(shape, { fill: 'none', size: 24, width: 4 });
    const [note] = readItems([{ id: 'n', kind: 'note', x: 0, y: 0, text: 'x', color: 'nope' }]);
    assert.partialDeepStrictEqual(note, { color: NOTE_COLOR, width: 200, height: 160 });
  });

  it('keeps one item per id and no more than a board can hold', () => {
    assert.equal(readItems([text('same'), text('same', { text: 'again' })]).length, 1);
    const many = Array.from({ length: MAX_ITEMS + 50 }, (_, index) => text(`t${index}`));
    assert.equal(readItems(many).length, MAX_ITEMS);
  });
});

describe("merging a page's items with a board changed meanwhile", () => {
  const [a, b, c, d] = readItems([text('a'), text('b'), text('c'), text('d')]) as [
    BoardItem,
    BoardItem,
    BoardItem,
    BoardItem,
  ];

  it("keeps items added elsewhere, after the page's items", () => {
    // The page had a and b, and sends them with one more; a card came meanwhile.
    assert.deepEqual(withAddedSince([a, b, d], [a, b, c], new Set(['a', 'b', 'd'])), [a, b, d, c]);
  });

  it('drops what the page removed', () => {
    // The page had b and does not send it: it took it away, and that stays so.
    assert.deepEqual(withAddedSince([a], [a, b, c], new Set(['a', 'b'])), [a, c]);
    assert.equal(withAddedSince([a], [a, b], new Set(['a', 'b'])), null);
  });

  it("prefers the page's version of items both have", () => {
    const moved = { ...a, x: 500 } as BoardItem;
    assert.deepEqual(withAddedSince([moved], [a, c], new Set(['a'])), [moved, c]);
  });

  it('adds nothing when nothing was added meanwhile', () => {
    assert.equal(withAddedSince([a, b], [a, b], new Set(['a', 'b'])), null);
    assert.equal(withAddedSince([], [], new Set()), null);
  });

  it('holds no more than a board can', () => {
    const full = readItems(Array.from({ length: MAX_ITEMS }, (_, index) => text(`i${index}`)));
    assert.equal(withAddedSince(full, [c], new Set()), null);
    assert.equal(withAddedSince(full.slice(1), [c, d], new Set()).length, MAX_ITEMS);
  });
});

describe('whiteboard from its file', () => {
  it('is read with its items cleaned up and its name made valid', () => {
    const board = readWhiteboard({
      id: 'b1',
      profileId: 'default',
      name: '  Trip   to Kyoto  ',
      items: [text('t1'), { id: 'bad' }],
      createdAt: 5,
      updatedAt: 9,
    });
    assert.partialDeepStrictEqual(board, { id: 'b1', name: 'Trip to Kyoto', createdAt: 5, updatedAt: 9 });
    assert.equal(board?.items.length, 1);
  });

  it('is empty when the file is not a whiteboard', () => {
    assert.equal(readWhiteboard(null), null);
    assert.equal(readWhiteboard({ id: '../x', profileId: 'default' }), null);
    assert.equal(readWhiteboard({ id: 'b1' }), null);
  });

  it('has a name even when given none', () => {
    assert.equal(boardName('   '), 'Untitled Whiteboard');
    assert.equal(boardName(7, 'Mine'), 'Mine');
    assert.equal(boardName('x'.repeat(200)).length, 80);
  });
});

describe('bounds', () => {
  it('is the rectangle each item type covers', () => {
    assert.deepEqual(boundsOf(rect('r')), { x: 100, y: 100, width: 200, height: 100 });
    assert.deepEqual(boundsOf(line('l', { x1: 110, y1: 60, x2: 10, y2: 10 })), {
      x: 10,
      y: 10,
      width: 100,
      height: 50,
    });
    assert.deepEqual(boundsOf({ id: 's', kind: 'stroke', points: [5, 50, 30, 10, 20, 40], color: 'ink', size: 4 }), { x: 5, y: 10, width: 25, height: 40 });
    // A card is as high as cards are.
    assert.equal(boundsOf({
        id: 'k',
        kind: 'link',
        x: 1,
        y: 2,
        width: 280,
        url: 'https://a.example/',
        title: '',
      }).height, 64);
  });

  it('is one rectangle around several, and none around none', () => {
    assert.deepEqual(boundsOfAll([rect('a'), rect('b', { x: 400, y: 50 })]), {
      x: 100,
      y: 50,
      width: 500,
      height: 150,
    });
    assert.equal(boundsOfAll([]), null);
  });

  it('tells whether two rectangles overlap', () => {
    const box = { x: 0, y: 0, width: 10, height: 10 };
    assert.equal(overlaps(box, { x: 5, y: 5, width: 10, height: 10 }), true);
    assert.equal(overlaps(box, { x: 11, y: 0, width: 5, height: 5 }), false);
    assert.deepEqual(rectFrom(30, 40, 10, 5), { x: 10, y: 5, width: 20, height: 35 });
  });
});

describe('moving', () => {
  it('moves every item type by an offset', () => {
    assert.partialDeepStrictEqual(moved(rect('r'), 10, -20), { x: 110, y: 80 });
    assert.partialDeepStrictEqual(moved(line('l'), 5, 5), { x1: 15, y1: 15, x2: 115, y2: 65 });
    assert.deepEqual(moved({ id: 's', kind: 'stroke', points: [1, 2, 3, 4], color: 'ink', size: 4 }, 10, 20)
        .points, [11, 22, 13, 24]);
  });

  it('stops items moved together at the board edge, together', () => {
    const pair = [rect('a', { x: 10, y: 10 }), rect('b', { x: 300, y: 10 })];
    assert.deepEqual(allowedMove(pair, -50, -50), { dx: -10, dy: -10 });
    assert.equal(allowedMove(pair, 1e9, 0).dx, BOARD.width - 500);
    assert.deepEqual(allowedMove([], 5, 5), { dx: 0, dy: 0 });
  });

  it('places copies slightly offset, each with a new id', () => {
    let next = 0;
    const copies = copiesOf([rect('a'), line('l')], () => `new${++next}`);
    assert.deepEqual(copies.map((item) => item.id), ['new1', 'new2']);
    assert.partialDeepStrictEqual(copies[0], { x: 124, y: 124, width: 200 });
    assert.partialDeepStrictEqual(copies[1], { x1: 34, y1: 34 });
  });
});

describe('resizing', () => {
  const from = { x: 100, y: 100, width: 200, height: 100 };

  it('uses the rectangle from the dragged handle and never flips', () => {
    assert.deepEqual(dragHandle(from, 'se', 400, 300), { x: 100, y: 100, width: 300, height: 200 });
    assert.deepEqual(dragHandle(from, 'nw', 50, 80), { x: 50, y: 80, width: 250, height: 120 });
    assert.deepEqual(dragHandle(from, 'e', 250, 999), { x: 100, y: 100, width: 150, height: 100 });
    // Dragged past the opposite side, it stops there.
    assert.equal(dragHandle(from, 'e', 0, 0).width, 4);
    assert.equal(dragHandle(from, 'n', 0, 900).height, 4);
  });

  it('keeps the aspect ratio when asked to, as for an image', () => {
    const to = dragHandle(from, 'se', 500, 110, true);
    assert.ok(Math.abs(to.width / to.height - 2) < 0.05);
    assert.partialDeepStrictEqual(to, { x: 100, y: 100, width: 400 });
  });

  it('fits a shape, a line and a freehand line into the new rectangle', () => {
    const to = { x: 100, y: 100, width: 400, height: 300 };
    assert.partialDeepStrictEqual(resized(rect('r'), from, to), to);
    assert.partialDeepStrictEqual(resized(line('l', { x1: 100, y1: 100, x2: 300, y2: 200 }), from, to), {
      x1: 100,
      y1: 100,
      x2: 500,
      y2: 400,
    });
    assert.deepEqual(resized(
        { id: 's', kind: 'stroke', points: [100, 100, 200, 150], color: 'ink', size: 4 },
        from,
        to,
      ).points, [100, 100, 300, 250]);
  });

  it('changes only the width of text and cards', () => {
    const to = { x: 100, y: 100, width: 400, height: 300 };
    const wide = resized(
      text('t', { x: 100, y: 100, width: 200, height: 100 }) as BoardItem,
      from,
      to,
    );
    assert.partialDeepStrictEqual(wide, { width: 400, height: 100 });
    assert.deepEqual(handlesOf(wide), ['e', 'w']);
    assert.equal(handlesOf(rect('r')).length, 8);
    assert.deepEqual(handlesOf(line('l')), []);
  });
});

describe('where items added from outside go', () => {
  it('in the middle of an empty board, where an empty board is viewed', () => {
    const spot = nextFreeSpot([]);
    assert.ok(spot.x > BOARD.width / 3);
    assert.ok(spot.x < BOARD.width / 2);
    assert.ok(spot.y < BOARD.height / 2);
  });

  it('below all existing items, at their left', () => {
    assert.deepEqual(nextFreeSpot([rect('a'), rect('b', { x: 400, y: 800 })]), { x: 100, y: 932 });
  });

  it('stays on the board however full it is', () => {
    assert.ok(nextFreeSpot([rect('a', { y: BOARD.height - 100 })]).y <= BOARD.height - 200);
  });
});

describe('the part of a page to screenshot', () => {
  it('is a rectangle in whole numbers', () => {
    assert.deepEqual(captureRect({ x: 10.4, y: 20.6, width: 300.2, height: 200 }), {
      x: 10,
      y: 21,
      width: 300,
      height: 200,
    });
  });

  it('is none when too small to be intended, or not a rectangle at all', () => {
    assert.equal(captureRect({ x: 0, y: 0, width: 5, height: 500 }), null);
    assert.equal(captureRect({ x: -1, y: 0, width: 50, height: 50 }), null);
    assert.equal(captureRect({ x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 50 }), null);
    assert.equal(captureRect('all'), null);
  });
});

describe('zoom', () => {
  it('goes in steps and stops at the closest and farthest', () => {
    assert.equal(zoomStep(1, 1), 1.5);
    assert.equal(zoomStep(1, -1), 0.75);
    assert.equal(zoomStep(0.6, 1), 0.75);
    assert.equal(zoomStep(4, 1), 4);
    assert.equal(zoomStep(0.1, -1), 0.1);
  });

  it('fits a whole rectangle and never zooms in past real size', () => {
    assert.ok(Math.abs(zoomToFit({ x: 0, y: 0, width: 2000, height: 500 }, 1120, 800) - 0.5) < 0.005);
    assert.equal(zoomToFit({ x: 0, y: 0, width: 100, height: 100 }, 1120, 800), 1);
  });
});
