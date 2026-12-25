// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Geometry of whiteboard items: hit testing, selection rectangles, the eraser,
 * attached arrows and snapping.
 *
 * All distances are in board coordinates. For a distance in screen pixels the
 * caller divides by the zoom.
 */

import type {BoardItem, Hold, LineItem, Point, Rect, ShapeItem} from './whiteboard.js';
import {between, boundsOf, fine, fontOf, heldBy, isLine, isShape, LINE_HEIGHT, moved, overlaps, roomIn, shareOf} from './whiteboard.js';

export const grown = (box: Rect, by: number): Rect =>
  ({ x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 });

export const within = (box: Rect, x: number, y: number): boolean =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/** The distance between a point and a line segment. */
function awayFrom(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length > 0 ? between(((x - ax) * dx + (y - ay) * dy) / length, 0, 1) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

/** The distance between two line segments; 0 if they cross. */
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

/** The segments an item is drawn with: a stroke or a line itself, or the outline of any other item. */
function traceOf(item: BoardItem): Point[] {
  if (item.kind === 'stroke') {
    const points: Point[] = [];
    for (let index = 0; index + 1 < item.points.length; index += 2) {
      points.push({ x: item.points[index] as number, y: item.points[index + 1] as number });
    }
    // Turn a single point into a segment of length 0.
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

/** Whether any segment of an item passes a test. */
function anyLine(item: BoardItem, test: (from: Point, to: Point) => boolean): boolean {
  const trace = traceOf(item);
  for (let index = 1; index < trace.length; index += 1) {
    if (test(trace[index - 1] as Point, trace[index] as Point)) return true;
  }
  return false;
}

/** Half the line size of an item; 0 for items without a line. */
export const halfOf = (item: BoardItem): number => (isLine(item) || isShape(item) ? item.size / 2 : 0);

/** Whether an item is a shape without a fill. Items behind it are visible and can be selected through it. */
const isHollow = (item: BoardItem): item is ShapeItem => isShape(item) && item.fill === 'none';

/** Whether a point is inside the outline of an item. */
export function inside(item: BoardItem, x: number, y: number): boolean {
  if (isLine(item)) return false;
  const box = boundsOf(item);
  if (item.kind !== 'ellipse' && item.kind !== 'diamond') return within(box, x, y);
  const dx = (x - box.x - box.width / 2) / (box.width / 2);
  const dy = (y - box.y - box.height / 2) / (box.height / 2);
  return item.kind === 'ellipse' ? dx * dx + dy * dy <= 1 : Math.abs(dx) + Math.abs(dy) <= 1;
}

// ─── Hit testing ─────────────────────────────────────────────────────────────

/**
 * Whether a point is on a visible part of an item. For strokes, lines and
 * unfilled shapes, that is within `reach` of the line or on the text. All other
 * items are hit anywhere inside their outline.
 */
export function hits(item: BoardItem, x: number, y: number, reach: number): boolean {
  const near = reach + halfOf(item);
  if (!within(grown(boundsOf(item), near), x, y)) return false;
  if (!isLine(item) && !isHollow(item)) return inside(item, x, y) || (isShape(item) && onLine());
  if (isHollow(item) && item.text) {
    // Estimate the size of the text. That is accurate enough for a hit test.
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

/** The area of an item's bounds. */
export function areaOf(item: BoardItem): number {
  const box = boundsOf(item);
  return box.width * box.height;
}

/** The item at a point. `direct` is false if the point is only inside the outline of an unfilled shape. */
export interface Pick { item?: BoardItem; direct: boolean; }

/**
 * Finds the item at a point: the topmost item that is hit, or else the smallest
 * unfilled shape around the point. Such a shape also takes precedence over a
 * larger item behind it.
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

/** Whether any other item is completely inside the bounds of `frame`. */
export function holdsOthers(frame: BoardItem, items: readonly BoardItem[]): boolean {
  const area = boundsOf(frame);
  return items.some((item) => {
    if (item === frame) return false;
    const box = boundsOf(item);
    return within(area, box.x, box.y) && within(area, box.x + box.width, box.y + box.height);
  });
}

/** Whether a selection rectangle touches a visible part of an item. */
export function touches(item: BoardItem, area: Rect): boolean {
  if (!overlaps(boundsOf(item), area)) return false;
  if (!isLine(item) && !isShape(item)) return true;
  // Inside a filled shape the rectangle touches the fill.
  if (isShape(item) && item.fill !== 'none' && inside(item, area.x + area.width / 2, area.y + area.height / 2)) {
    return true;
  }
  const corner = { x: area.x + area.width, y: area.y + area.height };
  return anyLine(item, (from, to) =>
    within(area, from.x, from.y) || within(area, to.x, to.y) ||
    apart(from, to, area, corner) === 0 ||
    apart(from, to, { x: corner.x, y: area.y }, { x: area.x, y: corner.y }) === 0);
}

/** Whether an eraser touches an item on its way from one point to another. */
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

// ─── Attached arrows ─────────────────────────────────────────────────────────

/** The gap between an end of an arrow and the outline of the item it is attached to. */
const GAP = 5;

/**
 * The item to which an arrow's end at a point is attached. Strokes and lines
 * are ignored. A shape with other items than text inside is treated as a frame:
 * arrows attach to its outline, but not to its interior.
 */
export function holderAt(items: readonly BoardItem[], x: number, y: number, reach: number): BoardItem | undefined {
  const things = items.filter((item) => !isLine(item));
  const { item, direct } = pickAt(things, x, y, reach);
  const frame = item && !direct && holdsOthers(item, things.filter((thing) => thing.kind !== 'text'));
  return frame ? undefined : item;
}

/**
 * The attachment for an arrow's end at a point on an item. Close to the centre
 * it snaps to the centre, separately along each axis, because most arrows are
 * meant to connect centres. The snap distance is a quarter of the item's size,
 * limited to between a third of `reach` and `reach`.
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
 * Where a segment first comes within `gap` of an item, as a fraction of the
 * segment's length; `null` if it already starts there or never gets there.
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
  // All other items are the intersection of four half-planes: `[u, v, w]` is
  // the set of points with u·x + v·y ≤ w.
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
  // Where two half-planes meet, the item is farther away than `gap`. Intersect
  // the segment with a circle around the corner there.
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

/** The position of an attachment on the board. */
export const pointOn = (item: BoardItem, hold: Hold): Point => {
  const box = boundsOf(item);
  return { x: box.x + box.width * hold.x, y: box.y + box.height * hold.y };
};

/** Moves the ends of an arrow to the items they are attached to. */
function follow(line: LineItem, items: ReadonlyMap<string, BoardItem>): LineItem {
  const first = line.from && items.get(line.from.id);
  const second = line.to && items.get(line.to.id);
  const start = line.from && first ? pointOn(first, line.from) : { x: line.x1, y: line.y1 };
  const end = line.to && second ? pointOn(second, line.to) : { x: line.x2, y: line.y2 };
  // The arrow runs between the two attachments. Only draw the part between the
  // items.
  const seen = (item: BoardItem | undefined, from: Point, to: Point) => {
    if (!item) return to;
    const share = wayTo(item, from, to, GAP + halfOf(item) + line.size / 2) ?? wayTo(item, from, to, 0) ?? 1;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  };
  let [tail, tip] = [seen(first, end, start), seen(second, start, end)];
  // If the items are too close to each other for that, draw all of it.
  if ((tip.x - tail.x) * (end.x - start.x) + (tip.y - tail.y) * (end.y - start.y) <= 0) {
    [tail, tip] = [start, end];
  }
  const [x1, y1, x2, y2] = [fine(tail.x), fine(tail.y), fine(tip.x), fine(tip.y)];
  // If an item was deleted, detach the arrow and leave its end in place.
  const lost = (line.from && !first) || (line.to && !second);
  if (!lost && x1 === line.x1 && y1 === line.y1 && x2 === line.x2 && y2 === line.y2) return line;
  return heldBy({ ...line, x1, y1, x2, y2 }, first && line.from, second && line.to);
}

/** Moves all attached arrows to their items. Returns the same list if nothing changes. */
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

/** Detaches an arrow from all items that are not in `ids`. */
export function loosened(line: LineItem, ids: ReadonlySet<string>): LineItem {
  const held = (hold?: Hold) => (hold && ids.has(hold.id) ? hold : undefined);
  const [from, to] = [held(line.from), held(line.to)];
  return from === line.from && to === line.to ? line : heldBy(line, from, to);
}

/** Moves the items in `ids`. Arrows among them are detached from items that are not moved. */
export function shifted(items: BoardItem[], ids: ReadonlySet<string>, dx: number, dy: number): BoardItem[] {
  if (!dx && !dy) return items;
  return items.map((item) =>
    ids.has(item.id) ? moved(item.kind === 'line' ? loosened(item, ids) : item, dx, dy) : item);
}

// ─── Snapping ────────────────────────────────────────────────────────────────

/** A line that shows which items are aligned. */
export interface Guide { x1: number; y1: number; x2: number; y2: number; }

/** The parts of a rectangle that can snap along each axis: start, middle and end, as 0, 0.5 and 1. */
export interface Edges { x: readonly number[]; y: readonly number[]; }
export const ALL_EDGES: Edges = { x: [0, 0.5, 1], y: [0, 0.5, 1] };

type Axis = 'x' | 'y';
const SIZE = { x: 'width', y: 'height' } as const;

/**
 * Goes through the pairs of positions along an axis that can be aligned: each
 * edge of the box with both edges of every other rectangle, and middles with
 * middles.
 */
function eachPair(
  axis: Axis,
  box: Rect,
  others: readonly Rect[],
  edges: Edges,
  visit: (at: number, target: number, other: Rect) => void,
) {
  const positionOf = (rect: Rect, share: number) => rect[axis] + rect[SIZE[axis]] * share;
  for (const share of edges[axis]) {
    const at = positionOf(box, share);
    for (const other of others) {
      for (const part of share === 0.5 ? [0.5] : [0, 1]) visit(at, positionOf(other, part), other);
    }
  }
}

/** The distance to the nearest aligned position on each axis, or 0 where none is within `reach`. */
export function linedUp(
  box: Rect,
  others: readonly Rect[],
  reach: number,
  edges: Edges = ALL_EDGES,
): { dx: number; dy: number } {
  const nearest = (axis: Axis) => {
    let best = Number.POSITIVE_INFINITY;
    eachPair(axis, box, others, edges, (at, target) => {
      if (Math.abs(target - at) < Math.abs(best)) best = target - at;
    });
    return Math.abs(best) <= reach ? best : 0;
  };
  return { dx: nearest('x'), dy: nearest('y') };
}

/** The guides for everything the box is aligned with where it is. */
export function guidesOf(box: Rect, others: readonly Rect[], edges: Edges = ALL_EDGES): Guide[] {
  const guides = new Map<string, Guide>();
  for (const axis of ['x', 'y'] as const) {
    const cross = axis === 'x' ? 'y' : 'x';
    const endOf = (rect: Rect) => rect[cross] + rect[SIZE[cross]];
    eachPair(axis, box, others, edges, (at, target, other) => {
      if (Math.abs(target - at) > 0.01) return;
      // Items aligned at the same position share one guide.
      const key = axis + at.toFixed(2);
      const guide = guides.get(key);
      const low = Math.min(box[cross], other[cross], guide?.[`${cross}1`] ?? Number.POSITIVE_INFINITY);
      const high = Math.max(endOf(box), endOf(other), guide?.[`${cross}2`] ?? Number.NEGATIVE_INFINITY);
      guides.set(key, axis === 'x' ? { x1: at, y1: low, x2: at, y2: high } : { x1: low, y1: at, x2: high, y2: at });
    });
  }
  return [...guides.values()];
}
