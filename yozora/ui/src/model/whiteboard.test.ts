import { describe, expect, it } from 'vitest';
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
} from './whiteboard';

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

describe('items from a page or a file', () => {
  it('keeps every kind of item as it is when it is in order', () => {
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
    expect(readItems(items)).toEqual(items);
  });

  it('leaves out what is not an item', () => {
    expect(
      readItems([
        null,
        'text',
        { id: 'x', kind: 'nothing', x: 1, y: 1 },
        { id: '../up', kind: 'text', x: 1, y: 1, text: 'no' },
        text('t2', { text: 7 }),
        { id: 's', kind: 'stroke', points: [1, 2, 3], color: 'ink', size: 3 },
        rect('r', { width: 'wide' }),
        line('l', { x2: Number.NaN }),
        { id: 'n', kind: 'note', x: 1, y: 1 },
      ]),
    ).toEqual([]);
    expect(readItems('nothing')).toEqual([]);
  });

  it('never keeps a card or a picture that leads anywhere but a web page', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'chrome://settings', 'nope']) {
      expect(
        readItems([{ id: 'k', kind: 'link', x: 0, y: 0, width: 280, url, title: '' }]),
      ).toEqual([]);
    }
    expect(boardUrl('https://example.com/a b')).toBe('https://example.com/a%20b');
  });

  it('never keeps a picture whose file is a path', () => {
    for (const image of ['../x.png', 'a/b.png', 'x.jpg', '.png', 'x.png/../../y']) {
      expect(
        readItems([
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
        ]),
      ).toEqual([]);
    }
  });

  it('brings what is out of bounds back onto the board, and odd looks to the usual ones', () => {
    const [tidy] = readItems([
      text('t1', { x: -50, y: 1e9, width: 5, color: 'url(evil)', scale: 'huge' }),
    ]);
    expect(tidy).toMatchObject({ x: 0, y: BOARD.height, width: 40, color: 'ink', scale: 'm' });
    const [shape] = readItems([rect('r', { fill: 'plaid', size: 900, width: 1 })]);
    expect(shape).toMatchObject({ fill: 'none', size: 24, width: 4 });
    const [note] = readItems([{ id: 'n', kind: 'note', x: 0, y: 0, text: 'x', color: 'nope' }]);
    expect(note).toMatchObject({ color: NOTE_COLOR, width: 200, height: 160 });
  });

  it('keeps one item per id, and no more items than a board may hold', () => {
    expect(readItems([text('same'), text('same', { text: 'again' })])).toHaveLength(1);
    const many = Array.from({ length: MAX_ITEMS + 50 }, (_, index) => text(`t${index}`));
    expect(readItems(many)).toHaveLength(MAX_ITEMS);
  });
});

describe("a page's items kept over a board that was changed meanwhile", () => {
  const [a, b, c, d] = readItems([text('a'), text('b'), text('c'), text('d')]) as [
    BoardItem,
    BoardItem,
    BoardItem,
    BoardItem,
  ];

  it('keeps what was put on the board from elsewhere, after what the page sends', () => {
    // The page had a and b, and sends them with one more; a card came meanwhile.
    expect(withAddedSince([a, b, d], [a, b, c], new Set(['a', 'b', 'd']))).toEqual([a, b, d, c]);
  });

  it('leaves off what the page took off', () => {
    // The page had b and does not send it: it took it away, and that stays so.
    expect(withAddedSince([a], [a, b, c], new Set(['a', 'b']))).toEqual([a, c]);
    expect(withAddedSince([a], [a, b], new Set(['a', 'b']))).toBeNull();
  });

  it("takes the page's own for what both have", () => {
    const moved = { ...a, x: 500 } as BoardItem;
    expect(withAddedSince([moved], [a, c], new Set(['a']))).toEqual([moved, c]);
  });

  it('is nothing more when nothing was put on meanwhile', () => {
    expect(withAddedSince([a, b], [a, b], new Set(['a', 'b']))).toBeNull();
    expect(withAddedSince([], [], new Set())).toBeNull();
  });

  it('holds no more than a board may', () => {
    const full = readItems(Array.from({ length: MAX_ITEMS }, (_, index) => text(`i${index}`)));
    expect(withAddedSince(full, [c], new Set())).toBeNull();
    expect(withAddedSince(full.slice(1), [c, d], new Set())).toHaveLength(MAX_ITEMS);
  });
});

describe('a whiteboard from its file', () => {
  it('is read with its items tidied and its name made fit', () => {
    const board = readWhiteboard({
      id: 'b1',
      profileId: 'default',
      name: '  Trip   to Kyoto  ',
      items: [text('t1'), { id: 'bad' }],
      createdAt: 5,
      updatedAt: 9,
    });
    expect(board).toMatchObject({ id: 'b1', name: 'Trip to Kyoto', createdAt: 5, updatedAt: 9 });
    expect(board?.items).toHaveLength(1);
  });

  it('is nothing when the file is not a whiteboard', () => {
    expect(readWhiteboard(null)).toBeNull();
    expect(readWhiteboard({ id: '../x', profileId: 'default' })).toBeNull();
    expect(readWhiteboard({ id: 'b1' })).toBeNull();
  });

  it('has a name even when given none', () => {
    expect(boardName('   ')).toBe('Untitled Whiteboard');
    expect(boardName(7, 'Mine')).toBe('Mine');
    expect(boardName('x'.repeat(200))).toHaveLength(80);
  });
});

describe('where things are', () => {
  it('is the rectangle each takes up, whatever kind it is', () => {
    expect(boundsOf(rect('r'))).toEqual({ x: 100, y: 100, width: 200, height: 100 });
    expect(boundsOf(line('l', { x1: 110, y1: 60, x2: 10, y2: 10 }))).toEqual({
      x: 10,
      y: 10,
      width: 100,
      height: 50,
    });
    expect(
      boundsOf({ id: 's', kind: 'stroke', points: [5, 50, 30, 10, 20, 40], color: 'ink', size: 4 }),
    ).toEqual({ x: 5, y: 10, width: 25, height: 40 });
    // A card is as high as cards are.
    expect(
      boundsOf({
        id: 'k',
        kind: 'link',
        x: 1,
        y: 2,
        width: 280,
        url: 'https://a.example/',
        title: '',
      }).height,
    ).toBe(64);
  });

  it('is one rectangle around several, and none around none', () => {
    expect(boundsOfAll([rect('a'), rect('b', { x: 400, y: 50 })])).toEqual({
      x: 100,
      y: 50,
      width: 500,
      height: 150,
    });
    expect(boundsOfAll([])).toBeNull();
  });

  it('tells whether two rectangles have anything in common', () => {
    const box = { x: 0, y: 0, width: 10, height: 10 };
    expect(overlaps(box, { x: 5, y: 5, width: 10, height: 10 })).toBe(true);
    expect(overlaps(box, { x: 11, y: 0, width: 5, height: 5 })).toBe(false);
    expect(rectFrom(30, 40, 10, 5)).toEqual({ x: 10, y: 5, width: 20, height: 35 });
  });
});

describe('moving', () => {
  it('moves every kind of item by a distance', () => {
    expect(moved(rect('r'), 10, -20)).toMatchObject({ x: 110, y: 80 });
    expect(moved(line('l'), 5, 5)).toMatchObject({ x1: 15, y1: 15, x2: 115, y2: 65 });
    expect(
      moved({ id: 's', kind: 'stroke', points: [1, 2, 3, 4], color: 'ink', size: 4 }, 10, 20)
        .points,
    ).toEqual([11, 22, 13, 24]);
  });

  it('stops things that are moved together at the edge of the board, together', () => {
    const pair = [rect('a', { x: 10, y: 10 }), rect('b', { x: 300, y: 10 })];
    expect(allowedMove(pair, -50, -50)).toEqual({ dx: -10, dy: -10 });
    expect(allowedMove(pair, 1e9, 0).dx).toBe(BOARD.width - 500);
    expect(allowedMove([], 5, 5)).toEqual({ dx: 0, dy: 0 });
  });

  it('makes copies a little way off, each under a new name', () => {
    let next = 0;
    const copies = copiesOf([rect('a'), line('l')], () => `new${++next}`);
    expect(copies.map((item) => item.id)).toEqual(['new1', 'new2']);
    expect(copies[0]).toMatchObject({ x: 124, y: 124, width: 200 });
    expect(copies[1]).toMatchObject({ x1: 34, y1: 34 });
  });
});

describe('resizing', () => {
  const from = { x: 100, y: 100, width: 200, height: 100 };

  it('takes the rectangle a dragged handle makes, and never turns inside out', () => {
    expect(dragHandle(from, 'se', 400, 300)).toEqual({ x: 100, y: 100, width: 300, height: 200 });
    expect(dragHandle(from, 'nw', 50, 80)).toEqual({ x: 50, y: 80, width: 250, height: 120 });
    expect(dragHandle(from, 'e', 250, 999)).toEqual({ x: 100, y: 100, width: 150, height: 100 });
    // Dragged past the opposite side, it stops there.
    expect(dragHandle(from, 'e', 0, 0).width).toBe(4);
    expect(dragHandle(from, 'n', 0, 900).height).toBe(4);
  });

  it('keeps the shape of what is resized when asked to, as for a picture', () => {
    const to = dragHandle(from, 'se', 500, 110, true);
    expect(to.width / to.height).toBeCloseTo(2, 1);
    expect(to).toMatchObject({ x: 100, y: 100, width: 400 });
  });

  it('fits a shape, a line and a drawn line into the new rectangle', () => {
    const to = { x: 100, y: 100, width: 400, height: 300 };
    expect(resized(rect('r'), from, to)).toMatchObject(to);
    expect(resized(line('l', { x1: 100, y1: 100, x2: 300, y2: 200 }), from, to)).toMatchObject({
      x1: 100,
      y1: 100,
      x2: 500,
      y2: 400,
    });
    expect(
      resized(
        { id: 's', kind: 'stroke', points: [100, 100, 200, 150], color: 'ink', size: 4 },
        from,
        to,
      ).points,
    ).toEqual([100, 100, 300, 250]);
  });

  it('gives text and a card the new width only', () => {
    const to = { x: 100, y: 100, width: 400, height: 300 };
    const wide = resized(
      text('t', { x: 100, y: 100, width: 200, height: 100 }) as BoardItem,
      from,
      to,
    );
    expect(wide).toMatchObject({ width: 400, height: 100 });
    expect(handlesOf(wide)).toEqual(['e', 'w']);
    expect(handlesOf(rect('r'))).toHaveLength(8);
    expect(handlesOf(line('l'))).toEqual([]);
  });
});

describe('where something added from outside goes', () => {
  it('is the middle of an empty board, which is where an empty board is looked at', () => {
    const spot = nextFreeSpot([]);
    expect(spot.x).toBeGreaterThan(BOARD.width / 3);
    expect(spot.x).toBeLessThan(BOARD.width / 2);
    expect(spot.y).toBeLessThan(BOARD.height / 2);
  });

  it('is below everything that is there, at its left', () => {
    expect(nextFreeSpot([rect('a'), rect('b', { x: 400, y: 800 })])).toEqual({ x: 100, y: 932 });
  });

  it('stays on the board however full it is', () => {
    expect(nextFreeSpot([rect('a', { y: BOARD.height - 100 })]).y).toBeLessThanOrEqual(
      BOARD.height - 200,
    );
  });
});

describe('the part of a page to take a picture of', () => {
  it('is a rectangle in whole numbers', () => {
    expect(captureRect({ x: 10.4, y: 20.6, width: 300.2, height: 200 })).toEqual({
      x: 10,
      y: 21,
      width: 300,
      height: 200,
    });
  });

  it('is nothing when too small to have been meant, or not a rectangle at all', () => {
    expect(captureRect({ x: 0, y: 0, width: 5, height: 500 })).toBeNull();
    expect(captureRect({ x: -1, y: 0, width: 50, height: 50 })).toBeNull();
    expect(captureRect({ x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 50 })).toBeNull();
    expect(captureRect('all')).toBeNull();
  });
});

describe('how near the board is looked at', () => {
  it('goes by steps, and stops at the nearest and the farthest', () => {
    expect(zoomStep(1, 1)).toBe(1.5);
    expect(zoomStep(1, -1)).toBe(0.75);
    expect(zoomStep(0.6, 1)).toBe(0.75);
    expect(zoomStep(4, 1)).toBe(4);
    expect(zoomStep(0.1, -1)).toBe(0.1);
  });

  it('shows all of a rectangle, and never nearer than its real size', () => {
    expect(zoomToFit({ x: 0, y: 0, width: 2000, height: 500 }, 1120, 800)).toBeCloseTo(0.5);
    expect(zoomToFit({ x: 0, y: 0, width: 100, height: 100 }, 1120, 800)).toBe(1);
  });
});
