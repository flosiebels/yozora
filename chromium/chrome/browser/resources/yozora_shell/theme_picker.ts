// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The maths behind the theme editor's colour pad.
 *
 * The pad is a disc. A point's angle is its hue; its distance from the centre
 * is its lightness (dark in the middle, pale at the rim). The user drags one
 * dot; a "harmony" places up to two more at fixed angles from it on the same
 * ring, so the colours always belong together.
 */

import { hslToRgb, parseHex, rgbToHsl, toHex } from './color.js';

/** A point on the pad: the centre is (0, 0) and the rim is at distance 1. */
export interface PadPoint {
  x: number;
  y: number;
}

export interface Harmony {
  id: string;
  name: string;
  /** Angles, in degrees from the main dot, of the additional colours. */
  offsets: number[];
}

/** Colour schemes on offer, by how many colours they produce. */
export const HARMONIES: Harmony[] = [
  { id: 'single', name: 'Single colour', offsets: [] },
  { id: 'complementary', name: 'Complementary', offsets: [180] },
  { id: 'neighbour', name: 'Neighbouring', offsets: [310] },
  { id: 'analogous', name: 'Analogous', offsets: [50, 310] },
  { id: 'split', name: 'Split complementary', offsets: [150, 210] },
  { id: 'triadic', name: 'Triadic', offsets: [120, 240] },
];

const SINGLE = HARMONIES[0] as Harmony;

export function harmonyById(id: string): Harmony {
  return HARMONIES.find((harmony) => harmony.id === id) ?? SINGLE;
}

/** Keeps a point on the disc. */
export function clampToPad(point: PadPoint): PadPoint {
  const distance = Math.hypot(point.x, point.y);
  if (distance <= 1) return point;
  return { x: point.x / distance, y: point.y / distance };
}

/** The colour at a point on the pad, as `#rrggbb`. */
export function colorAt(point: PadPoint): string {
  const { x, y } = clampToPad(point);
  const distance = Math.hypot(x, y);
  const hue = (Math.atan2(y, x) * 180) / Math.PI;
  // Always vivid: saturation only eases from 90% to 100% towards the rim.
  return toHex(hslToRgb(hue, 0.9 + distance * 0.1, distance));
}

/** Where on the pad a colour sits; the inverse of `colorAt` for colours it produced. */
export function pointOf(hex: string): PadPoint {
  const [hue, , lightness] = rgbToHsl(parseHex(hex));
  const angle = (hue * Math.PI) / 180;
  return { x: Math.cos(angle) * lightness, y: Math.sin(angle) * lightness };
}

function rotate(point: PadPoint, degrees: number): PadPoint {
  const angle = (degrees * Math.PI) / 180;
  return {
    x: point.x * Math.cos(angle) - point.y * Math.sin(angle),
    y: point.x * Math.sin(angle) + point.y * Math.cos(angle),
  };
}

/** Every dot of a harmony: the main one first, then the ones it implies. */
export function harmonyPoints(main: PadPoint, harmony: Harmony): PadPoint[] {
  return [main, ...harmony.offsets.map((offset) => rotate(main, offset))];
}

/** The theme colours for a main dot and a harmony. */
export function harmonyColors(main: PadPoint, harmony: Harmony): string[] {
  return harmonyPoints(main, harmony).map(colorAt);
}

/**
 * Works out which harmony a stored set of colours was made with, by comparing
 * the angles between them to the known schemes. Colours that match none (they
 * were typed in, or came from an older version) get the first scheme of the
 * right size.
 */
export function detectHarmony(colors: readonly string[]): Harmony {
  const candidates = HARMONIES.filter((harmony) => harmony.offsets.length === colors.length - 1);
  const fallback = candidates[0] ?? SINGLE;
  const [main, ...others] = colors;
  if (!main || others.length === 0) return fallback;

  const angleOf = (hex: string) => rgbToHsl(parseHex(hex))[0];
  const base = angleOf(main);
  const actual = others.map((hex) => (angleOf(hex) - base + 360) % 360);
  const distance = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

  let best = fallback;
  let bestError = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const error = candidate.offsets.reduce(
      (sum, offset, index) => sum + distance(offset, actual[index] ?? 0),
      0,
    );
    if (error < bestError) {
      best = candidate;
      bestError = error;
    }
  }
  return best;
}

/** The next scheme with the same number of colours, wrapping round. */
export function nextHarmony(current: Harmony): Harmony {
  const peers = HARMONIES.filter((harmony) => harmony.offsets.length === current.offsets.length);
  const index = peers.findIndex((harmony) => harmony.id === current.id);
  return peers[(index + 1) % peers.length] ?? current;
}

/** The first scheme with one colour more (or fewer); `null` at either end. */
export function resizeHarmony(current: Harmony, change: 1 | -1): Harmony | null {
  const size = current.offsets.length + change;
  return HARMONIES.find((harmony) => harmony.offsets.length === size) ?? null;
}
