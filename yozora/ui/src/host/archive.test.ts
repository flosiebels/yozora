import { Store } from '@model/state/store';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { Archive } = await import('./archive');
const { becomePrivate } = await import('./private');

const HOUR = 3_600_000;

/** A window with a tab left alone since the beginning of time and one just looked at. */
function setUp(now = 30 * HOUR) {
  const store = new Store(createStartingState());
  store.update((draft) => {
    draft.tabs.old = {
      ...createTabRecord('old', 0),
      url: 'https://example.com/old',
      title: 'Old',
    };
    draft.tabs.fresh = {
      ...createTabRecord('fresh', now),
      url: 'https://example.com/fresh',
      title: 'Fresh',
    };
    draft.spaces[SPACE_ID]?.tabs.push('old', 'fresh');
  });
  const deeds = {
    close: vi.fn(),
    open: vi.fn(),
    goToSpace: vi.fn(),
  };
  const archive = new Archive(store, deeds, () => now);
  return { store, deeds, archive };
}

describe('the archive', () => {
  it('closes a tab left alone for the time that is set, and keeps what it showed', () => {
    const { store, deeds, archive } = setUp();
    expect(archive.sweep()).toEqual(['old']);
    expect(deeds.close).toHaveBeenCalledWith(['old']);
    expect(store.state.archived).toEqual([
      {
        id: 'old',
        profileId: 'default',
        spaceId: SPACE_ID,
        url: 'https://example.com/old',
        title: 'Old',
        archivedAt: 30 * HOUR,
      },
    ]);
  });

  it('closes nothing when nothing is due', () => {
    const { store, deeds, archive } = setUp(10 * HOUR);
    expect(archive.sweep()).toEqual([]);
    expect(deeds.close).not.toHaveBeenCalled();
    expect(store.state.archived).toEqual([]);
  });

  it('closes nothing in a private window', () => {
    const { store, deeds, archive } = setUp();
    becomePrivate(store);
    store.update((draft) => {
      const space = Object.values(draft.spaces)[0];
      const tab = draft.tabs.old;
      if (tab && space) {
        tab.spaceId = space.id;
        tab.profileId = space.profileId;
      }
    });
    expect(archive.sweep()).toEqual([]);
    expect(deeds.close).not.toHaveBeenCalled();
  });

  it('archives a tab that is asked for by hand, due or not, but no pinned tab', () => {
    const { store, deeds, archive } = setUp();
    archive.archive('fresh');
    expect(deeds.close).toHaveBeenCalledWith(['fresh']);
    expect(store.state.archived[0]?.title).toBe('Fresh');

    store.update((draft) => {
      const tab = draft.tabs.old;
      if (tab) tab.placement = 'pinned';
    });
    archive.archive('old');
    expect(deeds.close).toHaveBeenCalledTimes(1);
  });

  it('opens an archived tab again in the space it was in, and takes it off the list', () => {
    const { store, deeds, archive } = setUp();
    archive.sweep();
    archive.restore('old');
    expect(deeds.goToSpace).toHaveBeenCalledWith(SPACE_ID);
    expect(deeds.open).toHaveBeenCalledWith('https://example.com/old');
    expect(store.state.archived).toEqual([]);
  });

  it('opens it where the window is when its space is gone', () => {
    const { store, deeds, archive } = setUp();
    archive.sweep();
    store.update((draft) => {
      const entry = draft.archived[0];
      if (entry) entry.spaceId = 's_gone';
    });
    archive.restore('old');
    expect(deeds.goToSpace).not.toHaveBeenCalled();
    expect(deeds.open).toHaveBeenCalledWith('https://example.com/old');
  });

  it("has a window of the space's profile open it, and takes it off the list once one has", async () => {
    const { store, deeds, archive: own } = setUp();
    own.sweep();
    let answer: (shown: boolean) => void = () => {};
    const elsewhere = vi.fn(
      () =>
        new Promise<boolean>((done) => {
          answer = done;
        }),
    );
    const archive = new Archive(store, { ...deeds, elsewhere }, () => 30 * HOUR);

    // No window could be had for it: the entry is all there is of the tab.
    archive.restore('old');
    expect(elsewhere).toHaveBeenCalledWith(SPACE_ID, 'https://example.com/old');
    answer(false);
    await Promise.resolve();
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['old']);

    archive.restore('old');
    expect(store.state.archived).toHaveLength(1);
    // Pressed once more before the answer: not asked for a second time,
    // which would open the page twice over there.
    archive.restore('old');
    expect(elsewhere).toHaveBeenCalledTimes(2);
    answer(true);
    await Promise.resolve();
    expect(store.state.archived).toEqual([]);
    expect(deeds.goToSpace).not.toHaveBeenCalled();
    expect(deeds.open).not.toHaveBeenCalled();
  });

  it('does nothing for an entry that is not there', () => {
    const { deeds, archive } = setUp();
    archive.restore('nothing');
    expect(deeds.open).not.toHaveBeenCalled();
  });

  it('takes one off the list, or all', () => {
    const { store, archive } = setUp();
    archive.archive('old');
    archive.archive('fresh');
    expect(store.state.archived).toHaveLength(2);
    archive.remove('old');
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['fresh']);
    archive.clear();
    expect(store.state.archived).toEqual([]);
  });

  it("empties the archive of the window's own profile, and leaves what other profiles closed", () => {
    const { store, archive } = setUp();
    archive.archive('old');
    // The list is one for all profiles: this is another's.
    store.update((draft) => {
      draft.archived.push({
        id: 'theirs',
        profileId: 'Profile 1',
        spaceId: null,
        url: 'https://example.com/theirs',
        title: 'Theirs',
        archivedAt: 1,
      });
    });
    archive.clear();
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['theirs']);
    // With nothing of its own left, it changes nothing.
    const before = store.state;
    archive.clear();
    expect(store.state).toBe(before);
  });

  it('takes a tab off the list when the browser opens that very tab again', async () => {
    const { store, archive } = setUp();
    // What follows the state is told of a change a moment after it.
    const told = async () => {
      await Promise.resolve();
      await Promise.resolve();
    };
    archive.start();
    await told();
    // It is on the list while it is being closed, though its record is still there.
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['old']);
    store.update((draft) => {
      delete draft.tabs.old;
      const space = draft.spaces[SPACE_ID];
      if (space) space.tabs = space.tabs.filter((id) => id !== 'old');
    });
    await told();
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['old']);

    // ⇧⌘T: the browser brings the tab back, and it is known by its id.
    store.update((draft) => {
      draft.tabs.old = { ...createTabRecord('old', 0), url: 'https://example.com/old' };
      draft.spaces[SPACE_ID]?.tabs.push('old');
    });
    await told();
    expect(store.state.archived).toEqual([]);
  });

  it('keeps the window id it looks over', () => {
    expect(WINDOW_ID).toBeTruthy();
  });
});
