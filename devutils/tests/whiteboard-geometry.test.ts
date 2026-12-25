// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {BoardItem, LineItem} from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard.ts';
import {
  attached,
  crosses,
  guidesOf,
  hits,
  holderAt,
  holdOn,
  linedUp,
  loosened,
  pickAt,
  shifted,
  touches,
} from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard_geometry.ts';

const shape = (id: string, x: number, y: number, width: number, height: number, more: object = {}) =>
  ({ id, kind: 'rect', x, y, width, height, color: 'ink', size: 4, fill: 'none', ...more }) as BoardItem;
const note = (id: string, x: number, y: number) =>
  ({ id, kind: 'note', x, y, width: 100, height: 100, text: '', color: '#f5d547' }) as BoardItem;
const line = (x1: number, y1: number, x2: number, y2: number, more: object = {}) =>
  ({ id: 'line', kind: 'line', x1, y1, x2, y2, color: 'ink', size: 4, arrow: true, ...more }) as LineItem;
const stroke = (...points: number[]) => ({ id: 'stroke', kind: 'stroke', points, color: 'ink', size: 4 }) as BoardItem;
const area = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('hit testing', () => {
  it('hits unfilled shapes on their outline and filled ones everywhere', () => {
    const hollow = shape('a', 0, 0, 200, 100);
    assert.equal(hits(hollow, 100, 50, 6), false);
    assert.equal(hits(hollow, 100, 7, 6), true);
    assert.equal(hits(hollow, 100, -9, 6), false);
    assert.equal(hits(shape('a', 0, 0, 200, 100, { fill: 'tint' }), 100, 50, 6), true);
    // A corner of the bounds is outside the ellipse.
    assert.equal(hits(shape('a', 0, 0, 200, 100, { kind: 'ellipse', fill: 'solid' }), 8, 8, 2), false);
    assert.equal(hits(shape('a', 0, 0, 200, 100, { kind: 'diamond' }), 50, 25, 2), true);
  });

  it('hits the text of an unfilled shape', () => {
    const labelled = shape('a', 0, 0, 200, 100, { text: 'Label' });
    assert.equal(hits(labelled, 100, 50, 2), true);
    assert.equal(hits(labelled, 30, 50, 2), false);
    assert.equal(hits(labelled, 100, 80, 2), false);
  });

  it('hits lines and strokes within reach, but not everywhere in their bounds', () => {
    assert.equal(hits(line(0, 0, 100, 100), 50, 55, 3), true);
    assert.equal(hits(line(0, 0, 100, 100), 90, 10, 3), false);
    assert.equal(hits(stroke(0, 0, 50, 50, 100, 0), 50, 48, 3), true);
    assert.equal(hits(stroke(0, 0, 50, 50, 100, 0), 50, 10, 3), false);
    assert.equal(hits(stroke(20, 20), 22, 22, 3), true);
  });

  it('finds the topmost item, or else the smallest shape around the point', () => {
    const [large, small, slip] = [shape('large', 0, 0, 500, 500), shape('small', 100, 100, 200, 200), note('note', 150, 150)];
    const at = (x: number, y: number) => {
      const { item, direct } = pickAt([slip, large, small], x, y, 4);
      return [item?.id, direct];
    };
    // The note is visible through both shapes.
    assert.deepEqual(at(200, 200), ['note', true]);
    assert.deepEqual(at(120, 200), ['small', false]);
    assert.deepEqual(at(50, 200), ['large', false]);
    assert.deepEqual(at(600, 200), [undefined, false]);
    // An unfilled shape takes precedence over a larger item behind it.
    assert.equal(pickAt([shape('ground', 0, 0, 500, 500, { fill: 'solid' }), small], 200, 200, 4).item?.id, 'small');
  });
});

describe('selection rectangle and eraser', () => {
  it('selects what the rectangle touches, but not an unfilled shape around it', () => {
    const hollow = shape('a', 0, 0, 200, 100);
    assert.equal(touches(hollow, area(50, 20, 50, 50)), false);
    assert.equal(touches(hollow, area(50, 20, 500, 50)), true);
    assert.equal(touches(shape('a', 0, 0, 200, 100, { fill: 'solid' }), area(50, 20, 50, 50)), true);
    assert.equal(touches(line(0, 0, 100, 100), area(60, 0, 30, 30)), false);
    assert.equal(touches(line(0, 0, 100, 100), area(40, 40, 5, 5)), true);
    assert.equal(touches(note('n', 0, 0), area(50, 50, 5, 5)), true);
  });

  it('erases items between two positions of a fast movement', () => {
    assert.equal(crosses(line(50, 0, 50, 100), { x: 0, y: 50 }, { x: 100, y: 50 }, 4), true);
    assert.equal(crosses(stroke(50, 0, 50, 100), { x: 0, y: 120 }, { x: 100, y: 120 }, 4), false);
    assert.equal(crosses(shape('a', 0, 0, 200, 100), { x: 80, y: 50 }, { x: 120, y: 50 }, 4), false);
    assert.equal(crosses(note('n', 0, 0), { x: 40, y: 50 }, { x: 60, y: 50 }, 4), true);
  });
});

describe('attached arrows', () => {
  const [a, b] = [shape('a', 0, 0, 100, 100), shape('b', 300, 0, 100, 100)];

  it('attach to the shape at their end, but not to one around other items', () => {
    assert.equal(holderAt([a, b], 50, 50, 8)?.id, 'a');
    assert.equal(holderAt([a, b], 200, 50, 8), undefined);
    const frame = shape('frame', -50, -50, 600, 300);
    assert.equal(holderAt([frame, a, b], 200, 50, 8), undefined);
    assert.equal(holderAt([frame, a, b], 200, 250, 8)?.id, 'frame');
    assert.equal(holderAt([a, line(0, 50, 100, 50)], 50, 50, 8)?.id, 'a');
  });

  it('snap to the centre of an item along each axis', () => {
    assert.deepEqual(holdOn(a, 95, 45, 24), { id: 'a', x: 0.95, y: 0.5 });
    assert.deepEqual(holdOn(a, 60, 58, 24), { id: 'a', x: 0.5, y: 0.5 });
    assert.deepEqual(holdOn(a, 200, 10, 24), { id: 'a', x: 1, y: 0.1 });
  });

  it('run between the outlines of two items', () => {
    const arrow = line(50, 50, 350, 50, { from: { id: 'a', x: 0.5, y: 0.5 }, to: { id: 'b', x: 0.5, y: 0.5 } });
    const [, , held] = attached([a, b, arrow]) as [BoardItem, BoardItem, LineItem];
    // The gap is 5, plus half the size of the outline and half that of the arrow.
    assert.partialDeepStrictEqual(held, { x1: 109, y1: 50, x2: 291, y2: 50 });
    // The arrow follows an item that is moved.
    const [, , after] = attached([a, shape('b', 0, 300, 100, 100), held]) as [BoardItem, BoardItem, LineItem];
    assert.partialDeepStrictEqual(after, { x1: 50, y1: 109, x2: 50, y2: 291 });
  });

  it('end at the outline of an ellipse or a diamond, not at its bounds', () => {
    const to = { id: 'b', x: 0.5, y: 0.5 };
    const end = (kind: string, y: number) =>
      (attached([shape('b', 300, 0, 100, 100, { kind }), line(0, y, 350, 50, { to })])[1] as LineItem);
    assert.equal(end('ellipse', 50).x2, 291);
    // At an angle, both outlines are closer to the centre than a rectangle's.
    const [round, slanted, straight] = ['ellipse', 'diamond', 'rect'].map((kind) => end(kind, -250).x2) as [number, number, number];
    assert.ok(slanted > round && round > straight, [slanted, round, straight].join(' '));
  });

  it('keep the same gap at a corner as at a side', () => {
    const end = (item: BoardItem, x: number, y: number) =>
      attached([item, line(x, y, 0, 0, { to: { id: 'b', x: 0.5, y: 0.5 } })])[1] as LineItem;
    assert.partialDeepStrictEqual(end(shape('b', 300, 0, 200, 60, { kind: 'diamond' }), 700, 30), { x2: 509, y2: 30 });
    const { x2, y2 } = end(shape('b', 300, 0, 100, 100), 500, 200);
    assert.ok(Math.abs(Math.hypot(x2 - 400, y2 - 100) - 9) < 0.02, [x2, y2].join(' '));
  });

  it('are detached and stay in place when an item is deleted', () => {
    const arrow = line(109, 50, 291, 50, { from: { id: 'a', x: 0.5, y: 0.5 }, to: { id: 'b', x: 0.5, y: 0.5 } });
    const [, left] = attached([b, arrow]) as [BoardItem, LineItem];
    assert.partialDeepStrictEqual(left, { x1: 109, y1: 50, to: { id: 'b' } });
    assert.equal('from' in left, false);
  });

  it('return the same list if nothing changes', () => {
    const items = attached([a, b, line(0, 0, 1, 1, { from: { id: 'a', x: 0.5, y: 0.5 }, to: { id: 'b', x: 0.5, y: 0.5 } })]);
    assert.equal(attached(items), items);
    const free = [a, line(0, 0, 1, 1)];
    assert.equal(attached(free), free);
  });

  it('are detached from items that are not moved with them', () => {
    const arrow = line(0, 0, 1, 1, { from: { id: 'a', x: 0, y: 0 }, to: { id: 'b', x: 0, y: 0 } });
    assert.equal(loosened(arrow, new Set(['a', 'b'])), arrow);
    const loose = loosened(arrow, new Set(['b']));
    assert.deepEqual([loose.from, loose.to?.id], [undefined, 'b']);
  });
});

describe('moving items', () => {
  const arrow = line(0, 0, 100, 0, { from: { id: 'a', x: 0, y: 0 }, to: { id: 'b', x: 0, y: 0 } });
  const items = [shape('a', 0, 0, 10, 10), shape('b', 100, 0, 10, 10), arrow];

  it('moves those with the given ids and detaches their arrows from the others', () => {
    const [a, b, moved] = shifted(items, new Set(['b', 'line']), 5, 7);
    assert.equal(a, items[0]);
    assert.partialDeepStrictEqual(b, { x: 105, y: 7 });
    assert.partialDeepStrictEqual(moved, { x1: 5, y1: 7, x2: 105, y2: 7, to: { id: 'b' } });
    assert.equal('from' in moved!, false);
  });

  it('returns the same list for a distance of zero', () => {
    assert.equal(shifted(items, new Set(['a', 'line']), 0, 0), items);
  });
});

describe('snapping', () => {
  const other = area(0, 0, 100, 40);

  it('aligns edges with edges and centres with centres, within reach', () => {
    assert.deepEqual(linedUp(area(3, 200, 60, 40), [other], 6), { dx: -3, dy: 0 });
    // The right edge aligns with the left edge of the other rectangle.
    assert.equal(linedUp(area(-64, 200, 60, 40), [other], 6).dx, 4);
    assert.equal(linedUp(area(22, 200, 60, 40), [other], 6).dx, -2);
    assert.deepEqual(linedUp(area(10, 200, 60, 40), [other], 6), { dx: 0, dy: 0 });
    assert.deepEqual(linedUp(area(3, 200, 60, 40), [], 6), { dx: 0, dy: 0 });
  });

  it('shows one guide for each aligned position', () => {
    assert.deepEqual(guidesOf(area(0, 200, 60, 40), [other, area(0, 300, 50, 50)]), [{ x1: 0, y1: 0, x2: 0, y2: 350 }]);
    assert.deepEqual(guidesOf(area(3, 200, 60, 40), [other]), []);
  });

  it('only uses the given edges', () => {
    const only = { x: [1], y: [] };
    assert.deepEqual(linedUp(area(3, 38, 95, 40), [other], 6, only), { dx: 2, dy: 0 });
    assert.deepEqual(guidesOf(area(0, 0, 100, 40), [other], only), [{ x1: 100, y1: 0, x2: 100, y2: 40 }]);
  });
});
