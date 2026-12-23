// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The colours of Settings. They come from the theme, and both its sides are
 * handed to the style sheets: which of them shows is up to the page's colour
 * scheme, which the browser sets from the mode.
 */

// The values here replace some of these, so they have to come later.
import 'chrome://resources/cr_elements/cr_shared_vars.css.js';
import '../settings_vars.css.js';

import type {ThemeName} from '../theme.js';
import {parseName} from '../theme.js';

export interface Side {
  /** The colour of the window. */
  window: string;
  /** For text and controls on a card, where it has to be easy to read. */
  accent: string;
  /** What fills the window, if it is more than its colour. */
  scene?: string;
}

const WINTER_LIGHT = 'linear-gradient(#90b2d2, #a6c2dc 45%, #bdcee1 72%, #e4c9c5)';
const WINTER_DARK = 'linear-gradient(#0a1221, #13213c 45%, #2a2c4e 72%, #624260)';

const LIGHT: Record<ThemeName, Side> = {
  neutral: {window: '#eceef2', accent: '#50648f'},
  blue: {window: '#cde3fa', accent: '#2866b0'},
  teal: {window: '#c4eae6', accent: '#14706a'},
  green: {window: '#d0ebcf', accent: '#2f7236'},
  orange: {window: '#fbdfc7', accent: '#a04e14'},
  pink: {window: '#fbd6e3', accent: '#b03565'},
  purple: {window: '#e2dafb', accent: '#6c4bc0'},
  winter: {window: '#a6c2dc', accent: '#275f8a', scene: WINTER_LIGHT},
};

const DARK: Record<ThemeName, Side> = {
  neutral: {window: '#17181b', accent: '#b0c5ef'},
  blue: {window: '#132241', accent: '#93b8f7'},
  teal: {window: '#09292d', accent: '#71cbc6'},
  green: {window: '#122a1a', accent: '#86d09b'},
  orange: {window: '#381e0d', accent: '#f1b072'},
  pink: {window: '#3c1429', accent: '#f2a3c2'},
  purple: {window: '#261a47', accent: '#c0abf5'},
  winter: {window: '#13213c', accent: '#9cc3ea', scene: WINTER_DARK},
};

export function sidesOf(theme: ThemeName): {light: Side, dark: Side} {
  return {light: LIGHT[theme], dark: DARK[theme]};
}

// Reads as one light-dark() pair per value. The names on the right are what
// Chromium's own elements take their colours and sizes from.
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
@property --yozora-line {
  syntax: '<color>';
  inherits: true;
  initial-value: transparent;
}

html {
  --yozora-spring: linear(0, .058, .189, .344, .497, .632, .743, .83, .895,
      .941, .971, .991, 1.002, 1.008, 1.011, 1.011, 1.01, 1.008, 1.006, 1.005, 1);
  --yozora-ease: cubic-bezier(.25, 1, .5, 1);
  --yozora-pop: cubic-bezier(.3, 1.5, .5, 1);
  --yozora-ground: light-dark(var(--yozora-light-ground), var(--yozora-dark-ground));
  --yozora-accent: light-dark(var(--yozora-light-accent), var(--yozora-dark-accent));
  --yozora-accent-tint: light-dark(
      color-mix(in srgb, var(--yozora-light-accent) 9%, transparent),
      color-mix(in srgb, var(--yozora-dark-accent) 17%, transparent));
  --yozora-on-accent: light-dark(#fff, #17181b);
  --yozora-card: light-dark(#fff, rgb(255 255 255 / .055));
  --yozora-lift:
      0 1px 2px light-dark(rgb(20 24 40 / .05), transparent),
      0 6px 20px -8px light-dark(rgb(20 24 40 / .09), transparent),
      inset 0 1px light-dark(transparent, rgb(255 255 255 / .05));
  --yozora-line: light-dark(rgb(20 24 40 / .08), rgb(255 255 255 / .1));
  --yozora-hover: light-dark(rgb(30 40 70 / .045), rgb(255 255 255 / .055));
  --yozora-fill: light-dark(rgb(30 40 70 / .065), rgb(255 255 255 / .09));
  --yozora-off: light-dark(#7e838d, #8d929c);
  --yozora-thumb: light-dark(#fff, rgb(255 255 255 / .16));
  --yozora-edge: light-dark(rgb(0 0 0 / .14), rgb(255 255 255 / .2));
  --yozora-warning: light-dark(#8f5b00, #f5c469);
  --yozora-warning-fill: light-dark(#fdf0d0, rgb(245 190 80 / .13));
  --yozora-warning-edge: light-dark(rgb(143 91 0 / .2), rgb(245 190 80 / .28));

  --cr-primary-text-color: light-dark(#1c1d21, #e7e8eb);
  --cr-secondary-text-color: light-dark(#5b5f68, #abafb8);
  --cr-title-text-color: var(--cr-primary-text-color);
  --cr-link-color: var(--yozora-accent);
  --cr-checked-color: var(--yozora-accent);
  --cr-focus-outline-color: var(--yozora-accent);
  --cr-hover-background-color: var(--yozora-hover);
  --cr-active-background-color: var(--yozora-hover);
  --cr-card-background-color: var(--yozora-card);
  --cr-card-border-radius: 18px;
  --cr-card-shadow: var(--yozora-lift);
  --cr-separator-color: var(--yozora-line);
  --cr-separator-line: 1px solid var(--yozora-line);
  --cr-section-min-height: 52px;
  --cr-section-two-line-min-height: 52px;
  --cr-section-vertical-padding: 9px;
  --cr-section-vertical-margin: 0px;
  --cr-centered-card-max-width: 700px;
  --cr-centered-card-width-percentage: 1;
  --cr-fallback-color-primary: var(--yozora-accent);
  --cr-fallback-color-on-primary: var(--yozora-on-accent);
  --cr-button-height: 32px;
  --settings-error-color: light-dark(#b3261e, #ffb0a3);

  background: var(--yozora-ground);
  color: var(--cr-primary-text-color);
}

/* The new look opens from the control that was pressed. */
::view-transition-old(root) {
  animation: none;
}

::view-transition-new(root) {
  animation: yozora-reveal .6s cubic-bezier(.4, 0, .2, 1);
}

@keyframes yozora-reveal {
  from {
    clip-path: circle(0 at var(--yozora-x) var(--yozora-y));
  }

  to {
    clip-path: circle(var(--yozora-reach) at var(--yozora-x) var(--yozora-y));
  }
}

@media (prefers-reduced-motion: reduce) {
  ::view-transition-new(root) {
    animation: none;
  }
}
`);
document.adoptedStyleSheets.push(sheet);

const root = document.documentElement.style;
const REMEMBERED = 'yozora-theme';

/** Puts the page in the colours of a theme, by its stored name. */
export function wear(name: string) {
  const {theme} = parseName(name);
  const {light, dark} = sidesOf(theme);
  const plain = theme === 'neutral';
  root.setProperty('--yozora-light-accent', light.accent);
  root.setProperty('--yozora-dark-accent', dark.accent);
  root.setProperty('--yozora-light-ground',
                   plain ? '#f4f5f8' : `color-mix(in srgb, ${light.window} 34%, #f8f8fa)`);
  root.setProperty('--yozora-dark-ground',
                   plain ? '#1b1c1f' : `color-mix(in srgb, ${dark.window} 45%, #17181b)`);
  // The browser answers a moment after the page is drawn. Until then it has
  // the colours it had last time.
  localStorage.setItem(REMEMBERED, name);
}

wear(localStorage.getItem(REMEMBERED) ?? '');

export const stillness = matchMedia('(prefers-reduced-motion: reduce)');

/** Shows what `change` does to the page as a circle that grows from `origin`. */
export async function reveal(origin: Element, change: () => Promise<void>) {
  if (stillness.matches || document.hidden) return change();
  const box = origin.getBoundingClientRect();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  root.setProperty('--yozora-x', x + 'px');
  root.setProperty('--yozora-y', y + 'px');
  root.setProperty('--yozora-reach', Math.hypot(
      Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px');
  const transition = document.startViewTransition(change);
  // One that is skipped, as when the next begins, has still made its change.
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
  await transition.updateCallbackDone;
}
