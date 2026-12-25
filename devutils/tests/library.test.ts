// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {capturesOf, finder, siteOf, wordsOn} from '../../chromium/chrome/browser/resources/yozora_shell/library_items.ts';
import {readWhiteboard, type Whiteboard} from '../../chromium/chrome/browser/resources/yozora_shell/whiteboard.ts';

const board = (id: string, items: object[] = [], name = id) =>
  readWhiteboard({ id, profileId: 'default', name, items }) as Whiteboard;
const capture = (id: string, image: string, more: object = {}) => ({
  id,
  kind: 'capture',
  x: 10,
  y: 20,
  width: 300,
  height: 200,
  image,
  url: 'https://www.example.com/a/page',
  title: 'A page',
  ...more,
});

describe('siteOf', () => {
  it('is the host without www', () => {
    assert.equal(siteOf('https://www.example.com/a?b'), 'example.com');
    assert.equal(siteOf('http://localhost:8080/'), 'localhost:8080');
  });

  it('is empty for an invalid URL', () => {
    assert.equal(siteOf(''), '');
    assert.equal(siteOf('no address'), '');
  });
});

describe('capturesOf', () => {
  it('returns the captures of all whiteboards, newest first', () => {
    const first = board('first', [capture('a', 'a.png'), capture('b', 'b.png')]);
    const second = board('second', [capture('c', 'c.png')]);
    const times = { 'first/a.png': 10, 'first/b.png': 30, 'second/c.png': 20 };
    assert.deepEqual(
      capturesOf([first, second], times).map(({ board, item }) => board.id + '/' + item.image),
      ['first/b.png', 'second/c.png', 'first/a.png'],
    );
  });

  it('puts captures without a known time last', () => {
    const only = board('only', [capture('a', 'gone.png'), capture('b', 'b.png')]);
    assert.deepEqual(
      capturesOf([only], { 'only/b.png': 1 }).map(({ item }) => item.image),
      ['b.png', 'gone.png'],
    );
  });

  it('returns an image once, even if it is on the whiteboard twice', () => {
    const twice = board('twice', [capture('a', 'a.png'), capture('b', 'a.png')]);
    assert.equal(capturesOf([twice], {}).length, 1);
  });

  it('skips other items, and images without a URL', () => {
    const mixed = board('mixed', [
      { id: 't', kind: 'text', x: 0, y: 0, text: 'hello' },
      capture('a', 'a.png', { url: '', title: '' }),
      capture('b', 'b.png'),
    ]);
    assert.deepEqual(
      capturesOf([mixed], {}).map(({ item }) => item.id),
      ['b'],
    );
  });
});

describe('wordsOn', () => {
  it('contains the name, texts, titles and sites', () => {
    const words = wordsOn(
      board(
        'trip',
        [
          { id: 't', kind: 'text', x: 0, y: 0, text: 'Museum' },
          { id: 'n', kind: 'note', x: 0, y: 0, width: 150, height: 100, text: 'Ferry or flight?' },
          capture('c', 'c.png', { title: 'Alcazaba' }),
          { id: 'r', kind: 'rect', x: 0, y: 0, width: 50, height: 50 },
        ],
        'Málaga',
      ),
    );
    for (const word of ['Málaga', 'Museum', 'Ferry or flight?', 'Alcazaba', 'example.com']) {
      assert.ok(words.includes(word), word);
    }
  });
});

describe('finder', () => {
  it('matches every word in any order', () => {
    const found = finder('lake  mountain');
    assert.ok(found('mountain-lake.jpg'));
    assert.ok(!found('mountain.jpg'));
  });

  it('ignores case and Unicode normalization', () => {
    assert.ok(finder('résumé'.normalize('NFD'))('RÉSUMÉ.pdf'.normalize('NFC')));
  });

  it('matches everything for an empty query', () => {
    assert.ok(finder('  ')('anything'));
  });
});
