// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  inkOf,
  type Sample,
  strokePath,
} from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard_ink.ts';

/** Places a pointer was at, one every eight milliseconds. */
const samples = (places: readonly (readonly [number, number])[], more: Partial<Sample> = {}): Sample[] =>
  places.map(([x, y], index) => ({ x, y, time: index * 8, force: 0, ...more }));
const along = (count: number, place: (index: number) => [number, number]) =>
  Array.from({ length: count }, (_, index) => place(index));
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const pairs = (points: readonly number[]) =>
  Array.from({ length: points.length / 2 }, (_, index) => [points[index * 2], points[index * 2 + 1]] as [number, number]);

describe('a line drawn by hand', () => {
  it('begins and ends where the pointer did, with a thickness for each point', () => {
    const places = along(50, (index) => [index * 3, Math.sin(index / 5) * 30]);
    const { points, widths } = inkOf(samples(places), 1);
    assert.equal(points.length, widths.length * 2);
    assert.deepEqual(points.slice(0, 2), [0, 0]);
    assert.ok(Math.hypot((points.at(-2) as number) - 147, (points.at(-1) as number) - Math.sin(9.8) * 30) < 0.02);
    // Fewer than there were, for most of them say nothing.
    assert.ok(widths.length > 10 && widths.length < 45, String(widths.length));
  });

  it('has no steps in it, though a pointer is only ever on whole points', () => {
    // How far the line is from the one that was meant.
    const off = (points: readonly number[]) =>
      mean(pairs(points).slice(2, -2).map(([x, y]) => Math.abs(y - x / 3)));
    const steps = along(120, (index) => [index, Math.round(index / 3)] as [number, number]);
    assert.ok(off(inkOf(samples(steps), 1).points) < off(steps.flat()) / 2);
  });

  it('keeps a corner that was meant', () => {
    const corner = [...along(20, (index) => [index * 4, 0] as [number, number]),
      ...along(20, (index) => [76, index * 4] as [number, number])];
    const nearest = Math.min(...pairs(inkOf(samples(corner), 1).points).map(([x, y]) => Math.hypot(x - 76, y)));
    assert.ok(nearest < 3, String(nearest));
  });

  it('is thinner where the hand was quick, and as thick as a pen was pressed', () => {
    const places = (step: number) => along(60, (index) => [index * step, 0] as [number, number]);
    const [slow, quick] = [inkOf(samples(places(2)), 1).widths, inkOf(samples(places(20)), 1).widths];
    assert.ok(mean(quick) < mean(slow) - 0.1);
    assert.ok(Math.min(...slow, ...quick) > 0.1 && Math.max(...slow, ...quick) <= 1);
    const [light, firm] = [0.1, 0.9].map((force) => mean(inkOf(samples(places(5), { force }), 1).widths));
    assert.ok((light as number) < 0.5 && (firm as number) > 1.1);
  });

  it('is drawn the same however near the board is looked at', () => {
    const places = along(40, (index) => [index * 4, Math.cos(index / 4) * 25] as [number, number]);
    const near = inkOf(samples(places.map(([x, y]) => [x / 2, y / 2])), 2);
    const { points, widths } = inkOf(samples(places), 1);
    assert.deepEqual(near.widths, widths);
    for (const [index, value] of near.points.entries()) assert.ok(Math.abs(value * 2 - (points[index] as number)) < 0.03);
  });

  it('is a dot where the pointer stayed, and nothing without one', () => {
    assert.deepEqual(inkOf(samples([[5, 6], [5, 6], [5.2, 6]]), 1), { points: [5, 6], widths: [1] });
    assert.deepEqual(inkOf([], 1), { points: [], widths: [] });
  });
});

describe('how a line is painted', () => {
  const size = 4;

  it('as the outline of what it covers, moved by a distance', () => {
    const line = { points: [10, 10, 30, 10, 50, 10], widths: [1, 1, 1], size };
    const { path, filled } = strokePath(line, 100, 200);
    assert.equal(filled, true);
    // Straight, and four points thick: from one side of it to the other.
    assert.match(path, /^M110 208C.*A2 2 0 0 1 150 212C.*A2 2 0 0 1 110 208Z$/);
  });

  it('as a circle when it is a dot', () => {
    assert.equal(strokePath({ points: [7, 8], widths: [1], size }).path, 'M5 8a2 2 0 1 1 4 0a2 2 0 1 1 -4 0Z');
  });

  it('through its middle when it is from before 0.2.4, and one thickness', () => {
    const { path, filled } = strokePath({ points: [1, 2, 3, 4, 5, 6], size }, 10, 20);
    assert.equal(filled, false);
    assert.match(path, /^M11 22C.*C.* 15 26$/);
    assert.equal(strokePath({ points: [7, 8], size }).path, 'M7 8h0');
  });

  it('whatever way it goes: back on itself, in the smallest loops, or not at all', () => {
    const there = along(12, (index) => [index % 2 ? 0 : 40, index] as [number, number]);
    const loop = along(30, (index) => [Math.cos(index), Math.sin(index)] as [number, number]);
    for (const places of [there, loop, [[1, 1], [1, 1], [1, 1]], [[0, 0], [9, 0], [0, 0]]] as [number, number][][]) {
      const { path } = strokePath({ points: places.flat(), widths: places.map(() => 1), size: 24 });
      assert.match(path, /^M[-\d.MCAaZ ]+Z$/);
    }
  });
});
