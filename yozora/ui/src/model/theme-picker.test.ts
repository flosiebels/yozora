import { describe, expect, it } from 'vitest';
import { parseHex, rgbToHsl } from './color';
import {
  clampToPad,
  colorAt,
  detectHarmony,
  HARMONIES,
  harmonyById,
  harmonyColors,
  harmonyPoints,
  nextHarmony,
  pointOf,
  resizeHarmony,
} from './theme-picker';

const hueOf = (hex: string) => rgbToHsl(parseHex(hex))[0];
const lightnessOf = (hex: string) => rgbToHsl(parseHex(hex))[2];

describe('the colour pad', () => {
  it('maps angle to hue', () => {
    expect(hueOf(colorAt({ x: 0.5, y: 0 }))).toBeCloseTo(0, 0);
    expect(hueOf(colorAt({ x: 0, y: 0.5 }))).toBeCloseTo(90, 0);
    expect(hueOf(colorAt({ x: -0.5, y: 0 }))).toBeCloseTo(180, 0);
    expect(hueOf(colorAt({ x: 0, y: -0.5 }))).toBeCloseTo(270, 0);
  });

  it('maps distance from the centre to lightness', () => {
    expect(colorAt({ x: 0, y: 0 })).toBe('#000000');
    expect(lightnessOf(colorAt({ x: 0.3, y: 0 }))).toBeCloseTo(0.3, 1);
    expect(lightnessOf(colorAt({ x: 0.7, y: 0 }))).toBeCloseTo(0.7, 1);
    expect(colorAt({ x: 1, y: 0 })).toBe('#ffffff');
  });

  it('keeps points on the disc', () => {
    const clamped = clampToPad({ x: 3, y: 4 });
    expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(1);
    expect(clampToPad({ x: 0.2, y: 0.1 })).toEqual({ x: 0.2, y: 0.1 });
    expect(colorAt({ x: 30, y: 0 })).toBe('#ffffff');
  });

  it('finds a colour it produced again', () => {
    for (const point of [
      { x: 0.4, y: 0.3 },
      { x: -0.6, y: 0.2 },
      { x: 0.1, y: -0.7 },
    ]) {
      const back = pointOf(colorAt(point));
      expect(back.x).toBeCloseTo(point.x, 1);
      expect(back.y).toBeCloseTo(point.y, 1);
    }
  });
});

describe('harmonies', () => {
  const main = { x: 0.5, y: 0 };

  it("places the extra dots on the same ring at the scheme's angles", () => {
    const [first, second, third] = harmonyPoints(main, harmonyById('triadic'));
    expect(first).toEqual(main);
    for (const point of [second, third]) {
      expect(Math.hypot(point?.x ?? 0, point?.y ?? 0)).toBeCloseTo(0.5);
    }
    const colors = harmonyColors(main, harmonyById('triadic'));
    expect(colors).toHaveLength(3);
    expect(hueOf(colors[1] ?? '')).toBeCloseTo(120, 0);
    expect(hueOf(colors[2] ?? '')).toBeCloseTo(240, 0);
  });

  it('gives one colour for the single scheme', () => {
    expect(harmonyColors(main, harmonyById('single'))).toHaveLength(1);
    expect(harmonyById('nonsense').id).toBe('single');
  });

  it('recognises the scheme a set of colours was made with', () => {
    for (const harmony of HARMONIES) {
      const colors = harmonyColors({ x: 0.3, y: 0.4 }, harmony);
      expect(detectHarmony(colors).id).toBe(harmony.id);
    }
  });

  it('falls back to a scheme of the right size for arbitrary colours', () => {
    expect(detectHarmony([]).id).toBe('single');
    expect(detectHarmony(['#123456']).id).toBe('single');
    expect(detectHarmony(['#7c5cff', '#f472b6']).offsets).toHaveLength(1);
    expect(detectHarmony(['#f97316', '#ef4444', '#7c3aed']).offsets).toHaveLength(2);
  });

  it('cycles through schemes of the same size', () => {
    const analogous = harmonyById('analogous');
    expect(nextHarmony(analogous).id).toBe('split');
    expect(nextHarmony(harmonyById('triadic')).id).toBe('analogous');
    expect(nextHarmony(harmonyById('single')).id).toBe('single');
  });

  it('adds and removes a colour', () => {
    expect(resizeHarmony(harmonyById('single'), 1)?.offsets).toHaveLength(1);
    expect(resizeHarmony(harmonyById('complementary'), 1)?.offsets).toHaveLength(2);
    expect(resizeHarmony(harmonyById('triadic'), 1)).toBeNull();
    expect(resizeHarmony(harmonyById('triadic'), -1)?.offsets).toHaveLength(1);
    expect(resizeHarmony(harmonyById('single'), -1)).toBeNull();
  });
});
