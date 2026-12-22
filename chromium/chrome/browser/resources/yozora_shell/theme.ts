// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Turns a space's theme (a few colours, an intensity, a grain amount) into the
 * handful of values the whole UI is drawn from. The approach follows Zen's
 * theme engine: the colours tint the window, and the text colour, accent colour
 * and light/dark scheme are all derived from them so any choice stays legible.
 */

import type {Rgb} from './color.js';
import {
  blend,
  contrast,
  hslToRgb,
  mixLinear,
  mixOklab,
  parseHex,
  rgbToHsl,
  toCss,
} from './color.js';
export interface SpaceTheme {colors: string[]; opacity: number; grain: number;}

export interface ThemeContext {
  /** The OS (or the appearance setting) asks for dark UI. */
  systemDark: boolean;
  /** The window has a native blurred backdrop the colour can sit on (macOS). */
  translucent: boolean;
  /** System accent colour as `#rrggbb`, used when the theme has no colour of its own. */
  accent: string | null;
}

/** Everything needed to draw a multi-colour background. */
export interface GradientSpec {
  colors: Rgb[];
  /** How much of each colour survives being mixed over the underlay. */
  layerAlpha: number;
  /** Opacity of the finished layer over the window's backdrop. */
  windowAlpha: number;
  underlay: Rgb;
}

export interface ResolvedTheme {
  /** Whether the chrome should use light-on-dark or dark-on-light. */
  scheme: 'light' | 'dark';
  /** Window background as a CSS colour. With a gradient, this is its first colour. */
  background: string;
  /** Present when the theme has two or more colours. */
  gradient: GradientSpec | null;
  /** Sidebar text colour. */
  text: string;
  /** Accent colour: selection, focus rings, primary buttons. */
  primary: string;
  /** Opacity of the grain texture, 0–1. */
  grain: number;
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const DARK_UNDERLAY: Rgb = [19, 19, 19];
const MAX_COLORS = 3;
const DEFAULT_ACCENT = '#6b7fd7';

export const THEME_OPACITY = { min: 0.3, max: 0.8, default: 0.5 } as const;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Whether light text reads better than dark text on this colour.
 *
 * Compares the contrast each would have. On a translucent window dark text is
 * handicapped a little (`bias`): the backdrop showing through tends to darken
 * things, so mid-tone colours should tip towards a dark scheme.
 */
export function prefersDarkScheme(color: Rgb, translucent: boolean): boolean {
  const bias = translucent ? 0.3 : 0;
  const lightText = blend(blend(color, WHITE, 0.12), color, 0.9);
  const darkText = blend(blend(color, BLACK, 0.12), color, 0.9 - bias);
  return contrast(color, lightText) > contrast(color, darkText);
}

/**
 * The accent colour to use for controls on top of a theme colour.
 *
 * On dark UI the colour is vivid enough as it is. On light UI it is saturated
 * and pulled toward a set lightness so it stands out against pale surfaces;
 * a light theme on a dark system (a pale colour, chosen at night) is pulled
 * less far down, since what surrounds the window is dark.
 */
function accentFor(color: Rgb, dark: boolean, systemDark: boolean): Rgb {
  const [red, green, blue] = color;
  // Greys stay grey.
  if (dark || (red === green && green === blue)) return color;
  const [hue, saturation, lightness] = rgbToHsl(color);
  const target = systemDark ? 0.62 : 0.42;
  return hslToRgb(hue, Math.min(1, saturation + 0.3), lightness * 0.4 + target * 0.6);
}

/** What the toolbar is made of before any colour: Zen's base greys. */
const DARK_BASE: Rgb = [23, 23, 26];
const LIGHT_BASE: Rgb = [240, 240, 244];

/**
 * The colour a space without a theme takes its tints from: the system accent,
 * drawn most of the way to the toolbar's own grey so that an untinted sidebar
 * reads as neutral, and on dark UI darkened further.
 */
function neutralAccent(accent: Rgb, dark: boolean): Rgb {
  // Rounded at each step, as Zen does, so the results agree to the last digit.
  const whole = (color: Rgb): Rgb => [
    Math.round(color[0]),
    Math.round(color[1]),
    Math.round(color[2]),
  ];
  const softened = whole(blend(accent, dark ? DARK_BASE : LIGHT_BASE, dark ? 0.8 : 0.5));
  return dark ? whole(blend(softened, BLACK, 0.4)) : softened;
}

export function resolveTheme(theme: SpaceTheme, context: ThemeContext): ResolvedTheme {
  const colors = theme.colors.slice(0, MAX_COLORS).map(parseHex);
  const grain = clamp01(theme.grain) * 0.7;
  const dominant = colors[0];

  if (!dominant) {
    const dark = context.systemDark;
    const background = context.translucent
      ? dark
        ? 'rgb(0 0 0 / 0.4)'
        : 'transparent'
      : dark
        ? '#131313'
        : '#e9e9e9';
    const neutral = neutralAccent(parseHex(context.accent ?? DEFAULT_ACCENT), dark);
    return {
      scheme: dark ? 'dark' : 'light',
      background,
      gradient: null,
      text: toCss(blend(neutral, dark ? WHITE : BLACK, 0.12), 0.9),
      primary: toCss(accentFor(neutral, dark, context.systemDark)),
      grain,
    };
  }

  // The slider's usable range maps to 0–1, then eases in (squared) so the low
  // end of the slider stays subtle.
  const range = THEME_OPACITY.max - THEME_OPACITY.min;
  const intensity = clamp01((theme.opacity - THEME_OPACITY.min) / range) ** 2;

  const dark = prefersDarkScheme(dominant, context.translucent);
  const underlay = dark ? DARK_UNDERLAY : WHITE;
  const layerAlpha = context.translucent ? 0.85 + 0.03 * intensity : 0.2 + 0.68 * intensity;
  let windowAlpha = context.translucent ? 0.35 + 0.65 * intensity : 1;
  // The native backdrop follows the OS appearance. If this theme goes the
  // other way (a dark colour on a light system), let less of it through.
  if (context.translucent && dark !== context.systemDark) windowAlpha = Math.max(windowAlpha, 0.86);

  const spec: GradientSpec = { colors, layerAlpha, windowAlpha, underlay };
  const [r, g, b] = gradientOf(spec)(0, 0);

  return {
    scheme: dark ? 'dark' : 'light',
    background: toCss([r, g, b], windowAlpha),
    gradient: colors.length > 1 ? spec : null,
    text: toCss(blend(dominant, dark ? WHITE : BLACK, 0.12), 0.9),
    primary: toCss(accentFor(dominant, dark, context.systemDark)),
    grain,
  };
}

// ─── Gradient ────────────────────────────────────────────────────────────────

/** The gradient runs along a shallow diagonal, from top-left to bottom-right. */
const DIAGONAL = { dx: 1, dy: 0.625, ax: 0, ay: 0.1875 };
/** The second colour is fully reached this far along the diagonal. */
const SECOND_COLOR_END = 0.75;
/** A third colour washes in from the top, reaching this strength at the bottom. */
const THIRD_COLOR_MAX = 0.9;

/**
 * The background colour at a point, with `u` and `v` running 0–1 across and
 * down the window. Returned without alpha; the layer's alpha is uniform.
 */
export function gradientOf(spec: GradientSpec): (u: number, v: number) => Rgb {
  const [first, second, third] = spec.colors;
  if (!first) return () => spec.underlay;

  const { dx, dy, ax, ay } = DIAGONAL;
  const across = second && mixOklab(first, second);
  const over = third && mixLinear(third);
  return (u, v) => {
    let color: Rgb = first;
    if (across) {
      const along = clamp01(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy));
      color = across(clamp01(along / SECOND_COLOR_END));
    }
    if (over) color = over(color, THIRD_COLOR_MAX * v);
    return blend(color, spec.underlay, spec.layerAlpha);
  };
}

/**
 * Renders the gradient as RGBA pixels. A small image is enough — the gradient
 * has no fine detail and is stretched smoothly over the window.
 */
export function renderGradient(
  spec: GradientSpec,
  width: number,
  height: number,
): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const alpha = Math.round(spec.windowAlpha * 255);
  const colorAt = gradientOf(spec);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colorAt(x / (width - 1 || 1), y / (height - 1 || 1));
      const offset = (y * width + x) * 4;
      pixels[offset] = r;
      pixels[offset + 1] = g;
      pixels[offset + 2] = b;
      pixels[offset + 3] = alpha;
    }
  }
  return pixels;
}

// ─── Presets ─────────────────────────────────────────────────────────────────

export interface ThemePreset {
  name: string;
  theme: SpaceTheme;
}

const preset = (name: string, ...colors: string[]): ThemePreset => ({
  name,
  theme: { colors, opacity: THEME_OPACITY.default, grain: 0 },
});

/** Starting points offered when creating a space. */
export const THEME_PRESETS: ThemePreset[] = [
  preset('Neutral'),
  preset('Dusk', '#7c5cff', '#f472b6'),
  preset('Ocean', '#2563eb', '#2dd4bf'),
  preset('Ember', '#f97316', '#ef4444', '#7c3aed'),
  preset('Moss', '#3f9b6c', '#a3d977'),
  preset('Rose', '#e8527a'),
  preset('Sand', '#d6a35c'),
  preset('Night', '#1e2a4a', '#3b2a5c'),
];

// The gradient has no fine detail, so a tiny image stretched over the window
// is indistinguishable from a full-size one and costs nothing to produce.
const GRADIENT_WIDTH = 96;
const GRADIENT_HEIGHT = 60;
const gradientCache = new Map<string, string>();

/** A data URL of the gradient, for use as a CSS background image. */
export function gradientImage(spec: GradientSpec): string {
  const key = JSON.stringify(spec);
  const cached = gradientCache.get(key);
  if (cached) return cached;

  const url = toDataUrl(
    GRADIENT_WIDTH,
    GRADIENT_HEIGHT,
    renderGradient(spec, GRADIENT_WIDTH, GRADIENT_HEIGHT),
  );
  if (gradientCache.size > 24) gradientCache.clear();
  gradientCache.set(key, url);
  return url;
}

const GRAIN_SIZE = 155;
let grainCache: string | null = null;

/** A tileable film-grain texture. The same every time, so it never shimmers. */
export function grainImage(): string {
  if (grainCache) return grainCache;
  const pixels = new Uint8ClampedArray(GRAIN_SIZE * GRAIN_SIZE * 4);
  // A small deterministic generator (mulberry32) in place of Math.random.
  let seed = 0x9e3779b9;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const value = random() < 0.5 ? 0 : 255;
    pixels[offset] = value;
    pixels[offset + 1] = value;
    pixels[offset + 2] = value;
    pixels[offset + 3] = random() * 46;
  }
  grainCache = toDataUrl(GRAIN_SIZE, GRAIN_SIZE, pixels);
  return grainCache;
}

/**
 * A picture as a data URL, from its RGBA pixels. Written as a bitmap by hand,
 * which is little more than the pixels themselves: a canvas is set up with the
 * GPU even to be read straight back, and a window's first frame waits for it.
 */
export function toDataUrl(width: number, height: number, pixels: Uint8ClampedArray): string {
  const start = 14 + 108;
  const bytes = new Uint8Array(start + pixels.length);
  const header = new DataView(bytes.buffer);
  const write = (offset: number, ...values: number[]) =>
    values.forEach((value, index) => header.setUint32(offset + index * 4, value, true));
  header.setUint16(0, 0x424d); // "BM"
  write(2, bytes.length, 0, start);
  // Rows from the top down (a negative height), one plane of 32-bit pixels,
  // and then which bits of a pixel are its red, green, blue and alpha, and
  // that they are sRGB.
  write(14, 108, width, -height, 1 | (32 << 16), 3, pixels.length, 0, 0, 0, 0);
  write(54, 0xff, 0xff00, 0xff0000, 0xff000000, 0x73524742);
  bytes.set(pixels, start);
  return `data:image/bmp;base64,${(bytes as Uint8Array & {toBase64(): string}).toBase64()}`;
}
