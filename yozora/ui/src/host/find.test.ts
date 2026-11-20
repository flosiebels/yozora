import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { TabFinder } = await import('./find');

const settle = () => new Promise((done) => setTimeout(done, 0));

describe('TabFinder', () => {
  let store: Store;
  const deeds = { find: vi.fn(), stop: vi.fn() };
  let find: InstanceType<typeof TabFinder>;
  const bar = () => store.state.windows[WINDOW_ID]?.find;

  beforeEach(() => {
    deeds.find.mockClear();
    deeds.stop.mockClear();
    store = new Store(createStartingState());
    store.update((draft) => {
      for (const id of ['t_a', 't_b']) {
        draft.tabs[id] = createTabRecord(id, 0);
        draft.spaces[SPACE_ID]?.tabs.push(id);
      }
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_a';
    });
    find = new TabFinder(store, deeds);
  });

  it('opens for the active tab and focuses the field again when opened again', () => {
    find.open();
    expect(bar()).toEqual({
      tabId: 't_a',
      query: '',
      matches: 0,
      current: 0,
      focusRequest: 0,
      replaced: 0,
    });
    find.open();
    expect(bar()?.focusRequest).toBe(1);
    expect(deeds.find).not.toHaveBeenCalled();
  });

  /**
   * The browser as it is for the machine's find text: what is looked for
   * becomes that text (unless the window is private), and it is read in the
   * order things were asked.
   */
  const machine = (text: string, privateWindow = false) => {
    const state = { text };
    const looked = vi.fn((_tabId: string, query: string, _forward: boolean) => {
      if (!privateWindow) state.text = query;
    });
    find = new TabFinder(store, {
      find: looked,
      stop: deeds.stop,
      sharedText: async () => state.text,
    });
    return { state, looked };
  };

  it('starts with the system find text when it has changed', async () => {
    const { state, looked } = machine('moon');
    find.open();
    await settle();
    // Picked out in a page with Use Selection for Find, or searched for elsewhere.
    expect(bar()?.query).toBe('moon');
    expect(looked).toHaveBeenLastCalledWith('t_a', 'moon', true);
    // The bar's field is told to show it.
    expect(bar()?.replaced).toBe(1);

    // What the bar itself looks for next is no news when it is read back.
    find.search('sun');
    await settle();
    find.close();
    find.open();
    await settle();
    expect(bar()?.query).toBe('sun');
    expect(bar()?.replaced).toBe(0);

    // New text picked out while the bar is open: asked for again, it is taken.
    state.text = 'star';
    find.open();
    await settle();
    expect(bar()?.query).toBe('star');
    expect(bar()?.replaced).toBe(1);
  });

  it('reads the system find text before searching for anything itself', async () => {
    const { state, looked } = machine('');
    find.open();
    find.search('sun');
    await settle();
    find.close();
    // Picked out with Use Selection for Find, with the bar closed.
    state.text = 'moon';
    looked.mockClear();
    find.open();
    await settle();
    // Looking for "sun" first would have made "sun" the machine's text.
    expect(looked.mock.calls.map((call) => call[1])).toEqual(['moon']);
    expect(bar()?.query).toBe('moon');
    expect(state.text).toBe('moon');
  });

  it('uses the same text again when it is selected again after the bar searched for something else', async () => {
    const { state } = machine('moon');
    find.open();
    await settle();
    find.search('sun');
    await settle();
    find.close();
    // "moon" once more: the machine's text was "sun" in between, so it is news.
    state.text = 'moon';
    find.open();
    await settle();
    expect(bar()?.query).toBe('moon');
  });

  it('continues with text selected while the bar is open when finding the next match', async () => {
    const { state, looked } = machine('');
    find.open();
    find.search('sun');
    await settle();
    state.text = 'moon';
    looked.mockClear();
    find.step(true);
    await settle();
    expect(looked.mock.calls.map((call) => call[1])).toEqual(['moon']);
    expect(bar()).toMatchObject({ query: 'moon', replaced: 1 });
    expect(state.text).toBe('moon');
    // And from then on steps through that.
    find.step(false);
    await settle();
    expect(looked).toHaveBeenLastCalledWith('t_a', 'moon', false);
  });

  it('searches backwards for selected text when finding the previous match', async () => {
    const { state, looked } = machine('');
    find.open();
    find.search('sun');
    await settle();
    state.text = 'moon';
    find.step(false);
    await settle();
    expect(looked).toHaveBeenLastCalledWith('t_a', 'moon', false);
  });

  it('searches backwards from a closed bar when opened with the find-previous shortcut', async () => {
    const { state, looked } = machine('');
    find.open();
    find.search('sun');
    await settle();
    find.close();
    // Nothing new picked out: the bar's own text, backwards.
    looked.mockClear();
    find.step(false);
    await settle();
    expect(looked.mock.calls).toEqual([['t_a', 'sun', false]]);
    find.close();
    // A word picked out with the bar closed, then the key for the place before.
    state.text = 'moon';
    looked.mockClear();
    find.step(false);
    await settle();
    expect(looked.mock.calls).toEqual([['t_a', 'moon', false]]);
  });

  it('does not search twice for text typed while the system find text was being read', async () => {
    const { looked } = machine('');
    find.open();
    find.search('sun');
    await settle();
    find.close();
    looked.mockClear();
    // Opened again, and typed in before the machine's text was read.
    find.open();
    find.search('sunn');
    await settle();
    // Once, for what was typed: a second time would be "the next place".
    expect(looked.mock.calls.map((call) => call[1])).toEqual(['sunn']);
    // The same when the next place is asked for and typing comes in between.
    looked.mockClear();
    find.step(true);
    find.search('sunny');
    await settle();
    expect(looked.mock.calls.map((call) => call[1])).toEqual(['sunny']);
  });

  it('does not replace what is being typed with the system find text', async () => {
    machine('moon');
    find.open();
    // Typed before the machine's text was read.
    find.search('s');
    await settle();
    expect(bar()).toMatchObject({ query: 's', replaced: 0 });
  });

  it('ignores the system find text in a private window but still uses selected text', async () => {
    const { state } = machine('', true);
    find.open();
    find.search('sun');
    await settle();
    expect(state.text).toBe('');
    state.text = 'moon';
    find.step(true);
    await settle();
    expect(bar()?.query).toBe('moon');
  });

  it('keeps its search when the system find text has not changed', async () => {
    find = new TabFinder(store, { ...deeds, sharedText: async () => '' });
    find.open();
    find.search('sun');
    find.close();
    find.open();
    await settle();
    expect(bar()?.query).toBe('sun');
  });

  it('does not open without an active tab', () => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = null;
    });
    find.open();
    expect(bar()).toBeNull();
  });

  it('searches while typing and clears highlights when the field is emptied', () => {
    find.open();
    find.search('sun');
    expect(bar()?.query).toBe('sun');
    expect(deeds.find).toHaveBeenLastCalledWith('t_a', 'sun', true);
    find.result('t_a', 12, 1);
    expect(bar()).toMatchObject({ matches: 12, current: 1 });

    find.search('');
    expect(deeds.stop).toHaveBeenLastCalledWith('t_a', false);
    expect(bar()).toMatchObject({ query: '', matches: 0, current: 0 });
  });

  it('steps forward and back through the matches', () => {
    find.open();
    find.search('sun');
    find.step(true);
    expect(deeds.find).toHaveBeenLastCalledWith('t_a', 'sun', true);
    find.step(false);
    expect(deeds.find).toHaveBeenLastCalledWith('t_a', 'sun', false);
  });

  it('opens the bar with the last search when stepping while it is closed', () => {
    find.open();
    find.search('sun');
    find.close();
    expect(deeds.stop).toHaveBeenLastCalledWith('t_a', true);
    expect(bar()).toBeNull();

    find.step(true);
    expect(bar()?.query).toBe('sun');
    // And looks for it at once.
    expect(deeds.find).toHaveBeenLastCalledWith('t_a', 'sun', true);
  });

  it("ignores results from another tab's search", () => {
    find.open();
    find.search('sun');
    find.result('t_b', 3, 1);
    expect(bar()).toMatchObject({ matches: 0, current: 0 });
  });

  it('closes when the window switches to another tab', async () => {
    find.open();
    find.search('sun');
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_b';
    });
    await settle();
    expect(bar()).toBeNull();
    expect(deeds.stop).toHaveBeenLastCalledWith('t_a', true);
  });
});
