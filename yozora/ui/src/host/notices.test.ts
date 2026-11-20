import { Store } from '@model/state/store';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserNotice, NoticeDeeds } from './notices';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, WINDOW_ID } = await import('./state');
const { followNotices, readNotices } = await import('./notices');

const reload: BrowserNotice = {
  id: 7,
  message: 'To apply your updated settings to this site, reload this page',
  acceptLabel: 'Reload',
  cancelLabel: '',
  linkLabel: '',
  closeable: true,
};

/** A window with two tabs, `t_a` in front, and a browser that has notices for its tabs. */
function setUp(notices: Record<string, BrowserNotice[]>) {
  const store = new Store(createStartingState());
  store.update((draft) => {
    draft.tabs.t_a = createTabRecord('t_a', 0);
    draft.tabs.t_b = createTabRecord('t_b', 0);
    const window = draft.windows[WINDOW_ID];
    if (window) window.activeTabId = 't_a';
  });
  const pages: Record<string, string | null> = { t_a: 'a', t_b: 'b' };
  let changed: (chromiumId: string) => void = () => {};
  const answered: unknown[][] = [];
  const deeds: NoticeDeeds = {
    chromiumId: (tabId) => pages[tabId] ?? null,
    tabIdOf: (chromiumId) =>
      Object.entries(pages).find(([, page]) => page === chromiumId)?.[0] ?? null,
    read: vi.fn(async (chromiumId: string) => notices[chromiumId] ?? []),
    answer: (...args) => void answered.push(args),
    onChanged: (listener) => {
      changed = listener;
    },
  };
  const answer = followNotices(store, deeds);
  const shown = () => store.state.windows[WINDOW_ID]?.notices ?? [];
  const front = (tabId: string | null) =>
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = tabId;
    });
  // The store tells its subscribers in a microtask, and the browser answers in another.
  const settle = () => new Promise((done) => setTimeout(done, 0));
  return {
    store,
    deeds,
    pages,
    notices,
    answer,
    answered,
    shown,
    front,
    settle,
    changed: (id: string) => changed(id),
  };
}

describe('readNotices', () => {
  it('reads what the browser reports, in the form the interface shows', () => {
    expect(readNotices('t_a', [reload])).toEqual([
      {
        id: '7',
        tabId: 't_a',
        message: reload.message,
        full: reload.message,
        accept: 'Reload',
        cancel: '',
        link: '',
        closeable: true,
      },
    ]);
  });

  it('drops duplicate notices and shows one with empty button labels', () => {
    const empty = { ...reload, id: 8, message: '  ' };
    const again = { ...reload, message: 'Another' };
    const read = readNotices('t_a', [empty, reload, again]);
    // The browser draws none of the bars it has handed over: one left out
    // here would be shown nowhere.
    expect(read.map((notice) => notice.id)).toEqual(['8', '7']);
    expect(read[0]?.message).not.toBe('');
    expect(read[0]?.accept).toBe(reload.acceptLabel);
  });

  it("shows the browser's own messages in full, including a flag name", () => {
    const flag =
      'You are using an unsupported command-line flag: --disable-blink-features=AutomationControlled. Stability and security will suffer.';
    const [told] = readNotices('t_a', [{ ...reload, message: flag }]);
    expect(told?.message).toBe(flag);
    expect(told?.full).toBe(flag);
  });

  it('shortens text supplied by a page or extension', () => {
    const [long] = readNotices('t_a', [
      { ...reload, message: `"${'x'.repeat(5000)}" started debugging this browser` },
    ]);
    // Cut in the middle: what the browser itself says, after the name, stays.
    expect(long?.message.length).toBeLessThanOrEqual(160);
    // The whole of it, to a generous length, is kept for the tooltip.
    expect(long?.full.length).toBe(1000);
    expect(long?.full.startsWith('"xxx')).toBe(true);
    expect(long?.message.endsWith('started debugging this browser')).toBe(true);
    expect(long?.message.startsWith('"xxx')).toBe(true);
    expect(long?.message).toContain('…');
  });
});

describe('followNotices', () => {
  it("shows the browser's notices for the active tab", async () => {
    const { shown, settle } = setUp({ a: [reload] });
    await settle();
    expect(shown().map((notice) => notice.message)).toEqual([reload.message]);
  });

  it('keeps every notice however many there are, and what is shown when the browser cannot be asked', async () => {
    const five = [1, 2, 3, 4, 5].map((id) => ({ ...reload, id }));
    const { shown, changed, settle, deeds } = setUp({ a: five });
    await settle();
    expect(shown()).toHaveLength(5);

    vi.mocked(deeds.read).mockRejectedValueOnce(new Error('gone'));
    changed('a');
    await settle();
    expect(shown()).toHaveLength(5);
  });

  it("follows the active tab and drops the previous tab's notices", async () => {
    const { shown, front, settle } = setUp({ a: [reload], b: [] });
    await settle();
    front('t_b');
    await settle();
    expect(shown()).toEqual([]);
    front('t_a');
    await settle();
    expect(shown()).toHaveLength(1);
    front(null);
    await settle();
    expect(shown()).toEqual([]);
  });

  it('reads again when the browser reports a change for the active tab', async () => {
    const { shown, notices, changed, settle, deeds } = setUp({ a: [reload] });
    await settle();
    notices.a = [];
    changed('a');
    await settle();
    expect(shown()).toEqual([]);

    // Word about a tab that is not in front is not asked after.
    const asked = vi.mocked(deeds.read).mock.calls.length;
    changed('b');
    await settle();
    expect(vi.mocked(deeds.read).mock.calls.length).toBe(asked);
  });

  it('asks again when the active tab loads a page', async () => {
    const { shown, pages, store, settle } = setUp({ a: [reload] });
    pages.t_a = null;
    // Any change of the state has the follower look again.
    store.update((draft) => {
      const tab = draft.tabs.t_a;
      if (tab) tab.status = 'asleep';
    });
    await settle();
    expect(shown()).toEqual([]);
    pages.t_a = 'a';
    store.update((draft) => {
      const tab = draft.tabs.t_a;
      if (tab) tab.status = 'ready';
    });
    await settle();
    expect(shown()).toHaveLength(1);
  });

  it('does not show a slow answer about one tab on another', async () => {
    const { shown, front, settle, deeds } = setUp({ a: [reload], b: [] });
    await settle();
    let late: (notices: BrowserNotice[]) => void = () => {};
    vi.mocked(deeds.read).mockImplementationOnce(
      () =>
        new Promise((done) => {
          late = done;
        }),
    );
    front('t_b');
    await settle();
    front('t_a');
    await settle();
    late([{ ...reload, id: 99, message: 'About the other tab' }]);
    await settle();
    expect(shown().map((notice) => notice.id)).toEqual(['7']);
  });

  it('passes a response to the browser for the tab the notice belongs to', async () => {
    const { answer, answered, settle } = setUp({ a: [reload] });
    await settle();
    answer('7', 'accept');
    answer('7', 'dismiss');
    expect(answered).toEqual([
      ['a', 7, 'accept'],
      ['a', 7, 'dismiss'],
    ]);
  });

  it('sends no response the notice does not offer, and none for a notice that is not shown', async () => {
    const { answer, answered, settle } = setUp({ a: [reload] });
    await settle();
    answer('7', 'cancel');
    answer('7', 'link');
    answer('8', 'accept');
    expect(answered).toEqual([]);
  });

  it('does not dismiss a notice that requires a response', async () => {
    const { answer, answered, settle } = setUp({ a: [{ ...reload, closeable: false }] });
    await settle();
    answer('7', 'dismiss');
    expect(answered).toEqual([]);
    answer('7', 'accept');
    expect(answered).toEqual([['a', 7, 'accept']]);
  });
});
