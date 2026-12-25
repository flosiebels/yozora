// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import type {BoardItem, LineItem} from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard.ts';
import {
  attached,
  crosses,
  hits,
  holderAt,
  holdOn,
  linedUp,
  loosened,
  pickAt,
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

describe('what a pointer is on', () => {
  it('is the outline of a shape that is not filled, and any place on one that is', () => {
    const hollow = shape('a', 0, 0, 200, 100);
    assert.equal(hits(hollow, 100, 50, 6), false);
    assert.equal(hits(hollow, 100, 7, 6), true);
    assert.equal(hits(hollow, 100, -9, 6), false);
    assert.equal(hits(shape('a', 0, 0, 200, 100, { fill: 'tint' }), 100, 50, 6), true);
    // The corner of what an ellipse is in is not on the ellipse.
    assert.equal(hits(shape('a', 0, 0, 200, 100, { kind: 'ellipse', fill: 'solid' }), 8, 8, 2), false);
    assert.equal(hits(shape('a', 0, 0, 200, 100, { kind: 'diamond' }), 50, 25, 2), true);
  });

  it('is the text in a shape as well', () => {
    const labelled = shape('a', 0, 0, 200, 100, { text: 'Label' });
    assert.equal(hits(labelled, 100, 50, 2), true);
    assert.equal(hits(labelled, 30, 50, 2), false);
    assert.equal(hits(labelled, 100, 80, 2), false);
  });

  it('is a line within reach of it, not the rectangle around it', () => {
    assert.equal(hits(line(0, 0, 100, 100), 50, 55, 3), true);
    assert.equal(hits(line(0, 0, 100, 100), 90, 10, 3), false);
    assert.equal(hits(stroke(0, 0, 50, 50, 100, 0), 50, 48, 3), true);
    assert.equal(hits(stroke(0, 0, 50, 50, 100, 0), 50, 10, 3), false);
    assert.equal(hits(stroke(20, 20), 22, 22, 3), true);
  });

  it('is what lies on top, or else the smallest shape around it', () => {
    const [large, small, slip] = [shape('large', 0, 0, 500, 500), shape('small', 100, 100, 200, 200), note('note', 150, 150)];
    const at = (x: number, y: number) => {
      const { item, direct } = pickAt([slip, large, small], x, y, 4);
      return [item?.id, direct];
    };
    // Seen through both shapes.
    assert.deepEqual(at(200, 200), ['note', true]);
    assert.deepEqual(at(120, 200), ['small', false]);
    assert.deepEqual(at(50, 200), ['large', false]);
    assert.deepEqual(at(600, 200), [undefined, false]);
    // One on something larger is meant itself, not what lies beneath it.
    assert.equal(pickAt([shape('ground', 0, 0, 500, 500, { fill: 'solid' }), small], 200, 200, 4).item?.id, 'small');
  });
});

describe('what is picked out by a rectangle, or rubbed out', () => {
  it('is what the rectangle touches, but no shape it is drawn within', () => {
    const hollow = shape('a', 0, 0, 200, 100);
    assert.equal(touches(hollow, area(50, 20, 50, 50)), false);
    assert.equal(touches(hollow, area(50, 20, 500, 50)), true);
    assert.equal(touches(shape('a', 0, 0, 200, 100, { fill: 'solid' }), area(50, 20, 50, 50)), true);
    assert.equal(touches(line(0, 0, 100, 100), area(60, 0, 30, 30)), false);
    assert.equal(touches(line(0, 0, 100, 100), area(40, 40, 5, 5)), true);
    assert.equal(touches(note('n', 0, 0), area(50, 50, 5, 5)), true);
  });

  it('is what a quick movement went over between two places as well', () => {
    assert.equal(crosses(line(50, 0, 50, 100), { x: 0, y: 50 }, { x: 100, y: 50 }, 4), true);
    assert.equal(crosses(stroke(50, 0, 50, 100), { x: 0, y: 120 }, { x: 100, y: 120 }, 4), false);
    assert.equal(crosses(shape('a', 0, 0, 200, 100), { x: 80, y: 50 }, { x: 120, y: 50 }, 4), false);
    assert.equal(crosses(note('n', 0, 0), { x: 40, y: 50 }, { x: 60, y: 50 }, 4), true);
  });
});

describe('arrows that hold on', () => {
  const [a, b] = [shape('a', 0, 0, 100, 100), shape('b', 300, 0, 100, 100)];

  it('to a shape they end in, but not to a frame around other things', () => {
    assert.equal(holderAt([a, b], 50, 50, 8)?.id, 'a');
    assert.equal(holderAt([a, b], 200, 50, 8), undefined);
    const frame = shape('frame', -50, -50, 600, 300);
    assert.equal(holderAt([frame, a, b], 200, 50, 8), undefined);
    assert.equal(holderAt([frame, a, b], 200, 250, 8)?.id, 'frame');
    assert.equal(holderAt([a, line(0, 50, 100, 50)], 50, 50, 8)?.id, 'a');
  });

  it('at the middle of a side when they end near it', () => {
    assert.deepEqual(holdOn(a, 95, 45, 24), { id: 'a', x: 0.95, y: 0.5 });
    assert.deepEqual(holdOn(a, 60, 58, 24), { id: 'a', x: 0.5, y: 0.5 });
    assert.deepEqual(holdOn(a, 200, 10, 24), { id: 'a', x: 1, y: 0.1 });
  });

  it('and go from the edge of one thing to the edge of the other', () => {
    const arrow = line(50, 50, 350, 50, { from: { id: 'a', x: 0.5, y: 0.5 }, to: { id: 'b', x: 0.5, y: 0.5 } });
    const [, , held] = attached([a, b, arrow]) as [BoardItem, BoardItem, LineItem];
    // Each end stops a little before the outline, and half of its thickness.
    assert.partialDeepStrictEqual(held, { x1: 109, y1: 50, x2: 291, y2: 50 });
    // When a thing goes somewhere else, its end goes with it.
    const [, , after] = attached([a, shape('b', 0, 300, 100, 100), held]) as [BoardItem, BoardItem, LineItem];
    assert.partialDeepStrictEqual(after, { x1: 50, y1: 109, x2: 50, y2: 291 });
  });

  it('round things and slanted ones by their own outline', () => {
    const to = { id: 'b', x: 0.5, y: 0.5 };
    const end = (kind: string, y: number) =>
      (attached([shape('b', 300, 0, 100, 100, { kind }), line(0, y, 350, 50, { to })])[1] as LineItem);
    assert.equal(end('ellipse', 50).x2, 291);
    // From above at a slant, both come nearer to the middle than a rectangle lets them.
    const [round, slanted, straight] = ['ellipse', 'diamond', 'rect'].map((kind) => end(kind, -250).x2) as [number, number, number];
    assert.ok(slanted > round && round > straight, [slanted, round, straight].join(' '));
  });

  it('as far from a corner as from a side', () => {
    const end = (item: BoardItem, x: number, y: number) =>
      attached([item, line(x, y, 0, 0, { to: { id: 'b', x: 0.5, y: 0.5 } })])[1] as LineItem;
    assert.partialDeepStrictEqual(end(shape('b', 300, 0, 200, 60, { kind: 'diamond' }), 700, 30), { x2: 509, y2: 30 });
    const { x2, y2 } = end(shape('b', 300, 0, 100, 100), 500, 200);
    assert.ok(Math.abs(Math.hypot(x2 - 400, y2 - 100) - 9) < 0.02, [x2, y2].join(' '));
  });

  it('stay where they were when what held them is gone, and hold on no more', () => {
    const arrow = line(109, 50, 291, 50, { from: { id: 'a', x: 0.5, y: 0.5 }, to: { id: 'b', x: 0.5, y: 0.5 } });
    const [, left] = attached([b, arrow]) as [BoardItem, LineItem];
    assert.partialDeepStrictEqual(left, { x1: 109, y1: 50, to: { id: 'b' } });
    assert.equal('from' in left, false);
  });

  it('leave a list as it is when everything is in its place', () => {
    const items = attached([a, b, line(0, 0, 1, 1, { from: { id: 'a', x: 0.5, y: 0.5 }, to: { id: 'b', x: 0.5, y: 0.5 } })]);
    assert.equal(attached(items), items);
    const free = [a, line(0, 0, 1, 1)];
    assert.equal(attached(free), free);
  });

  it('let go of what is not moved with them', () => {
    const arrow = line(0, 0, 1, 1, { from: { id: 'a', x: 0, y: 0 }, to: { id: 'b', x: 0, y: 0 } });
    assert.equal(loosened(arrow, new Set(['a', 'b'])), arrow);
    const loose = loosened(arrow, new Set(['b']));
    assert.deepEqual([loose.from, loose.to?.id], [undefined, 'b']);
  });
});

describe('what lines up', () => {
  const other = area(0, 0, 100, 40);

  it('is brought together edge to edge and middle to middle, within reach', () => {
    assert.partialDeepStrictEqual(linedUp(area(3, 200, 60, 40), [other], 6), { dx: -3, dy: 0 });
    // The end of one with the start of another.
    assert.equal(linedUp(area(-64, 200, 60, 40), [other], 6).dx, 4);
    assert.equal(linedUp(area(22, 200, 60, 40), [other], 6).dx, -2);
    assert.deepEqual(linedUp(area(10, 200, 60, 40), [other], 6), { dx: 0, dy: 0, guides: [] });
    assert.deepEqual(linedUp(area(3, 200, 60, 40), [], 6), { dx: 0, dy: 0, guides: [] });
  });

  it('is shown by a line from one to the other', () => {
    const { guides } = linedUp(area(3, 200, 60, 40), [other, area(0, 300, 50, 50)], 6);
    assert.deepEqual(guides, [{ x1: 0, y1: 0, x2: 0, y2: 350 }]);
  });

  it('goes by the edges that are dragged alone', () => {
    const only = { x: [1], y: [] };
    assert.partialDeepStrictEqual(linedUp(area(3, 38, 95, 40), [other], 6, only), { dx: 2, dy: 0 });
  });
});
