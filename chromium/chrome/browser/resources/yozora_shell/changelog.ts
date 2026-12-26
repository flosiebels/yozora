// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {text} from './language.js';

// What each version of Yozora brought, for the people who use it. The page
// What’s New lists it, and opens by itself after an update.
//
// The first entry is the version being worked on. A change that people will
// notice goes there, in their words. The entry gets its date when
// yozora/version.txt is raised to it.

export interface Release {
  version: string;
  // The day it came out, as 2026-12-22. Empty until then.
  date: string;
  // One short line for each change, without a description, in English.
  // Each needs its translations.
  changes: string[];
}

export const RELEASES: Release[] = [
  {
    version: '0.2.4',
    date: '',
    changes: [
      text('Library: your downloads, whiteboards, captures and archived tabs in one place'),
      text('A notice when a download is added to the Library'),
      text('Tabs above the page instead of the sidebar, in three layouts'),
      text('Whiteboards: smoother pen'),
      text('Whiteboards: text inside shapes'),
      text('Whiteboards: arrows stay attached to what they point at'),
      text('Whiteboards: things line up while you move them'),
      text('Whiteboards: paste or drop pictures, text and links'),
      text('Fixed: text boxes on whiteboards were far larger than the text'),
      text('Fixed: selected shapes on whiteboards moved only by their outline'),
    ],
  },
  {
    version: '0.2.3',
    date: '2026-12-24',
    changes: [
      text('Settings with a new look'),
      text('Every theme comes in light and dark, or follows your Mac'),
      text('Winter theme with falling snow, from December to February'),
      text('Choose Yozora’s language in Settings'),
      text('Yozora in every language of the browser'),
      text('Yozora’s own pages in the command bar'),
      text('Sidebar on the left or right'),
      text('Your whole Downloads folder in the sidebar, and on a page of its own'),
      text('Fixed: window buttons did not move with the sidebar'),
    ],
  },
  {
    version: '0.2.2',
    date: '2026-12-23',
    changes: [
      text('Themes for the whole browser'),
      text('All settings on one page'),
      text('Updates in the sidebar'),
      text('Experimental: Spatial Audio for AirPods'),
      text('What’s New after every update'),
      text('Fixed: sidebar stayed hidden after full screen'),
      text('Fixed: accented letters got lost while typing'),
      text('Fixed: typing went to the wrong bar'),
      text('No more notice about restored tabs'),
    ],
  },
  {
    version: '0.2.1',
    date: '2026-12-22',
    changes: [
      text('Fixed: extensions from the Chrome Web Store did not install'),
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-22',
    changes: [
      text('Sidebar and tabs rebuilt as part of the browser'),
      'Chromium 159',
    ],
  },
  {
    version: '0.1.2',
    date: '2026-11-19',
    changes: [
      text('Extensions in the address field'),
      text('Connection and permissions behind the lock'),
      text('Passkeys with Touch ID'),
      text('Tabs in private windows'),
      text('Window buttons and address field in Little Windows'),
      text('Windows move by the top of the page'),
      text('Fixed: private windows flickered when opening'),
      text('Fixed: settings jumped when choosing an app icon'),
    ],
  },
  {
    version: '0.1.1',
    date: '2026-11-18',
    changes: [
      'Chromium 157',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-17',
    changes: [
      text('The first Yozora'),
      text('Spaces, pinned tabs and favorites'),
      text('One bar for addresses, searches and commands'),
      text('Peek and split view'),
      text('Little Windows'),
      text('Whiteboards'),
      text('Reader View and Picture in Picture'),
      text('Archive for unused tabs'),
      text('uBlock Origin built in'),
    ],
  },
];

// What there is to tell in a browser of this version, which leaves out what is
// still being worked on. One that was not packaged has no version, and lists
// everything.
export function releasesFor(version: string): Release[] {
  const at = RELEASES.findIndex(release => release.version === version);
  return RELEASES.slice(Math.max(at, 0));
}
