// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The themes the browser comes with. Each has a light and a dark side, and the
 * mode decides which of them is shown. Settings stores both in one name, and
 * all of Yozora's own UI is drawn from the few values it stands for.
 *
 * A name is the mode, `light`, `dark` or `system`, then the theme: `dark-blue`.
 * The neutral theme goes by the mode alone. The browser looks at the mode only
 * when it sets that of web pages, menus and dialogs, and has no list of its own.
 */

import type {Rgb} from './color.js';
import {blend, hslToRgb, parseHex, rgbToHsl, toCss} from './color.js';

export interface Theme {
  /** Whether the chrome should use light-on-dark or dark-on-light. */
  scheme: 'light' | 'dark';
  /** Window background as a CSS colour. The window's blurred backdrop is behind it. */
  background: string;
  /** Sidebar text colour. */
  text: string;
  /** Accent colour: selection, focus rings, primary buttons. */
  primary: string;
  /** What moves in the window, in front of `background`, if anything does. */
  scene?: 'winter';
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** Text is nearly black or white, with a hint of the accent in it. */
const textFor = (primary: Rgb, dark: boolean) =>
  toCss(blend(primary, dark ? WHITE : BLACK, 0.12), 0.9);

// ─── With a colour ───────────────────────────────────────────────────────────

/** How much of the window a colour covers. The rest is the blurred backdrop. */
const COVER = 0.86;

function colored(
  scheme: Theme['scheme'], background: string, primary: string, cover = COVER): Theme {
  return {
    scheme,
    background: toCss(parseHex(background), cover),
    text: textFor(parseHex(primary), scheme === 'dark'),
    primary: toCss(parseHex(primary)),
  };
}

const COLORED: ReadonlyMap<string, Theme> = new Map([
  ['light-blue', colored('light', '#cde3fa', '#2b6cb8')],
  ['light-teal', colored('light', '#c4eae6', '#14756f')],
  ['light-green', colored('light', '#d0ebcf', '#33783a')],
  ['light-orange', colored('light', '#fbdfc7', '#b1581a')],
  ['light-pink', colored('light', '#fbd6e3', '#b83a6d')],
  ['light-purple', colored('light', '#e2dafb', '#6c4bc0')],
  ['dark-blue', colored('dark', '#132241', '#4573c6')],
  ['dark-teal', colored('dark', '#09292d', '#06837f')],
  ['dark-green', colored('dark', '#122a1a', '#298646')],
  ['dark-orange', colored('dark', '#381e0d', '#b35f01')],
  ['dark-pink', colored('dark', '#3c1429', '#b9517e')],
  ['dark-purple', colored('dark', '#261a47', '#8163c9')],
  // The colours in the middle of the sky that winter.ts paints. By day the text
  // is at full strength, to stand out from a sky this deep.
  ['light-winter', {...colored('light', '#a6c2dc', '#275f8a', 1), text: 'rgb(6 13 19)', scene: 'winter'}],
  ['dark-winter', {...colored('dark', '#13213c', '#4478ad', 1), scene: 'winter'}],
]);

/** Every private window looks like this, so that it is never taken for another. */
const PRIVATE = colored('dark', '#17151b', '#17151c', 1);

// ─── Without a colour ────────────────────────────────────────────────────────

const DEFAULT_ACCENT = '#6b7fd7';

/** What the toolbar is made of before any colour: Zen's base greys. */
const DARK_BASE: Rgb = [23, 23, 26];
const LIGHT_BASE: Rgb = [240, 240, 244];

/**
 * The colour a theme without one takes its tints from: the system accent,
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

/** Saturated and darkened, so that it stands out against pale surfaces. */
function strengthened(color: Rgb): Rgb {
  const [red, green, blue] = color;
  // Greys stay grey.
  if (red === green && green === blue) return color;
  const [hue, saturation, lightness] = rgbToHsl(color);
  return hslToRgb(hue, Math.min(1, saturation + 0.3), lightness * 0.4 + 0.42 * 0.6);
}

function neutral(dark: boolean, accent: string): Theme {
  const tint = neutralAccent(parseHex(accent || DEFAULT_ACCENT), dark);
  return {
    scheme: dark ? 'dark' : 'light',
    background: dark ? 'rgb(0 0 0 / 0.4)' : 'transparent',
    text: textFor(tint, dark),
    primary: toCss(dark ? tint : strengthened(tint)),
  };
}

// ─────────────────────────────────────────────────────────────────────────────

/** The modes and themes to choose from, in the order Settings shows them. */
export const MODES = ['light', 'dark', 'system'] as const;
export const THEMES = ['neutral', 'blue', 'teal', 'green', 'orange', 'pink', 'purple',
  'winter'] as const;
export type Mode = typeof MODES[number];
export type ThemeName = typeof THEMES[number];

/** The first and the last month of themes that are not there all year, from 1 to 12. */
const SEASONS: Partial<Record<ThemeName, readonly [number, number]>> = {
  winter: [12, 2],
};

/** Whether a theme can be chosen, and is shown, on a day. */
export function inSeason(theme: ThemeName, day = new Date()): boolean {
  const season = SEASONS[theme];
  if (!season) return true;
  const [first, last] = season;
  const month = day.getMonth() + 1;
  return first <= last ? month >= first && month <= last : month >= first || month <= last;
}

/** The name Settings stores for a theme in a mode. */
export function nameOf(mode: Mode, theme: ThemeName): string {
  return theme === 'neutral' ? mode : mode + '-' + theme;
}

/**
 * The mode and theme of a stored name, or the default for one not known here.
 * Out of its season a theme is the neutral one. Its name stays stored, so it
 * comes back with the season.
 */
export function parseName(name: string, day = new Date()): {mode: Mode, theme: ThemeName} {
  for (const mode of MODES) {
    for (const theme of THEMES) {
      if (nameOf(mode, theme) === name) return {mode, theme: inSeason(theme, day) ? theme : 'neutral'};
    }
  }
  return {mode: 'system', theme: 'neutral'};
}

/**
 * What a stored name looks like. `dark` is whether the system asks for dark UI,
 * and `accent` its accent colour as `#rrggbb`, which only the neutral theme
 * uses, if known. A name from a newer version follows the system.
 */
export function resolveTheme(name: string, dark: boolean, accent: string, day = new Date()): Theme {
  if (name === 'private') return PRIVATE;
  const {mode, theme} = parseName(name, day);
  const side = mode === 'system' ? (dark ? 'dark' : 'light') : mode;
  return COLORED.get(nameOf(side, theme)) ?? neutral(side === 'dark', accent);
}

/** Hands a theme to the style sheets, which derive every other colour from it. */
export function applyTheme(name: string, accent: string): Theme {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = resolveTheme(name, dark, accent);
  const style = document.documentElement.style;
  style.colorScheme = theme.scheme;
  style.setProperty('--yz-text', theme.text);
  style.setProperty('--yz-primary', theme.primary);
  return theme;
}
