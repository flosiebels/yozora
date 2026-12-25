// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Lines drawn by hand: how the places a pointer was at become a line that
 * looks drawn, and how such a line is painted.
 *
 * A pointer is only asked where it is so many times a second, and answers in
 * whole points or halves of them. Joined up as they are, the answers make a
 * quick loop a polygon and small handwriting a row of steps. So the places are
 * evened out a little, a curve is laid through them, and the line gets thinner
 * where the hand was quick, as ink does.
 *
 * The end of the line is where the pointer is at every moment. Nothing here
 * waits for later places to come, and the line that is kept is the one that
 * was seen while it was drawn.
 */

import type {StrokeItem} from './whiteboard.js';
import {fine} from './whiteboard.js';

/** Where the pointer was, on the board, and when, in milliseconds. */
export interface Sample {
  x: number;
  y: number;
  time: number;
  /** How hard a pen was pressed, up to 1; 0 for a pointer that cannot tell. */
  force: number;
}

// Distances in what follows are as they are seen, in points of the screen, so
// that drawing feels the same however near the board is looked at.

/** Places nearer to each other than this are one place. */
const NEAREST = 0.75;
/** Places are evened out with what lies this far to either side. */
const EVEN = 4;
/** The same for how thick the line is, which must not change of a sudden. */
const EVEN_WIDTH = 14;
/** At this many points a millisecond the line is as thin as it gets. */
const QUICK = 3;
const THINNEST = 0.7;
/** A line that ends in a quick movement comes to a point over this length. */
const FLICK = 12;

/** How far along a line each of its points is. */
function lengthsOf(x: readonly number[], y: readonly number[]): number[] {
  const lengths = [0];
  for (let index = 1; index < x.length; index += 1) {
    lengths.push((lengths[index - 1] as number) +
      Math.hypot((x[index] as number) - (x[index - 1] as number),
        (y[index] as number) - (y[index - 1] as number)));
  }
  return lengths;
}

/**
 * Values along a line, each replaced by the average of the line as far as
 * `reach` to either side of it. By length and not by the number of points, so
 * that it does not matter how closely they follow each other. With `ends` the
 * first and the last value stay as they are, and those near them nearly so.
 */
function averaged(
  lengths: readonly number[], values: readonly number[], reach: number, ends: boolean): number[] {
  const count = values.length;
  if (count < 3) return [...values];
  const at = (index: number) => lengths[index] as number;
  const value = (index: number) => values[index] as number;
  const total = at(count - 1);
  // The area under the values up to each point: an average is the difference
  // of two areas over the length between them.
  const areas = [0];
  for (let index = 1; index < count; index += 1) {
    areas.push((areas[index - 1] as number) +
      (at(index) - at(index - 1)) * (value(index) + value(index - 1)) / 2);
  }
  const areaTo = (length: number, near: number) => {
    let index = Math.max(1, near);
    while (index < count - 1 && at(index) < length) index += 1;
    while (index > 1 && at(index - 1) > length) index -= 1;
    const start = at(index - 1);
    const step = at(index) - start;
    const share = step > 0 ? (length - start) / step : 0;
    const there = value(index - 1) + (value(index) - value(index - 1)) * share;
    return (areas[index - 1] as number) + (length - start) * (value(index - 1) + there) / 2;
  };
  return values.map((own, index) => {
    const length = at(index);
    const room = ends ? Math.min(reach, length, total - length) : reach;
    const left = Math.max(0, length - room);
    const right = Math.min(total, length + room);
    return right - left < 1e-6 ? own :
      (areaTo(right, index) - areaTo(left, index)) / (right - left);
  });
}

/** Evens out the steps in a line. Twice over a short way is softer than once over a longer one. */
function evened(x: number[], y: number[], reach: number): [number[], number[]] {
  for (let pass = 0; pass < 2; pass += 1) {
    const lengths = lengthsOf(x, y);
    [x, y] = [averaged(lengths, x, reach, true), averaged(lengths, y, reach, true)];
  }
  return [x, y];
}

const between = (value: number, least: number, most: number) =>
  Math.min(Math.max(value, least), most);

/**
 * The line through the places a pointer was at. `zoom` is how near the board
 * is looked at.
 */
export function inkOf(
  samples: readonly Sample[], zoom: number): Required<Pick<StrokeItem, 'points' | 'widths'>> {
  const kept: Sample[] = [];
  for (const [index, sample] of samples.entries()) {
    const last = kept.at(-1);
    if (!last || Math.hypot(sample.x - last.x, sample.y - last.y) * zoom >= NEAREST) {
      kept.push(sample);
    } else if (index === samples.length - 1 && kept.length > 1) {
      // The line ends where the pointer is, however little it has moved.
      kept[kept.length - 1] = sample;
    }
  }
  const first = kept[0];
  if (!first) return { points: [], widths: [] };
  if (kept.length === 1) return { points: [fine(first.x), fine(first.y)], widths: [1] };

  const reached = lengthsOf(kept.map(({ x }) => x), kept.map(({ y }) => y));
  const speeds = kept.map((_, index) => {
    const before = Math.max(0, index - 1);
    const after = Math.min(kept.length - 1, index + 1);
    const way = (reached[after] as number) - (reached[before] as number);
    return way * zoom / Math.max(1, (kept[after] as Sample).time - (kept[before] as Sample).time);
  });
  const [x, y] = evened(kept.map((place) => place.x), kept.map((place) => place.y), EVEN / zoom);
  const lengths = lengthsOf(x, y);
  const total = lengths[lengths.length - 1] as number;
  let widths = kept.map(({ force }, index) => force > 0 ? 0.35 + 0.95 * force :
    1 - (1 - THINNEST) * between((speeds[index] as number) / QUICK, 0, 1) ** 0.75);
  for (let pass = 0; pass < 2; pass += 1) {
    widths = averaged(lengths, widths, EVEN_WIDTH / zoom, false);
  }
  const flick = first.force > 0 ? 0 : between(((speeds.at(-1) as number) - 0.4) / 1.6, 0, 0.5);
  widths = widths.map((width, index) => {
    const left = between((total - (lengths[index] as number)) * zoom / FLICK, 0, 1);
    return width * (1 - flick * (1 - Math.sin(left * Math.PI / 2)));
  });

  // Of all the places only those are kept that say something: where the line
  // bends or gets thicker, and some on the way.
  const line = { points: [fine(x[0] as number), fine(y[0] as number)], widths: [fine(widths[0] as number)] };
  let last = 0;
  let turned = 0;
  for (let index = 1; index < x.length; index += 1) {
    const end = index === x.length - 1;
    if (!end) {
      const come = Math.atan2(
        (y[index] as number) - (y[index - 1] as number), (x[index] as number) - (x[index - 1] as number));
      const go = Math.atan2(
        (y[index + 1] as number) - (y[index] as number), (x[index + 1] as number) - (x[index] as number));
      const turn = Math.abs(go - come);
      turned += Math.min(turn, 2 * Math.PI - turn);
    }
    if (end || turned > 0.22 || ((lengths[index] as number) - (lengths[last] as number)) * zoom > 14 ||
        Math.abs((widths[index] as number) - (widths[last] as number)) > 0.07) {
      line.points.push(fine(x[index] as number), fine(y[index] as number));
      line.widths.push(fine(widths[index] as number));
      last = index;
      turned = 0;
    }
  }
  return line;
}

// ─── Painting ────────────────────────────────────────────────────────────────

/** A curve from a point to the next, with the two points that pull on it. */
interface Curve {
  x1: number; y1: number;
  ax: number; ay: number;
  bx: number; by: number;
  x2: number; y2: number;
}

/**
 * The curves of a smooth line through all of a line's points (a centripetal
 * Catmull-Rom spline, which neither loops nor swings out where points are
 * unevenly spaced).
 */
function curvesOf(points: readonly number[]): Curve[] {
  const count = points.length / 2;
  const x = (index: number) => points[between(index, 0, count - 1) * 2] as number;
  const y = (index: number) => points[between(index, 0, count - 1) * 2 + 1] as number;
  const curves: Curve[] = [];
  for (let index = 0; index + 1 < count; index += 1) {
    const [x0, x1, x2, x3] = [x(index - 1), x(index), x(index + 1), x(index + 2)];
    const [y0, y1, y2, y3] = [y(index - 1), y(index), y(index + 1), y(index + 2)];
    const before = Math.sqrt(Math.hypot(x1 - x0, y1 - y0));
    const own = Math.sqrt(Math.hypot(x2 - x1, y2 - y1));
    const after = Math.sqrt(Math.hypot(x3 - x2, y3 - y2));
    const curve = { x1, y1, ax: x1, ay: y1, bx: x2, by: y2, x2, y2 };
    if (before > 1e-4) {
      const all = 3 * before * (before + own);
      const share = 2 * before * before + 3 * before * own + own * own;
      curve.ax = (x1 * share - x0 * own * own + x2 * before * before) / all;
      curve.ay = (y1 * share - y0 * own * own + y2 * before * before) / all;
    }
    if (after > 1e-4) {
      const all = 3 * after * (after + own);
      const share = 2 * after * after + 3 * after * own + own * own;
      curve.bx = (x2 * share - x3 * own * own + x1 * after * after) / all;
      curve.by = (y2 * share - y3 * own * own + y1 * after * after) / all;
    }
    curves.push(curve);
  }
  return curves;
}

/** A place on a line, the direction it has there, and half its thickness. */
interface Spot { x: number; y: number; dx: number; dy: number; half: number; }

/** The angle between two directions. */
const turnOf = (ax: number, ay: number, bx: number, by: number) =>
  Math.acos(between(ax * bx + ay * by, -1, 1));

/** A line as spots, so close to each other that it hardly turns from one to the next. */
function spotsOf(points: readonly number[], widths: readonly number[], size: number): Spot[] {
  const spots: Spot[] = [];
  for (const [index, curve] of curvesOf(points).entries()) {
    const { x1, y1, ax, ay, bx, by, x2, y2 } = curve;
    const over = Math.hypot(x2 - x1, y2 - y1) || 1;
    const at = (t: number): Spot => {
      const u = 1 - t;
      // At an end that nothing pulls on, the line goes straight to the other.
      let dx = t === 0 ? ax - x1 : t === 1 ? x2 - bx :
        u * u * (ax - x1) + 2 * u * t * (bx - ax) + t * t * (x2 - bx);
      let dy = t === 0 ? ay - y1 : t === 1 ? y2 - by :
        u * u * (ay - y1) + 2 * u * t * (by - ay) + t * t * (y2 - by);
      let way = Math.hypot(dx, dy);
      if (way < 1e-6) [dx, dy, way] = [x2 - x1, y2 - y1, over];
      return {
        x: u * u * u * x1 + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x2,
        y: u * u * u * y1 + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y2,
        dx: dx / way,
        dy: dy / way,
        half: ((widths[index] as number) * u + (widths[index + 1] as number) * t) * size / 2,
      };
    };
    // Halved until each part is nearly straight. Measured against the way from
    // its start to its end: a part that bends one way and back again would
    // otherwise seem not to turn at all.
    const add = (from: Spot, to: Spot, start: number, end: number, depth: number) => {
      const way = Math.hypot(to.x - from.x, to.y - from.y);
      const [dx, dy] = way > 1e-6 ? [(to.x - from.x) / way, (to.y - from.y) / way] : [from.dx, from.dy];
      if (depth < 5 && turnOf(from.dx, from.dy, dx, dy) + turnOf(dx, dy, to.dx, to.dy) > 0.4) {
        const middle = (start + end) / 2;
        const spot = at(middle);
        add(from, spot, start, middle, depth + 1);
        add(spot, to, middle, end, depth + 1);
      } else {
        spots.push(to);
      }
    };
    const first = at(0);
    if (index === 0) spots.push(first);
    add(first, at(1), 0, 1, 0);
  }
  return spots;
}

/** One edge of a line: a smooth curve along spots moved to its side. */
interface Edge { x: number; y: number; dx: number; dy: number; }

function edgePath(edge: readonly Edge[]): string {
  let path = '';
  for (let index = 1; index < edge.length; index += 1) {
    const from = edge[index - 1] as Edge;
    const to = edge[index] as Edge;
    const pull = Math.hypot(to.x - from.x, to.y - from.y) / 3;
    path += `C${fine(from.x + from.dx * pull)} ${fine(from.y + from.dy * pull)} ` +
      `${fine(to.x - to.dx * pull)} ${fine(to.y - to.dy * pull)} ${fine(to.x)} ${fine(to.y)}`;
  }
  return path;
}

/** A spot moved to one side of the line, by half the line's thickness. */
const aside = ({ x, y, dx, dy, half }: Spot, sign: 1 | -1): Edge =>
  ({ x: x + sign * dy * half, y: y - sign * dx * half, dx, dy });

/** A stretch of a line that has no tight bend, as an outline with round ends. */
function outline(spots: readonly Spot[]): string {
  const left = spots.map((spot) => aside(spot, 1));
  const right = spots.map((spot) => aside(spot, -1)).reverse()
    .map((spot) => ({ ...spot, dx: -spot.dx, dy: -spot.dy }));
  const [start, back] = [left[0] as Edge, right[0] as Edge];
  const first = fine((spots[0] as Spot).half);
  const last = fine((spots[spots.length - 1] as Spot).half);
  return `M${fine(start.x)} ${fine(start.y)}${edgePath(left)}` +
    `A${last} ${last} 0 0 1 ${fine(back.x)} ${fine(back.y)}${edgePath(right)}` +
    `A${first} ${first} 0 0 1 ${fine(start.x)} ${fine(start.y)}Z`;
}

/** A line whose thickness changes, as the outline of the area it covers. */
function outlinePath(points: readonly number[], widths: readonly number[], size: number): string {
  if (points.length === 2) {
    const [x, y] = points as [number, number];
    const half = fine((widths[0] as number) * size / 2);
    return `M${fine(x - half)} ${fine(y)}a${half} ${half} 0 1 1 ${2 * half} 0` +
      `a${half} ${half} 0 1 1 ${-2 * half} 0Z`;
  }
  const spots = spotsOf(points, widths, size);
  // Where a line bends more tightly than it is thick, its inner edge would run
  // backwards and leave a hole. There one outline ends and another begins, and
  // the step between them is an outline of its own. Their round ends lie over
  // each other, which makes the bend as round as the line is thick.
  let path = '';
  let stretch = [spots[0] as Spot];
  for (let index = 1; index < spots.length; index += 1) {
    const [last, next] = [spots[index - 1] as Spot, spots[index] as Spot];
    const forward = last.dx * next.dx + last.dy * next.dy > 0.5 && ([1, -1] as const).every((sign) => {
      const [from, to] = [aside(last, sign), aside(next, sign)];
      return (to.x - from.x) * (last.dx + next.dx) + (to.y - from.y) * (last.dy + next.dy) > 0;
    });
    if (forward) {
      stretch.push(next);
      continue;
    }
    if (stretch.length > 1) path += outline(stretch);
    const way = Math.hypot(next.x - last.x, next.y - last.y);
    if (way > 0.01) {
      const [dx, dy] = [(next.x - last.x) / way, (next.y - last.y) / way];
      path += outline([{ ...last, dx, dy }, { ...next, dx, dy }]);
    }
    stretch = [next];
  }
  return stretch.length > 1 || !path ? path + outline(stretch) : path;
}

/** A line of one thickness, to be drawn along its middle. */
function middlePath(points: readonly number[]): string {
  const start = `M${fine(points[0] as number)} ${fine(points[1] as number)}`;
  if (points.length === 2) return `${start}h0`;
  // Lines from before 0.2.4 are in whole points, which shows as steps.
  const [x, y] = evened(
    points.filter((_, index) => index % 2 === 0), points.filter((_, index) => index % 2 === 1), 2);
  return start + curvesOf(x.flatMap((value, index) => [value, y[index] as number]))
    .map(({ ax, ay, bx, by, x2, y2 }) =>
      `C${fine(ax)} ${fine(ay)} ${fine(bx)} ${fine(by)} ${fine(x2)} ${fine(y2)}`)
    .join('');
}

/**
 * A line drawn by hand as a path, moved by a distance. With `filled` it is
 * the outline of an area to fill; without, a line to draw as thick as the
 * item says, with round ends.
 */
export function strokePath(
  item: Pick<StrokeItem, 'points' | 'widths' | 'size'>, dx = 0, dy = 0): { path: string; filled: boolean } {
  const points = item.points.map((value, index) => value + (index % 2 === 0 ? dx : dy));
  return item.widths ? { path: outlinePath(points, item.widths, item.size), filled: true } :
    { path: middlePath(points), filled: false };
}
