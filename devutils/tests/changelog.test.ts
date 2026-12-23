// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {RELEASES, releasesFor} from '../../chromium/chrome/browser/resources/yozora_shell/changelog.ts';

const current = readFileSync(new URL('../../yozora/version.txt', import.meta.url), 'utf8').trim();

describe('changelog', () => {
  it('has the version in yozora/version.txt, with its date', () => {
    assert.ok(RELEASES.find(release => release.version === current)?.date,
        `Give ${current} an entry and a date in changelog.ts`);
  });

  it('starts with the latest version and has each one once', () => {
    const versions = RELEASES.map(({version}) => {
      assert.match(version, /^\d+\.\d+\.\d+$/);
      return version.split('.').reduce((sum, part) => sum * 1000 + Number(part), 0);
    });
    assert.deepEqual(versions, [...new Set(versions)].sort((a, b) => b - a));
  });

  it('dates every version but the one being worked on', () => {
    const dates = RELEASES.map(release => release.date);
    if (!dates[0]) dates.shift();
    for (const date of dates) assert.equal(new Date(date).toISOString().slice(0, 10), date);
    assert.deepEqual(dates, [...dates].sort().reverse());
  });

  it('says something about each', () => {
    for (const {version, changes} of RELEASES) {
      assert.ok(changes.length, version);
      assert.ok(changes.every(text => text && text === text.trim()), version);
    }
  });

  it('tells a version nothing of later ones', () => {
    assert.equal(releasesFor(current)[0]?.version, current);
    assert.equal(releasesFor(current).at(-1), RELEASES.at(-1));
    assert.deepEqual(releasesFor(''), RELEASES);
  });
});
