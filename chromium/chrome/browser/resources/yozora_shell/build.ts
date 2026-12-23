// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * How old a build is, and what to say about it.
 *
 * Chromium, which Yozora is built on, fixes security bugs with every
 * release, about every week or two; a browser that stays on one release is
 * not safe on the open web for long. A build made for one Mac does not
 * update itself, and one that does can only get what has been released. So
 * the browser says, by itself and without asking anyone, when it has become
 * old: it knows when it was built.
 */

import {counted, text} from './language.js';

const DAY = 86_400_000;

/** From this many days on, a build says that a newer one is likely out. */
export const BUILD_AGES_AFTER_DAYS = 28;
/** From this many days on, it says that it should no longer be used on the web. */
export const BUILD_IS_OLD_AFTER_DAYS = 56;

/** How old a build is, in whole days; 0 for a time that is not known, or yet to come. */
export function buildAgeDays(builtAt: number | null, now: number): number {
  if (builtAt === null || !Number.isFinite(builtAt) || builtAt <= 0 || builtAt > now) return 0;
  return Math.floor((now - builtAt) / DAY);
}

export interface BuildNote {
  /** `aging`: a newer build is likely out. `old`: this one should be replaced. */
  level: 'aging' | 'old';
  /** One line, for the sidebar. */
  short: string;
  /** What it means and what to do, for the settings. */
  long: string;
}

/** What a build of this age says of itself, or nothing while it is new enough. */
export function buildNote(days: number): BuildNote | null {
  if (days < BUILD_AGES_AFTER_DAYS) return null;
  const short = days < 84 ?
      counted(Math.floor(days / 7), 'This build is {count} week old', 'This build is {count} weeks old') :
      counted(Math.floor(days / 30), 'This build is {count} month old', 'This build is {count} months old');
  return days < BUILD_IS_OLD_AFTER_DAYS ? {
    level: 'aging',
    short,
    long: text('{age}. Chromium has very likely fixed security bugs since: get a newer build of Yozora where you got this one.', {age: short}),
  } : {
    level: 'old',
    short,
    long: text('{age}. It has none of the security fixes Chromium has made since, and should not be used on the open web any more: get a newer build of Yozora where you got this one.', {age: short}),
  };
}
