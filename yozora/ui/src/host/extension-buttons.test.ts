import { Store } from '@model/state/store';
import type { ExtensionButton, PanelGone } from '@model/types';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, WINDOW_ID } = await import('./state');
const { followExtensionButtons, readExtensionButtons } = await import('./extension-buttons');

const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const blocker: ExtensionButton = {
  id: 'ncmpilanfjcjfimkboaofipndnpjhnii',
  title: 'uBlock Origin (3)',
  icon: PICTURE,
  enabled: true,
  hasPanel: true,
  open: false,
};
const other: ExtensionButton = { ...blocker, id: 'a'.repeat(32), title: 'Another' };

describe('readExtensionButtons', () => {
  it('takes the buttons as the browser gives them', () => {
    expect(readExtensionButtons([blocker, other])).toEqual([blocker, other]);
  });

  it('puts uBlock Origin first', () => {
    expect(readExtensionButtons([other, blocker])).toEqual([blocker, other]);
  });

  it('leaves out what is not an extension, and one named twice', () => {
    const odd = { ...blocker, id: 'javascript:alert(1)' };
    expect(readExtensionButtons([odd, blocker, { ...blocker, title: 'Again' }])).toEqual([blocker]);
  });

  it('shows no picture that is not one the browser drew', () => {
    const [button] = readExtensionButtons([{ ...blocker, icon: 'https://example.com/pixel.png' }]);
    expect(button?.icon).toBe('');
  });

  it('keeps a name to a length', () => {
    const [button] = readExtensionButtons([{ ...blocker, title: 'x'.repeat(900) }]);
    expect(button?.title.length).toBe(200);
  });
});

describe('followExtensionButtons', () => {
  const settle = () => new Promise((done) => setTimeout(done, 0));
  const setUp = (buttons: ExtensionButton[]) => {
    const store = new Store(createStartingState());
    store.update((draft) => {
      draft.tabs.t_a = { ...createTabRecord('t_a', 0), url: 'https://example.com/' };
      draft.tabs.t_b = { ...createTabRecord('t_b', 0), url: 'https://example.org/' };
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_a';
    });
    let changed: () => void = () => {};
    let panelChanged: (id: string, gone: PanelGone) => void = () => {};
    const read = vi.fn(async () => buttons);
    followExtensionButtons(store, {
      read,
      onChanged: (listener) => {
        changed = listener;
      },
      onPanelChanged: (listener) => {
        panelChanged = listener;
      },
    });
    const shown = () => store.state.windows[WINDOW_ID]?.extensionButtons ?? [];
    const open = () =>
      shown()
        .filter((button) => button.open)
        .map((button) => button.id);
    return {
      store,
      read,
      shown,
      open,
      buttons,
      changed: () => changed(),
      panelChanged: (id: string, gone: PanelGone = 'other') => panelChanged(id, gone),
      gone: () => store.state.windows[WINDOW_ID]?.extensionPanelGone,
    };
  };

  it('marks the button whose panel the browser says is open, without asking again', async () => {
    const { read, open, panelChanged } = setUp([blocker, other]);
    await settle();
    const asked = read.mock.calls.length;
    panelChanged(other.id);
    expect(open()).toEqual([other.id]);
    panelChanged(blocker.id);
    expect(open()).toEqual([blocker.id]);
    panelChanged('');
    expect(open()).toEqual([]);
    expect(read.mock.calls.length).toBe(asked);
  });

  it('says why a panel went, with its going', async () => {
    const { open, gone, panelChanged } = setUp([blocker, other]);
    await settle();
    panelChanged(other.id);
    panelChanged('', 'window');
    expect(open()).toEqual([]);
    expect(gone()).toBe('window');
    // What the next one opens for changes nothing of that; why it goes does.
    panelChanged(blocker.id, 'button');
    expect(gone()).toBe('window');
    panelChanged('', 'button');
    expect(gone()).toBe('button');
    panelChanged(blocker.id);
    panelChanged('', 'sideways' as PanelGone);
    expect(gone()).toBe('other');
  });

  it('waits to be told that a panel went, and why, when an answer is ahead of it', async () => {
    const { open, gone, buttons, changed, panelChanged } = setUp([blocker, other]);
    await settle();
    panelChanged(other.id);
    // The buttons as they are once the panel has gone, before word of it.
    buttons[1] = { ...other, title: 'Another (2)' };
    changed();
    await settle();
    expect(open()).toEqual([other.id]);
    panelChanged('', 'window');
    expect(open()).toEqual([]);
    expect(gone()).toBe('window');
  });

  it('takes a panel that is open already from the buttons themselves', async () => {
    const { open } = setUp([blocker, { ...other, open: true }]);
    await settle();
    expect(open()).toEqual([other.id]);
  });

  it('keeps a panel open over buttons that are drawn again', async () => {
    const { open, buttons, changed, panelChanged } = setUp([blocker, other]);
    await settle();
    panelChanged(other.id);
    // What the browser answers says so too: the panel is open there.
    buttons[1] = { ...other, open: true, title: 'Another (2)' };
    changed();
    await settle();
    expect(open()).toEqual([other.id]);
  });

  it('believes what it heard last over an answer from before', async () => {
    const { open, buttons, changed, panelChanged } = setUp([blocker, other]);
    await settle();
    panelChanged(other.id);
    // An answer that was made while the panel was open…
    buttons[1] = { ...other, open: true };
    changed();
    // …and arrives after it was put away.
    panelChanged('');
    await settle();
    expect(open()).toEqual([]);
  });

  it('ignores a panel of something that is not an extension', async () => {
    const { open, panelChanged } = setUp([blocker]);
    await settle();
    panelChanged(blocker.id);
    panelChanged('<script>');
    expect(open()).toEqual([]);
  });

  it('shows the buttons the browser has', async () => {
    const { shown } = setUp([blocker]);
    await settle();
    expect(shown()).toEqual([blocker]);
  });

  it('shows them with no tab in front too', async () => {
    const { store, shown, buttons, changed } = setUp([blocker]);
    await settle();
    expect(shown()).toEqual([blocker]);
    // A space with no tab in front: the browser's own is a hidden page.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = null;
    });
    await settle();
    expect(shown()).toEqual([blocker]);
    buttons.push(other);
    changed();
    await settle();
    expect(shown()).toEqual([blocker, other]);
  });

  it('asks again when the browser says they changed', async () => {
    const { shown, buttons, changed } = setUp([blocker]);
    await settle();
    buttons.push(other);
    changed();
    await settle();
    expect(shown().map((button) => button.title)).toEqual(['uBlock Origin (3)', 'Another']);
  });

  it('asks again for another tab in front, and for another page in the same tab', async () => {
    const { store, read } = setUp([blocker]);
    await settle();
    const before = read.mock.calls.length;
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_b';
    });
    await settle();
    expect(read.mock.calls.length).toBe(before + 1);
    store.update((draft) => {
      const tab = draft.tabs.t_b;
      if (tab) tab.url = 'https://example.org/elsewhere';
    });
    await settle();
    expect(read.mock.calls.length).toBe(before + 2);
    // And not for a change that is neither.
    store.update((draft) => {
      const tab = draft.tabs.t_b;
      if (tab) tab.title = 'Elsewhere';
    });
    await settle();
    expect(read.mock.calls.length).toBe(before + 2);
  });
});
