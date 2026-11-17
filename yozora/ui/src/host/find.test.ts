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

  it('opens for the tab in front, and asks for the keyboard again when asked again', () => {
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

  it('starts with what the machine is looking for, when that is news', async () => {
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

  it('reads what the machine is looking for before it looks for anything itself', async () => {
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

  it('takes the same text again when it was picked out anew after the bar looked for another', async () => {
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

  it('goes on with text that was picked out while the bar is open, when asked for the next place', async () => {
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

  it('looks backwards for text that was picked out, when asked for the place before', async () => {
    const { state, looked } = machine('');
    find.open();
    find.search('sun');
    await settle();
    state.text = 'moon';
    find.step(false);
    await settle();
    expect(looked).toHaveBeenLastCalledWith('t_a', 'moon', false);
  });

  it('looks backwards from a closed bar too, when it is opened by the key for the place before', async () => {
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

  it('does not look a second time for what was typed while the machine was asked', async () => {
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

  it("does not put the machine's text over what is being typed", async () => {
    machine('moon');
    find.open();
    // Typed before the machine's text was read.
    find.search('s');
    await settle();
    expect(bar()).toMatchObject({ query: 's', replaced: 0 });
  });

  it('keeps to itself in a private window, and still takes what was picked out', async () => {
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

  it('keeps what it was looking for when the machine has nothing new', async () => {
    find = new TabFinder(store, { ...deeds, sharedText: async () => '' });
    find.open();
    find.search('sun');
    find.close();
    find.open();
    await settle();
    expect(bar()?.query).toBe('sun');
  });

  it('does not open with no tab in front', () => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = null;
    });
    find.open();
    expect(bar()).toBeNull();
  });

  it('searches as the user types, and takes the marks away when nothing is typed', () => {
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

  it('steps forward and back through what was found', () => {
    find.open();
    find.search('sun');
    find.step(true);
    expect(deeds.find).toHaveBeenLastCalledWith('t_a', 'sun', true);
    find.step(false);
    expect(deeds.find).toHaveBeenLastCalledWith('t_a', 'sun', false);
  });

  it('opens the bar when asked to step with none open, offering what was searched for last', () => {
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

  it('takes no word of a search of another tab', () => {
    find.open();
    find.search('sun');
    find.result('t_b', 3, 1);
    expect(bar()).toMatchObject({ matches: 0, current: 0 });
  });

  it('goes when the window moves to another tab', async () => {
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
