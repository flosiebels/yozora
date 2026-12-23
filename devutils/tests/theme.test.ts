// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {inSeason, MODES, nameOf, parseName, resolveTheme as resolveOn, THEMES} from '../../chromium/chrome/browser/resources/yozora_shell/theme.ts';
import {skyAt} from '../../chromium/chrome/browser/resources/yozora_shell/winter.ts';

type Color = [number, number, number];
/** A day on which every theme can be chosen. */
const DAY = new Date(2026, 11, 24);
const resolveTheme = (name: string, dark: boolean, accent: string) => resolveOn(name, dark, accent, DAY);
const WHITE: Color = [255, 255, 255];
const COLORS = THEMES.filter(theme => theme !== 'neutral');
/** Every name with a fixed side, and those with a colour among them. */
const FIXED = (['light', 'dark'] as const).flatMap(mode => THEMES.map(theme => nameOf(mode, theme)));
const COLORED = FIXED.filter(name => name.includes('-'));

function parse(css: string): {color: Color, alpha: number} {
  const [r = 0, g = 0, b = 0, alpha = 1] = (css.match(/[\d.]+/g) ?? [0, 0, 0, 0]).map(Number);
  return {color: [r, g, b], alpha};
}

/** Paints one colour over another. */
function over(css: string, ground: Color, strength = 1): Color {
  const {color, alpha} = parse(css);
  const mix = (i: 0 | 1 | 2) => color[i] * alpha * strength + ground[i] * (1 - alpha * strength);
  return [mix(0), mix(1), mix(2)];
}

/** The contrast ratio of WCAG 2. */
function contrast(a: Color, b: Color) {
  const luminance = (color: Color) => {
    const [r, g, b] = color.map(value => value / 255 <= 0.04045 ?
        value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4) as Color;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('themes', () => {
  it('has a light and a dark side for every theme', () => {
    assert.equal(THEMES[0], 'neutral');
    assert.equal(THEMES.length, 8);
    assert.deepEqual([...MODES].sort(), ['dark', 'light', 'system']);
    for (const theme of COLORS) {
      const [light, dark] = [resolveTheme('light-' + theme, false, ''), resolveTheme('dark-' + theme, false, '')];
      assert.equal(light.scheme, 'light', theme);
      assert.equal(dark.scheme, 'dark', theme);
      // Neither is the neutral one, which a missing colour would fall back to.
      assert.notDeepEqual(light, resolveTheme('light', false, ''), theme);
      assert.notDeepEqual(dark, resolveTheme('dark', false, ''), theme);
    }
  });

  it('keeps the mode and the theme in one name', () => {
    for (const mode of MODES) {
      for (const theme of THEMES) {
        const name = nameOf(mode, theme);
        assert.deepEqual(parseName(name, DAY), {mode, theme});
        // WorkspaceState::SetTheme takes no longer ones.
        assert.ok(name.length <= 32);
      }
    }
    // Names from before there were modes mean what they did.
    assert.deepEqual(parseName('dark-purple'), {mode: 'dark', theme: 'purple'});
    assert.deepEqual(parseName('system'), {mode: 'system', theme: 'neutral'});
  });

  it('is as light or dark as its name says, whatever the system asks for', () => {
    for (const name of FIXED) {
      for (const dark of [false, true]) {
        assert.equal(resolveTheme(name, dark, '').scheme, name.split('-')[0], name);
      }
    }
  });

  it('shows the side the system asks for in system mode', () => {
    for (const theme of THEMES) {
      const name = nameOf('system', theme);
      assert.deepEqual(resolveTheme(name, true, '#0a84ff'), resolveTheme(nameOf('dark', theme), false, '#0a84ff'));
      assert.deepEqual(resolveTheme(name, false, '#0a84ff'), resolveTheme(nameOf('light', theme), true, '#0a84ff'));
    }
  });

  it('follows the system with a name this version does not know', () => {
    for (const name of ['', 'light-coral', 'system-coral', 'dark-neutral']) {
      assert.deepEqual(resolveTheme(name, true, '#0a84ff'), resolveTheme('dark', false, '#0a84ff'));
      assert.deepEqual(resolveTheme(name, false, '#0a84ff'), resolveTheme('light', true, '#0a84ff'));
    }
  });

  it('takes the accent of the system only without a colour of its own', () => {
    for (const name of [...COLORED, 'private']) {
      assert.deepEqual(resolveTheme(name, false, '#ff0000'), resolveTheme(name, true, '#00ff00'));
    }
    assert.notEqual(resolveTheme('dark', true, '#ff0000').primary,
        resolveTheme('dark', true, '#00ff00').primary);
  });

  it('keeps private windows apart from every other theme', () => {
    const {scheme, background} = resolveTheme('private', false, '');
    assert.equal(scheme, 'dark');
    assert.equal(parse(background).alpha, 1);
    assert.ok(![...THEMES, ...FIXED].includes('private'));
    assert.ok(FIXED.every(name => resolveTheme(name, true, '').background !== background));
  });

  it('is readable over any desktop', () => {
    for (const name of COLORED) {
      const {scheme, background, text, primary} = resolveTheme(name, false, '');
      const accent = parse(primary).color;
      // White labels are put on the accent, on buttons for one.
      assert.ok(contrast(WHITE, accent) >= 4.5, name + ' accent');
      // The blurred desktop behind the window, at its darkest and brightest.
      const desktops: Color[] = scheme === 'dark' ?
          [[0, 0, 0], [90, 90, 90]] : [[190, 190, 190], WHITE];
      for (const desktop of desktops) {
        const ground = over(background, desktop);
        assert.ok(contrast(over(text, ground), ground) >= 7, name + ' text');
        // The strength of --yz-text-muted in common.css.
        assert.ok(contrast(over(text, ground, 0.7), ground) >= 4.5, name + ' muted text');
        assert.ok(contrast(accent, ground) >= 3, name + ' focus ring');
      }
    }
  });

  it('has Winter from December to February only', () => {
    for (let month = 0; month < 12; ++month) {
      const winter = month === 11 || month < 2;
      // The first and the last day of the month.
      for (const day of [new Date(2026, month, 1), new Date(2026, month + 1, 0, 23, 59)]) {
        assert.equal(inSeason('winter', day), winter, String(day));
        assert.ok(THEMES.every(theme => theme === 'winter' || inSeason(theme, day)));
        for (const mode of MODES) {
          assert.deepEqual(parseName(mode + '-winter', day), {mode, theme: winter ? 'winter' : 'neutral'});
        }
        assert.equal(resolveOn('dark-winter', false, '', day).scene, winter ? 'winter' : undefined);
      }
    }
  });

  it('is readable wherever there are words on the winter sky', () => {
    for (const side of ['light', 'dark'] as const) {
      const {text, background} = resolveTheme(side + '-winter', false, '');
      assert.equal(parse(background).alpha, 1);
      for (let y = 0; y <= 1; y += 0.05) {
        for (let x = 0; x <= 1; x += 0.05) {
          // As in common.css: muted text, also on the fill of a field.
          // They are in the sidebar and, without a page, in the middle.
          if (x > 0.4 && y > 0.55) continue;
          const sky = skyAt(side, x, y);
          const field = over(text, sky, side === 'dark' ? 0.15 : 0.08);
          const where = `${side} ${x.toFixed(2)} ${y.toFixed(2)}`;
          assert.ok(contrast(over(text, sky, 0.7), sky) >= 4.5, where);
          if (y < 0.3 && x < 0.3) assert.ok(contrast(over(text, field, 0.7), field) >= 4.5, where + ' field');
        }
      }
    }
  });

  it('has a name in Settings', () => {
    const strings = readFileSync(new URL('../../chromium/chrome/browser/resources/settings/' +
        'yozora/strings.ts', import.meta.url), 'utf8');
    for (const name of [...MODES, ...THEMES]) {
      assert.match(strings, new RegExp(`^    '${name}': text\\('[A-Z][^']+', '[A-Z][^']+'\\),$`, 'm'));
    }
  });
});
