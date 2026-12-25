// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Where things are to each other: what a pointer is on, what a rectangle
 * drawn around things picks out, what an eraser crosses, where an arrow meets
 * the thing it points at, and what lines up with what.
 *
 * All distances are in points of the board. One that is to feel the same
 * however near the board is looked at is divided by the zoom by who asks.
 */

import type {BoardItem, Hold, LineItem, Point, Rect, ShapeItem, StrokeItem} from './whiteboard.js';
import {boundsOf, fine, fontOf, isShape, LINE_HEIGHT, overlaps, roomIn, shareOf} from './whiteboard.js';

const between = (value: number, least: number, most: number) =>
  Math.min(Math.max(value, least), most);

const grown = (box: Rect, by: number): Rect =>
  ({ x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 });

const within = (box: Rect, x: number, y: number): boolean =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/** How far a point is from a straight line between two others. */
function awayFrom(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length > 0 ? between(((x - ax) * dx + (y - ay) * dy) / length, 0, 1) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

/** How far two straight lines are from each other; 0 where they cross. */
function apart(a: Point, b: Point, c: Point, d: Point): number {
  const side = (p: Point, q: Point, r: Point) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(
    awayFrom(a.x, a.y, c.x, c.y, d.x, d.y),
    awayFrom(b.x, b.y, c.x, c.y, d.x, d.y),
    awayFrom(c.x, c.y, a.x, a.y, b.x, b.y),
    awayFrom(d.x, d.y, a.x, a.y, b.x, b.y),
  );
}

/**
 * What is drawn of an item as points joined by straight lines: a line itself,
 * and the outline of anything else.
 */
function traceOf(item: BoardItem): Point[] {
  if (item.kind === 'stroke') {
    const points: Point[] = [];
    for (let index = 0; index + 1 < item.points.length; index += 2) {
      points.push({ x: item.points[index] as number, y: item.points[index + 1] as number });
    }
    // A dot is a line to itself.
    return points.length === 1 ? [points[0] as Point, points[0] as Point] : points;
  }
  if (item.kind === 'line') return [{ x: item.x1, y: item.y1 }, { x: item.x2, y: item.y2 }];
  const { x, y, width, height } = boundsOf(item);
  const [middleX, middleY] = [x + width / 2, y + height / 2];
  if (item.kind === 'ellipse') {
    return Array.from({ length: 65 }, (_, index) => ({
      x: middleX + Math.cos((index * Math.PI) / 32) * width / 2,
      y: middleY + Math.sin((index * Math.PI) / 32) * height / 2,
    }));
  }
  const corners = item.kind === 'diamond'
    ? [{ x: middleX, y }, { x: x + width, y: middleY }, { x: middleX, y: y + height }, { x, y: middleY }]
    : [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
  return [...corners, corners[0] as Point];
}

/** Whether a test holds for any of the straight lines an item is drawn with. */
function anyLine(item: BoardItem, test: (from: Point, to: Point) => boolean): boolean {
  const trace = traceOf(item);
  for (let index = 1; index < trace.length; index += 1) {
    if (test(trace[index - 1] as Point, trace[index] as Point)) return true;
  }
  return false;
}

/** An item that is only a line, and so has nothing within it. */
export const isLine = (item: BoardItem): item is StrokeItem | LineItem =>
  item.kind === 'stroke' || item.kind === 'line';

/** Half of how thick an item is drawn. */
const halfOf = (item: BoardItem) => (isLine(item) || isShape(item) ? item.size / 2 : 0);

/** A shape that what lies beneath it is seen through, and picked out through. */
export const isHollow = (item: BoardItem): item is ShapeItem => isShape(item) && item.fill === 'none';

/** Whether a point is within the outline of an item. */
export function inside(item: BoardItem, x: number, y: number): boolean {
  if (isLine(item)) return false;
  const box = boundsOf(item);
  if (item.kind !== 'ellipse' && item.kind !== 'diamond') return within(box, x, y);
  const dx = (x - box.x - box.width / 2) / (box.width / 2);
  const dy = (y - box.y - box.height / 2) / (box.height / 2);
  return item.kind === 'ellipse' ? dx * dx + dy * dy <= 1 : Math.abs(dx) + Math.abs(dy) <= 1;
}

// ─── What a pointer is on ────────────────────────────────────────────────────

/**
 * Whether a point is on what is seen of an item: on a line or within `reach`
 * of it, on the outline of a shape that is not filled or on its text, and
 * anywhere on everything else.
 */
export function hits(item: BoardItem, x: number, y: number, reach: number): boolean {
  const near = reach + halfOf(item);
  if (!within(grown(boundsOf(item), near), x, y)) return false;
  if (!isLine(item) && !isHollow(item)) return inside(item, x, y) || (isShape(item) && onLine());
  if (isHollow(item) && item.text) {
    // How many lines the text takes is only guessed at, which is near enough
    // for a place to press on.
    const font = fontOf(item);
    const room = roomIn(item, font * LINE_HEIGHT);
    const lengths = item.text.split('\n').map((line) => line.length * font * 0.5);
    const lines = lengths.reduce((sum, length) => sum + Math.max(1, Math.ceil(length / room.width)), 0);
    if (Math.abs(x - room.x - room.width / 2) <= Math.min(room.width, Math.max(...lengths) * 1.1) / 2 &&
        Math.abs(y - room.y - room.height / 2) <= lines * room.height / 2) {
      return true;
    }
  }
  return onLine();

  function onLine(): boolean {
    return anyLine(item, (from, to) => awayFrom(x, y, from.x, from.y, to.x, to.y) <= near);
  }
}

/** How much room an item takes up. */
export function areaOf(item: BoardItem): number {
  const box = boundsOf(item);
  return box.width * box.height;
}

/** What a point picks out, and whether it is on what is seen of that, or only within its outline. */
export interface Pick { item?: BoardItem; direct: boolean; }

/**
 * What a point picks out: the item on top of all that it is on, or else the
 * smallest of the shapes around it that are not filled. Such a shape also goes
 * before a larger thing that lies beneath it, and is seen through it.
 */
export function pickAt(items: readonly BoardItem[], x: number, y: number, reach: number): Pick {
  let around: ShapeItem | undefined;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index] as BoardItem;
    if (hits(item, x, y, reach)) {
      if (around && !isLine(item) && areaOf(around) < areaOf(item)) break;
      return { item, direct: true };
    }
    if (isHollow(item) && inside(item, x, y) && (!around || areaOf(item) < areaOf(around))) around = item;
  }
  return around ? { item: around, direct: false } : { direct: false };
}

/** Whether something lies in a shape: other items that are wholly within its bounds. */
export function holdsOthers(shape: ShapeItem, items: readonly BoardItem[]): boolean {
  return items.some((item) => {
    if (item === shape) return false;
    const box = boundsOf(item);
    return within(shape, box.x, box.y) && within(shape, box.x + box.width, box.y + box.height);
  });
}

/** Whether a rectangle drawn around things picks an item out: whether it touches what is seen of it. */
export function touches(item: BoardItem, area: Rect): boolean {
  if (!overlaps(boundsOf(item), area)) return false;
  if (!isLine(item) && !isShape(item)) return true;
  // One drawn within a filled shape is on it; within one that is not, it is not.
  if (isShape(item) && item.fill !== 'none' && inside(item, area.x + area.width / 2, area.y + area.height / 2)) {
    return true;
  }
  const corner = { x: area.x + area.width, y: area.y + area.height };
  return anyLine(item, (from, to) =>
    within(area, from.x, from.y) || within(area, to.x, to.y) ||
    apart(from, to, area, corner) === 0 ||
    apart(from, to, { x: corner.x, y: area.y }, { x: area.x, y: corner.y }) === 0);
}

/** Whether an eraser that went straight from one point to another went over an item. */
export function crosses(item: BoardItem, from: Point, to: Point, reach: number): boolean {
  const near = reach + halfOf(item);
  const way = {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  };
  if (!overlaps(grown(boundsOf(item), near), way)) return false;
  if (!isLine(item) && !isHollow(item) && inside(item, to.x, to.y)) return true;
  return anyLine(item, (a, b) => apart(a, b, from, to) <= near);
}

// ─── Arrows that hold on to things ───────────────────────────────────────────

/** How far an arrow stays from the outline of what it points at. */
const GAP = 5;

/**
 * The item an end of an arrow is held by when it is let go at a point: what
 * the point picks out, but never a line. A shape that things other than text
 * were put into is a frame around them, and only its outline holds an arrow.
 */
export function holderAt(items: readonly BoardItem[], x: number, y: number, reach: number): BoardItem | undefined {
  const things = items.filter((item) => !isLine(item));
  const { item, direct } = pickAt(things, x, y, reach);
  const frame = item && !direct && isShape(item) &&
    holdsOthers(item, things.filter((thing) => thing.kind !== 'text'));
  return frame ? undefined : item;
}

/**
 * Where on an item an end of an arrow is held. Near the middle of it, each way
 * for itself, it is the middle: a line from one thing straight to another is
 * what is nearly always meant. `reach` is how much of an item of ordinary size
 * counts as near.
 */
export function holdOn(item: BoardItem, x: number, y: number, reach: number): Hold {
  const box = boundsOf(item);
  const along = (at: number, start: number, length: number) => {
    const place = shareOf((at - start) / Math.max(length, 1));
    const near = between(length / 4, reach / 3, reach);
    return Math.abs(place - 0.5) * length <= near ? 0.5 : place;
  };
  return { id: item.id, x: along(x, box.x, box.width), y: along(y, box.y, box.height) };
}

/**
 * How much of the way from one point to another lies before an item, as a share
 * from 0 to 1; `null` when the way starts within it or never comes to it.
 * `gap` is how far from the item it already ends.
 */
function wayTo(item: BoardItem, from: Point, to: Point, gap: number): number | null {
  const box = boundsOf(item);
  let a = Math.max(box.width / 2, 0.5);
  let b = Math.max(box.height / 2, 0.5);
  const [x, y] = [from.x - box.x - box.width / 2, from.y - box.y - box.height / 2];
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (item.kind === 'ellipse') {
    [a, b] = [a + gap, b + gap];
    const p = (dx / a) ** 2 + (dy / b) ** 2;
    const q = (x * dx) / (a * a) + (y * dy) / (b * b);
    const r = (x / a) ** 2 + (y / b) ** 2 - 1;
    const root = q * q - p * r;
    if (r <= 0 || p === 0 || root < 0) return null;
    const share = (-q - Math.sqrt(root)) / p;
    return share >= 0 && share <= 1 ? share : null;
  }
  // The others have straight sides: each is what lies on the inner side of
  // four lines, `[u, v, w]` for all points with u·x + v·y ≤ w.
  let sides: [number, number, number][];
  if (item.kind === 'diamond') {
    const larger = 1 + (gap * Math.hypot(a, b)) / (a * b);
    [a, b] = [a * larger, b * larger];
    sides = [[1 / a, 1 / b, 1], [1 / a, -1 / b, 1], [-1 / a, 1 / b, 1], [-1 / a, -1 / b, 1]];
  } else {
    sides = [[1, 0, a + gap], [-1, 0, a + gap], [0, 1, b + gap], [0, -1, b + gap]];
  }
  let enter = 0;
  let leave = 1;
  let outside = false;
  for (const [u, v, w] of sides) {
    const start = u * x + v * y - w;
    const change = u * dx + v * dy;
    if (start > 0) {
      outside = true;
      if (change >= 0) return null;
      enter = Math.max(enter, -start / change);
    } else if (change > 0) {
      leave = Math.min(leave, -start / change);
    }
  }
  if (!outside || enter > leave) return null;
  // Where two of the lines meet is farther from the item than the gap, so there
  // it is what is near enough to the corner that counts.
  const at = { x: from.x + dx * enter, y: from.y + dy * enter };
  if (anyLine(item, (p, q) => awayFrom(at.x, at.y, p.x, p.y, q.x, q.y) <= gap + 0.01)) return enter;
  const away = (corner: Point) => Math.hypot(corner.x - at.x, corner.y - at.y);
  const corner = traceOf(item).reduce((nearest, next) => (away(next) < away(nearest) ? next : nearest));
  const [cx, cy] = [from.x - corner.x, from.y - corner.y];
  const p = dx * dx + dy * dy;
  const q = cx * dx + cy * dy;
  const root = q * q - p * (cx * cx + cy * cy - gap * gap);
  const share = root < 0 ? 2 : (-q - Math.sqrt(root)) / p;
  return share <= 1 ? share : null;
}

/** The place on an item at which it holds an arrow. */
export const pointOn = (item: BoardItem, hold: Hold): Point => {
  const box = boundsOf(item);
  return { x: box.x + box.width * hold.x, y: box.y + box.height * hold.y };
};

/** An arrow whose ends are where the items that hold them are now. */
function follow(line: LineItem, items: ReadonlyMap<string, BoardItem>): LineItem {
  const first = line.from && items.get(line.from.id);
  const second = line.to && items.get(line.to.id);
  const start = line.from && first ? pointOn(first, line.from) : { x: line.x1, y: line.y1 };
  const end = line.to && second ? pointOn(second, line.to) : { x: line.x2, y: line.y2 };
  // It goes from one place to the other, and is seen between the two things.
  const seen = (item: BoardItem | undefined, from: Point, to: Point) => {
    if (!item) return to;
    const share = wayTo(item, from, to, GAP + halfOf(item) + line.size / 2) ?? wayTo(item, from, to, 0) ?? 1;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  };
  let [tail, tip] = [seen(first, end, start), seen(second, start, end)];
  // Things that are too close leave no room for an arrow between them.
  if ((tip.x - tail.x) * (end.x - start.x) + (tip.y - tail.y) * (end.y - start.y) <= 0) {
    [tail, tip] = [start, end];
  }
  const [x1, y1, x2, y2] = [fine(tail.x), fine(tail.y), fine(tip.x), fine(tip.y)];
  // What held an end is gone: the end stays where it was.
  const lost = (line.from && !first) || (line.to && !second);
  if (!lost && x1 === line.x1 && y1 === line.y1 && x2 === line.x2 && y2 === line.y2) return line;
  const { from, to, ...rest } = line;
  return { ...rest, x1, y1, x2, y2, ...(first && { from: from as Hold }), ...(second && { to: to as Hold }) };
}

/**
 * Items with every arrow that something holds where it belongs. The list that
 * was given if all of them are there already.
 */
export function attached(items: BoardItem[]): BoardItem[] {
  const held = (item: BoardItem): item is LineItem => item.kind === 'line' && Boolean(item.from || item.to);
  if (!items.some(held)) return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  let changed = false;
  const next = items.map((item) => {
    if (!held(item)) return item;
    const line = follow(item, byId);
    changed ||= line !== item;
    return line;
  });
  return changed ? next : items;
}

/** An arrow that is held at an end only by what is among `ids`. */
export function loosened(line: LineItem, ids: ReadonlySet<string>): LineItem {
  const { from, to, ...rest } = line;
  if ((!from || ids.has(from.id)) && (!to || ids.has(to.id))) return line;
  return { ...rest, ...(from && ids.has(from.id) && { from }), ...(to && ids.has(to.id) && { to }) };
}

// ─── What lines up with what ─────────────────────────────────────────────────

/** A line that shows what a thing lines up with. */
export interface Guide { x1: number; y1: number; x2: number; y2: number; }

/** Which parts of a rectangle may line up with another's: its start, middle and end, as 0, 0.5 and 1. */
export interface Edges { x: readonly number[]; y: readonly number[]; }
export const ALL_EDGES: Edges = { x: [0, 0.5, 1], y: [0, 0.5, 1] };

/**
 * How far a rectangle has to be moved to line up with others that it is within
 * `reach` of lining up with, and lines that show it. An edge lines up with an
 * edge, a middle with a middle.
 */
export function linedUp(
  box: Rect,
  others: readonly Rect[],
  reach: number,
  edges: Edges = ALL_EDGES,
): { dx: number; dy: number; guides: Guide[] } {
  const nearest = (start: 'x' | 'y', length: 'width' | 'height') => {
    let best = 0;
    let distance = reach + 1e-6;
    for (const share of edges[start]) {
      const at = box[start] + box[length] * share;
      for (const other of others) {
        for (const place of share === 0.5 ? [0.5] : [0, 1]) {
          const by = other[start] + other[length] * place - at;
          if (Math.abs(by) < distance) [best, distance] = [by, Math.abs(by)];
        }
      }
    }
    return distance <= reach ? best : null;
  };
  const [byX, byY] = [nearest('x', 'width'), nearest('y', 'height')];
  const [dx, dy] = [byX ?? 0, byY ?? 0];
  const lines = new Map<string, Guide>();
  const show = (start: 'x' | 'y', length: 'width' | 'height', by: number) => {
    const [cross, extent] = start === 'x' ? ['y', 'height'] as const : ['x', 'width'] as const;
    const across = cross === 'x' ? dx : dy;
    for (const share of edges[start]) {
      const at = box[start] + box[length] * share + by;
      for (const other of others) {
        for (const place of share === 0.5 ? [0.5] : [0, 1]) {
          if (Math.abs(other[start] + other[length] * place - at) > 0.01) continue;
          const from = Math.min(box[cross] + across, other[cross]);
          const to = Math.max(box[cross] + across + box[extent], other[cross] + other[extent]);
          // Several things on one line make one long line.
          const key = start + at.toFixed(2);
          const line = lines.get(key);
          const [least, most] = line ? (start === 'x' ? [line.y1, line.y2] : [line.x1, line.x2]) : [from, to];
          const [low, high] = [Math.min(from, least), Math.max(to, most)];
          lines.set(key, start === 'x' ? { x1: at, y1: low, x2: at, y2: high } : { x1: low, y1: at, x2: high, y2: at });
        }
      }
    }
  };
  if (byX !== null) show('x', 'width', dx);
  if (byY !== null) show('y', 'height', dy);
  return { dx, dy, guides: [...lines.values()] };
}
