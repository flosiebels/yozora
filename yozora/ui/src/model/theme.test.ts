import { describe, expect, it } from 'vitest';
import { parseHex } from './color';
import {
  gradientPixel,
  prefersDarkScheme,
  renderGradient,
  resolveTheme,
  THEME_PRESETS,
  type ThemeContext,
} from './theme';

const mac: ThemeContext = { systemDark: false, translucent: true, accent: null };
const theme = (...colors: string[]) => ({ colors, opacity: 0.5, grain: 0 });

describe('prefersDarkScheme', () => {
  it('uses light text on dark colours and dark text on light ones', () => {
    expect(prefersDarkScheme(parseHex('#1e2a4a'), true)).toBe(true);
    expect(prefersDarkScheme(parseHex('#7c3aed'), true)).toBe(true);
    expect(prefersDarkScheme(parseHex('#fde68a'), true)).toBe(false);
    expect(prefersDarkScheme(parseHex('#ffffff'), true)).toBe(false);
    expect(prefersDarkScheme(parseHex('#000000'), true)).toBe(true);
  });

  it('leans dark for mid-tones on translucent windows', () => {
    const midTone = parseHex('#808080');
    expect(prefersDarkScheme(midTone, true)).toBe(true);
    expect(prefersDarkScheme(midTone, false)).toBe(false);
  });
});

describe('resolveTheme', () => {
  it('follows the system when the theme has no colour', () => {
    const light = resolveTheme(theme(), mac);
    expect(light.scheme).toBe('light');
    expect(light.background).toBe('transparent');
    expect(light.gradient).toBeNull();

    const dark = resolveTheme(theme(), { ...mac, systemDark: true });
    expect(dark.scheme).toBe('dark');
    expect(dark.background).toBe('rgb(0 0 0 / 0.4)');
  });

  it('is opaque when the window has no backdrop', () => {
    const resolved = resolveTheme(theme(), { ...mac, translucent: false });
    expect(resolved.background).toBe('#e9e9e9');
    expect(resolveTheme(theme('#e8527a'), { ...mac, translucent: false }).background).toMatch(
      /^rgb\(\d+ \d+ \d+\)$/,
    );
  });

  it('derives the scheme from the colour, not the system', () => {
    expect(resolveTheme(theme('#1e2a4a'), mac).scheme).toBe('dark');
    expect(resolveTheme(theme('#fde68a'), { ...mac, systemDark: true }).scheme).toBe('light');
  });

  it('produces a gradient only for two or more colours', () => {
    expect(resolveTheme(theme('#e8527a'), mac).gradient).toBeNull();
    expect(resolveTheme(theme('#7c5cff', '#f472b6'), mac).gradient?.colors).toHaveLength(2);
    expect(resolveTheme(theme('#111', '#222', '#333', '#444'), mac).gradient?.colors).toHaveLength(
      3,
    );
  });

  it('gets more opaque as the opacity setting rises', () => {
    const alphaOf = (opacity: number) =>
      resolveTheme({ colors: ['#fde68a', '#fca5a5'], opacity, grain: 0 }, mac).gradient
        ?.windowAlpha ?? 0;
    expect(alphaOf(0.3)).toBeCloseTo(0.35);
    expect(alphaOf(0.8)).toBeCloseTo(1);
    expect(alphaOf(0.5)).toBeGreaterThan(alphaOf(0.3));
    expect(alphaOf(0.5)).toBeLessThan(alphaOf(0.8));
  });

  it('covers the backdrop when the scheme disagrees with the system', () => {
    const resolved = resolveTheme(theme('#1e2a4a', '#3b2a5c'), { ...mac, systemDark: false });
    expect(resolved.gradient?.windowAlpha).toBeGreaterThanOrEqual(0.86);
  });

  it('scales grain', () => {
    expect(resolveTheme({ colors: [], opacity: 0.5, grain: 1 }, mac).grain).toBeCloseTo(0.7);
    expect(resolveTheme({ colors: [], opacity: 0.5, grain: 0 }, mac).grain).toBe(0);
  });

  it('resolves every preset', () => {
    for (const preset of THEME_PRESETS) {
      const resolved = resolveTheme(preset.theme, mac);
      expect(resolved.text).toMatch(/^rgb\(/);
      expect(resolved.primary).toMatch(/^rgb\(/);
    }
  });
});

describe('gradient', () => {
  const spec = resolveTheme(theme('#ff0000', '#0000ff'), mac).gradient;
  if (!spec) throw new Error('expected a gradient');

  it('starts at the first colour and ends at the second', () => {
    const start = gradientPixel(spec, 0, 0);
    const end = gradientPixel(spec, 1, 1);
    expect(start[0]).toBeGreaterThan(start[2]);
    expect(end[2]).toBeGreaterThan(end[0]);
  });

  it('renders RGBA pixels with a uniform alpha', () => {
    const pixels = renderGradient(spec, 8, 4);
    expect(pixels).toHaveLength(8 * 4 * 4);
    const alphas = new Set<number>();
    for (let index = 3; index < pixels.length; index += 4) alphas.add(pixels[index] ?? -1);
    expect(alphas.size).toBe(1);
  });
});

/**
 * Values read out of a running Zen (1.24.1b) given the same themes: the
 * colours it set on its own interface. They pin this module to Zen's results,
 * not just to its method.
 */
describe('agrees with Zen', () => {
  const blue = '#007aff';
  const darkMac: ThemeContext = { systemDark: true, translucent: true, accent: blue };
  const lightMac: ThemeContext = { systemDark: false, translucent: true, accent: blue };
  const theme = (colors: string[], opacity = 0.5) => ({ colors, opacity, grain: 0 });

  it('on a space with no colour, in the dark', () => {
    const resolved = resolveTheme(theme([]), darkMac);
    expect(resolved.scheme).toBe('dark');
    expect(resolved.primary).toBe('rgb(2 41 84)');
    expect(resolved.text).toBe('rgb(225 229 234 / 0.9)');
    expect(resolved.background).toBe('rgb(0 0 0 / 0.4)');
  });

  it('on a space with no colour, in the light', () => {
    const resolved = resolveTheme(theme([]), lightMac);
    expect(resolved.scheme).toBe('light');
    expect(resolved.primary).toBe('rgb(22 131 255)');
    expect(resolved.text).toBe('rgb(14 22 30 / 0.9)');
  });

  it('on one colour, at three intensities', () => {
    expect(resolveTheme(theme(['#7c5cff'], 0.5), darkMac)).toMatchObject({
      scheme: 'dark',
      background: 'rgb(109 81 221 / 0.454)',
      primary: 'rgb(124 92 255)',
      text: 'rgb(239 235 255 / 0.9)',
    });
    expect(resolveTheme(theme(['#7c5cff'], 0.8), darkMac).background).toBe('rgb(111 83 227)');
    expect(resolveTheme(theme(['#7c5cff'], 0.3), darkMac).background).toBe(
      'rgb(108 81 220 / 0.35)',
    );
  });

  it('on the accent of a pale theme, which depends on what surrounds the window', () => {
    const pale = theme(['#f5d0a9']);
    expect(resolveTheme(pale, darkMac)).toMatchObject({
      scheme: 'light',
      primary: 'rgb(255 180 100)',
      text: 'rgb(29 25 20 / 0.9)',
    });
    expect(resolveTheme(pale, lightMac).primary).toBe('rgb(255 150 39)');
  });

  it('on the scheme, text and accent of a three-colour theme', () => {
    expect(resolveTheme(theme(['#22c55e', '#0ea5e9', '#a855f7']), darkMac)).toMatchObject({
      scheme: 'light',
      primary: 'rgb(27 255 111)',
      text: 'rgb(4 24 11 / 0.9)',
    });
  });
});
