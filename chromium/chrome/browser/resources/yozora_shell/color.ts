// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Colour math for themes. Pure functions on `[r, g, b]` triples in 0–255.
 */

export type Rgb = readonly [number, number, number];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function parseHex(hex: string): Rgb {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : value;
  const number = Number.parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(number)) return [0, 0, 0];
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

export function toHex([r, g, b]: Rgb): string {
  const part = (channel: number) =>
    Math.round(Math.min(255, Math.max(0, channel)))
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function toCss(rgb: Rgb, alpha = 1): string {
  const [r, g, b] = rgb.map(Math.round);
  return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${+alpha.toFixed(3)})`;
}

/** Linear mix in plain sRGB: `amount` of `a`, the rest `b`. */
export function blend(a: Rgb, b: Rgb, amount: number): Rgb {
  return [
    a[0] * amount + b[0] * (1 - amount),
    a[1] * amount + b[1] * (1 - amount),
    a[2] * amount + b[2] * (1 - amount),
  ];
}

// ─── HSL ─────────────────────────────────────────────────────────────────────

/** Hue in degrees, saturation and lightness in 0–1. */
export function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return [0, 0, lightness];

  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue: number;
  if (max === red) hue = ((green - blue) / delta) % 6;
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  return [(hue * 60 + 360) % 360, saturation, lightness];
}

export function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const segment = (((hue % 360) + 360) % 360) / 60;
  const second = chroma * (1 - Math.abs((segment % 2) - 1));
  const match = lightness - chroma / 2;
  const [r, g, b] =
    segment < 1
      ? [chroma, second, 0]
      : segment < 2
        ? [second, chroma, 0]
        : segment < 3
          ? [0, chroma, second]
          : segment < 4
            ? [0, second, chroma]
            : segment < 5
              ? [second, 0, chroma]
              : [chroma, 0, second];
  return [(r + match) * 255, (g + match) * 255, (b + match) * 255];
}

// ─── Perceptual mixing ───────────────────────────────────────────────────────

const toLinear = (channel: number) => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (value: number) => {
  const clamped = clamp01(value);
  return (clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055) * 255;
};

type Lab = [number, number, number];

function toOklab(rgb: Rgb): Lab {
  const r = toLinear(rgb[0]);
  const g = toLinear(rgb[1]);
  const b = toLinear(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([lightness, a, b]: Lab): Rgb {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/**
 * Mixes two colours in OKLab, where equal steps look equal. Gradients mixed
 * this way pass through clean intermediate colours instead of the muddy grey
 * that plain RGB interpolation produces between, say, blue and orange.
 *
 * Returns the mix by the amount of `to` in it: for the many pixels of a
 * gradient the two are converted once.
 */
export function mixOklab(from: Rgb, to: Rgb): (amount: number) => Rgb {
  const a = toOklab(from);
  const b = toOklab(to);
  const step: Lab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return (amount) => {
    const t = clamp01(amount);
    return fromOklab([a[0] + step[0] * t, a[1] + step[1] * t, a[2] + step[2] * t]);
  };
}

/**
 * Mixes `to` into other colours in linear light, the physically correct way to
 * layer one colour over another.
 */
export function mixLinear(to: Rgb): (from: Rgb, amount: number) => Rgb {
  const over = [toLinear(to[0]), toLinear(to[1]), toLinear(to[2])] as const;
  return (from, amount) => {
    const t = clamp01(amount);
    const channel = (index: 0 | 1 | 2) => {
      const under = toLinear(from[index]);
      return fromLinear(under + (over[index] - under) * t);
    };
    return [channel(0), channel(1), channel(2)];
  };
}

// ─── Contrast ────────────────────────────────────────────────────────────────

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(rgb: Rgb): number {
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

/** WCAG contrast ratio, 1 (none) to 21 (black on white). */
export function contrast(a: Rgb, b: Rgb): number {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
