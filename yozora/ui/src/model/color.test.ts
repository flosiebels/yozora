import { describe, expect, it } from 'vitest';
import {
  blend,
  contrast,
  hslToRgb,
  luminance,
  mixLinear,
  mixOklab,
  parseHex,
  type Rgb,
  rgbToHsl,
  toCss,
  toHex,
} from './color';

const rounded = (rgb: Rgb) => rgb.map(Math.round);

describe('hex', () => {
  it('parses and formats', () => {
    expect(parseHex('#ff8000')).toEqual([255, 128, 0]);
    expect(parseHex('f80')).toEqual([255, 136, 0]);
    expect(parseHex('nonsense')).toEqual([0, 0, 0]);
    expect(toHex([255, 128, 0])).toBe('#ff8000');
    expect(toHex([300, -5, 12.4])).toBe('#ff000c');
  });

  it('formats CSS with and without alpha', () => {
    expect(toCss([1, 2, 3])).toBe('rgb(1 2 3)');
    expect(toCss([1, 2, 3], 0.5)).toBe('rgb(1 2 3 / 0.5)');
  });
});

describe('hsl', () => {
  it('round-trips', () => {
    for (const hex of ['#ff0000', '#00ff00', '#0000ff', '#7c5cff', '#e8a87c', '#123456']) {
      const rgb = parseHex(hex);
      expect(toHex(hslToRgb(...rgbToHsl(rgb)))).toBe(hex);
    }
  });

  it('reports greys as unsaturated', () => {
    expect(rgbToHsl([128, 128, 128])[1]).toBe(0);
  });
});

describe('mixing', () => {
  const blue: Rgb = [0, 0, 255];
  const yellow: Rgb = [255, 255, 0];

  it('returns the endpoints at 0 and 1', () => {
    expect(rounded(mixOklab(blue, yellow, 0))).toEqual([0, 0, 255]);
    expect(rounded(mixOklab(blue, yellow, 1))).toEqual([255, 255, 0]);
    expect(rounded(mixLinear(blue, yellow, 0))).toEqual([0, 0, 255]);
    expect(rounded(mixLinear(blue, yellow, 1))).toEqual([255, 255, 0]);
  });

  it('keeps the midpoint of an OKLab mix lively rather than grey', () => {
    const middle = mixOklab(blue, yellow, 0.5);
    const naive = blend(blue, yellow, 0.5);
    // Plain RGB gives a flat grey (128,128,128); OKLab keeps some colour.
    expect(rgbToHsl(naive)[1]).toBeLessThan(0.01);
    expect(rgbToHsl(middle)[1]).toBeGreaterThan(0.2);
  });

  it('clamps the amount', () => {
    expect(rounded(mixOklab(blue, yellow, 2))).toEqual([255, 255, 0]);
  });
});

describe('contrast', () => {
  it('matches the WCAG reference values', () => {
    expect(luminance([255, 255, 255])).toBeCloseTo(1);
    expect(luminance([0, 0, 0])).toBe(0);
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21);
    expect(contrast([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 1);
  });
});
