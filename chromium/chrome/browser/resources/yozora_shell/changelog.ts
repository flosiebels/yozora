// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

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
  // One short line for each change, without a description.
  changes: string[];
}

export const RELEASES: Release[] = [
  {
    version: '0.2.3',
    date: '',
    changes: [
      'Settings with a new look',
      'Every theme comes in light and dark, or follows your Mac',
      'Winter theme with falling snow, from December to February',
      'Choose Yozora’s language in Settings',
      'Yozora’s own pages in the command bar',
      'Sidebar on the left or right',
      'Your whole Downloads folder in the sidebar, and on a page of its own',
      'Fixed: window buttons did not move with the sidebar',
    ],
  },
  {
    version: '0.2.2',
    date: '2026-12-23',
    changes: [
      'Themes for the whole browser',
      'All settings on one page',
      'Updates in the sidebar',
      'Experimental: Spatial Audio for AirPods',
      'What’s New after every update',
      'Fixed: sidebar stayed hidden after full screen',
      'Fixed: accented letters got lost while typing',
      'Fixed: typing went to the wrong bar',
      'No more notice about restored tabs',
    ],
  },
  {
    version: '0.2.1',
    date: '2026-12-22',
    changes: [
      'Fixed: extensions from the Chrome Web Store did not install',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-22',
    changes: [
      'Sidebar and tabs rebuilt as part of the browser',
      'Chromium 159',
    ],
  },
  {
    version: '0.1.2',
    date: '2026-11-19',
    changes: [
      'Extensions in the address field',
      'Connection and permissions behind the lock',
      'Passkeys with Touch ID',
      'Tabs in private windows',
      'Window buttons and address field in Little Windows',
      'Windows move by the top of the page',
      'Fixed: private windows flickered when opening',
      'Fixed: settings jumped when choosing an app icon',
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
      'The first Yozora',
      'Spaces, pinned tabs and favorites',
      'One bar for addresses, searches and commands',
      'Peek and split view',
      'Little Windows',
      'Whiteboards',
      'Reader View and Picture in Picture',
      'Archive for unused tabs',
      'uBlock Origin built in',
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
