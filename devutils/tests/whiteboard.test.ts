// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  addedSince,
  allowedMove,
  BOARD_COLORS,
  type BoardItem,
  boardName,
  boardUrl,
  boundsOf,
  boundsOfAll,
  broughtIn,
  copiesOf,
  cut,
  dragHandle,
  FARTHEST,
  fontOf,
  handlesOf,
  imageAddress,
  MAX_ITEMS,
  MAX_PLACES,
  MIDDLE,
  moved,
  NOTE_COLOR,
  onBoard,
  overlaps,
  readItems,
  readWhiteboard,
  rectFrom,
  resized,
  roomIn,
  type ShapeItem,
  scaled,
  siteOf,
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
      { id: 's2', kind: 'stroke', points: [1.25, 2.5, 30, 40], widths: [0.8, 1], color: 'ink', size: 8 },
      text('t2', { hug: 600, font: 22.5 }),
      rect('r2', { text: 'Label', scale: 's', font: 12 }),
      line('a2', { from: { id: 'r1', x: 0.5, y: 0.246 }, to: { id: 'n1', x: 0, y: 1 } }),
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
      {
        id: 'n2',
        kind: 'note',
        x: 5,
        y: 6,
        width: 200,
        height: 160,
        text: 'note',
        color: NOTE_COLOR,
        scale: 'l',
        font: 30,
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
      // A pasted picture has no address or title.
      { id: 'c2', kind: 'capture', x: 1, y: 2, width: 40, height: 30, image: 'c2.png', url: '', title: '' },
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

  it('drops invalid properties and keeps the item', () => {
    const stroke = { id: 's', kind: 'stroke', points: [1, 2, 3, 4], color: 'ink', size: 4 };
    assert.deepEqual(readItems([{ ...stroke, widths: [1] }]), [stroke]);
    assert.deepEqual(readItems([{ ...stroke, widths: 'thick' }]), [stroke]);
    assert.deepEqual(readItems([{ ...stroke, widths: [1, 900] }]), [{ ...stroke, widths: [1, 3] }]);
    for (const hold of [{ id: '../up', x: 0, y: 0 }, { id: 'r', x: 'left', y: 0 }, 'r', null]) {
      assert.deepEqual(readItems([line('l', { from: hold })]), [line('l')]);
    }
    assert.deepEqual(readItems([line('l', { to: { id: 'r', x: 1.5, y: -1 } })]), [line('l', { to: { id: 'r', x: 1, y: 0 } })]);
    assert.deepEqual(readItems([rect('r', { text: '', scale: 'l' })]), [rect('r')]);
    assert.deepEqual(readItems([rect('r', { text: 7 })]), [rect('r')]);
    assert.partialDeepStrictEqual(readItems([text('t', { font: 1e9 })])[0], { font: 400 });
  });

  it('fits texts from before 0.2.4 to their lines unless their width was changed', () => {
    assert.deepEqual(readItems([text('t', { width: 260 })]), [text('t', { width: 260, hug: 260 })]);
    assert.deepEqual(readItems([text('t', { width: 180 })]), [text('t', { width: 180 })]);
  });

  it('never keeps a card or image that links anywhere but a web page', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'chrome://settings', 'nope']) {
      assert.deepEqual(readItems([{ id: 'k', kind: 'link', x: 0, y: 0, width: 280, url, title: '' }]), []);
    }
    assert.deepEqual(readItems([{ id: 'k', kind: 'link', x: 0, y: 0, width: 280, url: '', title: '' }]), []);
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
      text('t1', { x: -1e9, y: 1e9, width: 1, color: 'url(evil)', scale: 'huge' }),
    ]);
    assert.partialDeepStrictEqual(tidy,
        { x: MIDDLE.x - FARTHEST, y: MIDDLE.y + FARTHEST, width: 4, color: 'ink', scale: 'm' });
    const [shape] = readItems([rect('r', { fill: 'plaid', size: 900, width: 1 })]);
    assert.partialDeepStrictEqual(shape, { fill: 'none', size: 24, width: 4 });
    const [note] = readItems([{ id: 'n', kind: 'note', x: 0, y: 0, text: 'x', color: 'nope' }]);
    assert.partialDeepStrictEqual(note, { color: NOTE_COLOR, width: 200, height: 160 });
  });

  it('keeps one item per id and at most twice as many items as fit on a board', () => {
    assert.equal(readItems([text('same'), text('same', { text: 'again' })]).length, 1);
    const many = Array.from({ length: 2 * MAX_ITEMS + 50 }, (_, index) => text(`t${index}`));
    assert.equal(readItems(many).length, 2 * MAX_ITEMS);
  });
});

describe('limits of a file', () => {
  it('removes unpaired surrogates from text', () => {
    assert.equal(cut('ab😀', 3), 'ab');
    assert.equal(cut('ab😀', 4), 'ab😀');
    assert.equal(cut('a\uD83Db\uDE00c', 10), 'abc');
    const [label] = readItems([rect('r', { text: 'x\uD83D' })]);
    assert.partialDeepStrictEqual(label, { text: 'x' });
    assert.equal(boardName('n'.repeat(79) + '😀'), 'n'.repeat(79));
  });

  it('cuts off a stroke with too many points', () => {
    const points = Array.from({ length: 2 * MAX_PLACES + 20 }, (_, index) => index % 100);
    const stroke = { id: 's', kind: 'stroke', color: 'ink', size: 4 };
    const [long] = readItems([{ ...stroke, points, widths: points.slice(0, points.length / 2).map(() => 1) }]);
    assert.partialDeepStrictEqual(long, { points: points.slice(0, 2 * MAX_PLACES) });
    assert.equal(long?.kind === 'stroke' && long.widths?.length, MAX_PLACES);
  });

  it('moves points and items from beyond the edge back onto the board', () => {
    const [right, top] = [MIDDLE.x + FARTHEST, MIDDLE.y - FARTHEST];
    assert.deepEqual(onBoard({ x: 1e6, y: -1e6 }), { x: right, y: top });
    assert.deepEqual(onBoard({ x: 5, y: 6 }), { x: 5, y: 6 });
    const inside = rect('i');
    assert.equal(broughtIn(inside), inside);
    assert.partialDeepStrictEqual(broughtIn(rect('o', { x: right - 50, y: top - 20 })),
        { x: right - 200, y: top, width: 200, height: 100 });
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

describe('items added by a newer version', () => {
  const before = readItems([text('a'), rect('b')]);

  it('are those after the known items', () => {
    const [added] = readItems([rect('c')]);
    assert.deepEqual(addedSince(before, [...before, added!]), [added]);
    assert.deepEqual(addedSince(before, before), []);
    assert.deepEqual(addedSince([], before), before);
  });

  it('are found when the known items were not read from a file', () => {
    // The keys of an item from the editor can have another order, and its numbers
    // more decimals.
    const [{ id, ...rest }] = [rect('b', { x: 100.001 })];
    const made = { ...rest, id } as BoardItem;
    const now = readItems(JSON.parse(JSON.stringify([made, rect('c')])));
    assert.deepEqual(addedSince([made], now)?.map((item) => item.id), ['c']);
  });

  it('are not reported if a known item was changed, moved or removed', () => {
    const [a, b] = before as [BoardItem, BoardItem];
    const [added] = readItems([rect('c')]);
    assert.equal(addedSince(before, [a, { ...b, x: 1 } as BoardItem, added!]), null);
    assert.equal(addedSince(before, [b, a, added!]), null);
    assert.equal(addedSince(before, [a, added!]), null);
    assert.equal(addedSince(before, []), null);
  });
});

describe('addresses', () => {
  it('of a page are shortened to the host without www.', () => {
    assert.equal(siteOf('https://www.example.com/a?b=c'), 'example.com');
    assert.equal(siteOf('https://docs.example.com:8080/'), 'docs.example.com:8080');
    assert.equal(siteOf('not an address'), 'not an address');
  });

  it('of a picture consist of its board and file name', () => {
    const [capture] = readItems([{ id: 'c', kind: 'capture', x: 0, y: 0, width: 10, height: 10, image: 'p.png', url: '' }]);
    assert.equal(imageAddress('board', capture as never), 'whiteboard-image/board/p.png');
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
    const [left, top] = [MIDDLE.x - FARTHEST, MIDDLE.y - FARTHEST];
    const pair = [rect('a', { x: left + 10, y: top + 10 }), rect('b', { x: left + 300, y: top + 10 })];
    assert.deepEqual(allowedMove(pair, -50, -50), { dx: -10, dy: -10 });
    assert.equal(allowedMove(pair, 1e9, 0).dx, FARTHEST * 2 - 500);
    // Before 0.2.4 the board ended at 0.
    assert.deepEqual(allowedMove([rect('a', { x: 0, y: 0 })], -500, -500), { dx: -500, dy: -500 });
    assert.deepEqual(allowedMove([], 5, 5), { dx: 0, dy: 0 });
  });

  it('places copies slightly offset, each with a new id', () => {
    let next = 0;
    const copies = copiesOf([rect('a'), line('l')], () => `new${++next}`);
    assert.deepEqual(copies.map((item) => item.id), ['new1', 'new2']);
    assert.partialDeepStrictEqual(copies[0], { x: 124, y: 124, width: 200 });
    assert.partialDeepStrictEqual(copies[1], { x1: 34, y1: 34 });
  });

  it('keeps copied arrows attached only to items that were copied with them', () => {
    const ids = ['new1', 'new2'];
    const arrow = line('l', { from: { id: 'a', x: 1, y: 0.5 }, to: { id: 'b', x: 0, y: 0.5 } });
    const copy = copiesOf([rect('a'), arrow], () => ids.shift() as string)[1];
    assert.partialDeepStrictEqual(copy, { id: 'new2', from: { id: 'new1', x: 1, y: 0.5 } });
    assert.equal('to' in (copy as object), false);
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

  it('resizes around the centre on request', () => {
    assert.deepEqual(dragHandle(from, 'e', 350, 0, false, true), { x: 50, y: 100, width: 300, height: 100 });
    assert.deepEqual(dragHandle(from, 'nw', 50, 50, false, true), { x: 50, y: 50, width: 300, height: 200 });
    assert.deepEqual(dragHandle(from, 'se', 400, 200, true, true), { x: 0, y: 50, width: 400, height: 200 });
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
    assert.deepEqual(handlesOf(wide), ['nw', 'ne', 'e', 'se', 'sw', 'w']);
    assert.equal(handlesOf(rect('r')).length, 8);
    assert.deepEqual(handlesOf(line('l')), []);
  });

  it('fixes the width of a text that was as wide as its longest line', () => {
    const hugging = text('t', { x: 100, y: 100, width: 200, height: 100, hug: 600 }) as BoardItem;
    assert.equal('hug' in resized(hugging, from, { ...from, width: 150 }), false);
  });

  it('scales items together with their font size', () => {
    const to = { x: 100, y: 100, width: 300, height: 150 };
    const note = readItems([{ id: 'n', kind: 'note', x: 200, y: 100, width: 100, height: 100, text: 'x' }])[0];
    assert.partialDeepStrictEqual(scaled(note as BoardItem, from, to),
        { x: 250, y: 100, width: 150, height: 150, font: 22.5 });
    const words = text('t', { x: 100, y: 150, width: 100, height: 25, hug: 400 }) as BoardItem;
    assert.partialDeepStrictEqual(scaled(words, from, to),
        { x: 100, y: 175, width: 150, height: 37.5, hug: 600, font: 27 });
    assert.equal(scaled(rect('r', { text: 'x', size: 8 }), from, to).size, 8);
    assert.equal('font' in scaled(rect('r'), from, to), false);
    // The font size stays within its limits.
    assert.equal(fontOf(scaled(words, from, { ...from, width: 1, height: 1 }) as ShapeItem), 6);
  });

  it('keeps items within the limits that apply when they are read', () => {
    const items = readItems([
      rect('r'), text('t', { hug: 400 }), { ...rect('n'), kind: 'note', text: 'x' },
      { id: 'k', kind: 'link', x: 0, y: 0, width: 280, url: 'https://example.com/', title: 'x' },
    ]);
    assert.equal(items.length, 4);
    for (const item of items) {
      for (const change of [resized, scaled]) {
        for (const side of [1, 77.777, 90_000]) {
          const next = change(item, boundsOf(item), { x: 0, y: 0, width: side, height: side });
          assert.deepEqual(readItems([next]), [next]);
        }
      }
    }
  });
});

describe('the rectangle for text in a shape', () => {
  const shape = { x: 100, y: 100, width: 200, height: 100 };

  it('is centred, and narrower for taller text in an ellipse and a diamond', () => {
    for (const kind of ['rect', 'ellipse', 'diamond']) {
      const item = rect('r', { ...shape, kind }) as ShapeItem;
      const [low, high] = [roomIn(item, 20), roomIn(item, 60)];
      for (const room of [low, high]) {
        assert.ok(Math.abs(room.x + room.width / 2 - 200) < 1e-9 && Math.abs(room.y + room.height / 2 - 150) < 1e-9);
        // Its corners are inside the shape.
        const [dx, dy] = [room.width / shape.width, room.height / shape.height];
        assert.ok(kind === 'rect' ? dx < 1 : kind === 'ellipse' ? dx * dx + dy * dy < 1 : dx + dy < 1);
      }
      assert.equal(high.width < low.width, kind !== 'rect');
    }
  });

  it('always has a positive width', () => {
    assert.equal(roomIn(rect('r', { ...shape, kind: 'diamond' }) as ShapeItem, 500).width, 1);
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
