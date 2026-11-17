import { describe, expect, it } from 'vitest';
import {
  type ArchivedTab,
  archiveAfterLabel,
  archivedEntry,
  archivedFor,
  dueForArchive,
  isArchivable,
  MAX_ARCHIVED,
  mergeArchived,
  readArchiveAfter,
  readArchived,
  withArchived,
} from './archive';
import { addTab, addWindow, makeState } from './state/fixtures';

const entry = (
  id: string,
  url = `https://example.com/${id}`,
  profileId = 'default',
): ArchivedTab => ({
  id,
  profileId,
  spaceId: 's',
  url,
  title: id,
  archivedAt: 1,
});

describe('what is kept of a tab closed for the user', () => {
  it('is where it was and what it showed', () => {
    const state = makeState();
    const tab = addTab(state, 'news', { title: 'News', favicon: 'data:image/png;base64,AAAA' });
    // By the tab's own id, and without the picture of its icon.
    expect(archivedEntry(tab, 50)).toEqual({
      id: tab.id,
      profileId: 'default',
      spaceId: tab.spaceId,
      url: 'https://example.com/news',
      title: 'News',
      archivedAt: 50,
    });
  });

  it('is small: a long title is cut, and a page at a very long address is not kept at all', () => {
    const state = makeState();
    const wordy = addTab(state, 'wordy', { title: 'x'.repeat(5000) });
    expect(archivedEntry(wordy, 1).title).toHaveLength(200);
    const long = addTab(state, 'long', { url: `https://example.com/?q=${'x'.repeat(3000)}` });
    expect(isArchivable(state, long)).toBe(false);
  });

  it('is the address asked for, when the page had failed to load', () => {
    const state = makeState();
    const tab = addTab(state, 'down', {
      url: 'chrome://error/',
      error: { code: -105, description: 'x', url: 'https://down.example/' },
    });
    expect(archivedEntry(tab, 1).url).toBe('https://down.example/');
    expect(isArchivable(state, tab)).toBe(true);
  });

  it('is nothing for a page of the browser itself, or for a private window', () => {
    const state = makeState();
    expect(isArchivable(state, addTab(state, 'web'))).toBe(true);
    expect(isArchivable(state, addTab(state, 'own', { url: 'chrome://settings/' }))).toBe(false);
    state.profiles.secret = {
      ...structuredClone(state.profiles.default),
      id: 'secret',
      ephemeral: true,
    } as never;
    expect(isArchivable(state, addTab(state, 'private', { profileId: 'secret' }))).toBe(false);
  });
});

describe('the archive as a list', () => {
  it('has the newest first and the same page of a profile only once', () => {
    const list = withArchived([entry('a'), entry('b')], entry('c', 'https://example.com/a'));
    expect(list.map((item) => item.id)).toEqual(['c', 'b']);
    // The same address in another profile is another entry.
    const other = withArchived(list, entry('d', 'https://example.com/a', 'work'));
    expect(other.map((item) => item.id)).toEqual(['d', 'c', 'b']);
  });

  it('drops the oldest rather than growing without end', () => {
    let list = Array.from({ length: MAX_ARCHIVED }, (_, index) => entry(`old-${index}`));
    list = withArchived(list, entry('new'));
    expect(list).toHaveLength(MAX_ARCHIVED);
    expect(list[0]?.id).toBe('new');
    expect(list.at(-1)?.id).toBe(`old-${MAX_ARCHIVED - 2}`);
  });

  it('is shown a profile at a time', () => {
    const state = makeState();
    state.archived = [entry('a'), entry('b', 'https://b.example/', 'work'), entry('c')];
    expect(archivedFor(state, 'default').map((item) => item.id)).toEqual(['a', 'c']);
    expect(archivedFor(state, 'work').map((item) => item.id)).toEqual(['b']);
  });
});

describe('an archive read from disk', () => {
  it('keeps what is an entry and leaves out what is not', () => {
    const good = entry('a');
    expect(
      readArchived([
        good,
        null,
        'text',
        { ...good, id: 7 },
        { ...good, url: 'javascript:alert(1)' },
        { ...good, archivedAt: 'yesterday' },
        { ...good, id: 'b', spaceId: 9, favicon: 'data:image/png;base64,AAAA' },
        { ...good, id: 'c', url: `https://example.com/${'x'.repeat(3000)}` },
      ]),
    ).toEqual([good, { ...good, id: 'b', spaceId: null }]);
  });

  it('puts what two windows archived into one list, newest first, each page once', () => {
    const at = (id: string, archivedAt: number, url?: string) => ({
      ...entry(id, url),
      archivedAt,
    });
    const here = [at('c', 30), at('a', 10)];
    const there = [at('d', 40), at('b', 20), at('a', 10)];
    expect(mergeArchived(there, here).map((one) => one.id)).toEqual(['d', 'c', 'b', 'a']);
    // The same page under two ids is there once, as the newer.
    const same = mergeArchived(
      [at('x', 5, 'https://example.com/p')],
      [at('y', 9, 'https://example.com/p')],
    );
    expect(same.map((one) => one.id)).toEqual(['y']);
    expect(mergeArchived(here, [])).toEqual(here);
  });

  it('is empty for anything that is not a list', () => {
    expect(readArchived(undefined)).toEqual([]);
    expect(readArchived({})).toEqual([]);
  });
});

describe('which tabs have been left alone for long enough', () => {
  const HOUR = 3_600_000;
  const setUp = (hours: number) => {
    const state = makeState();
    state.settings.tabs.archiveAfterHours = hours;
    return state;
  };

  it('are those not looked at for the time that is set', () => {
    const state = setUp(24);
    addTab(state, 'old', { lastActiveAt: 0 });
    addTab(state, 'new', { lastActiveAt: 20 * HOUR });
    addWindow(state, 'w');
    expect(dueForArchive(state, 'w', 25 * HOUR)).toEqual(['old']);
    expect(dueForArchive(state, 'w', 23 * HOUR)).toEqual([]);
  });

  it('are none when the time is never', () => {
    const state = setUp(0);
    addTab(state, 'old', { lastActiveAt: 0 });
    addWindow(state, 'w');
    expect(dueForArchive(state, 'w', 1000 * HOUR)).toEqual([]);
  });

  it('are never a pinned tab or a favorite', () => {
    const state = setUp(12);
    addTab(state, 'pin', { placement: 'pinned', lastActiveAt: 0 });
    addTab(state, 'fav', { placement: 'favorite', lastActiveAt: 0 });
    addWindow(state, 'w');
    expect(dueForArchive(state, 'w', 100 * HOUR)).toEqual([]);
  });

  it('are never the tab on screen, or one that is playing', () => {
    const state = setUp(12);
    addTab(state, 'front', { lastActiveAt: 0 });
    addTab(state, 'music', { lastActiveAt: 0, media: 'playing' });
    addTab(state, 'sound', { lastActiveAt: 0, audible: true });
    addTab(state, 'paused', { lastActiveAt: 0, media: 'paused' });
    addWindow(state, 'w', 'front');
    expect(dueForArchive(state, 'w', 100 * HOUR)).toEqual(['paused']);
  });

  it('are never a tab that is in use without a sound: a call, a recording, a connected device', () => {
    const state = setUp(12);
    addTab(state, 'front', { lastActiveAt: 0 });
    addTab(state, 'call', { lastActiveAt: 0, inUse: true });
    addTab(state, 'idle', { lastActiveAt: 0 });
    addWindow(state, 'w', 'front');
    expect(dueForArchive(state, 'w', 100 * HOUR)).toEqual(['idle']);
  });

  it("are never a page of the browser's own, which an address would not bring back", () => {
    const state = setUp(12);
    addTab(state, 'own', { url: 'chrome://settings/', lastActiveAt: 0 });
    addWindow(state, 'w');
    expect(dueForArchive(state, 'w', 100 * HOUR)).toEqual([]);
  });
});

describe('the time tabs are closed after', () => {
  it('is one of those the settings offer, and never for anything else', () => {
    expect(readArchiveAfter(24)).toBe(24);
    expect(readArchiveAfter(720)).toBe(720);
    expect(readArchiveAfter(0)).toBe(0);
    expect(readArchiveAfter(5)).toBe(0);
    expect(readArchiveAfter('24')).toBe(0);
    expect(readArchiveAfter(undefined)).toBe(0);
  });

  it('is said in hours or days', () => {
    expect([0, 12, 24, 168, 720].map(archiveAfterLabel)).toEqual([
      'Never',
      '12 hours',
      '1 day',
      '7 days',
      '30 days',
    ]);
  });
});
