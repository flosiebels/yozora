import { Store } from '@model/state/store';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, SPACE_ID, WINDOW_ID } = await import('./state');
const { becomePrivate } = await import('./private');
const { runOwnAction } = await import('./own-actions');

describe('a private window', () => {
  it('has one space of its own, dark and not to be renamed or left', () => {
    const store = new Store(createStartingState());
    becomePrivate(store);
    const { state } = store;
    expect(state.windows[WINDOW_ID]?.kind).toBe('private');
    expect(state.spaceOrder).toEqual([SPACE_ID]);
    expect(state.spaces[SPACE_ID]).toMatchObject({
      name: 'Private',
      icon: '🕶️',
      ephemeral: true,
      theme: { colors: ['#17151c'] },
    });
    expect(Object.values(state.profiles).every((profile) => profile.ephemeral)).toBe(true);
  });

  it('is given no second space', () => {
    const store = new Store(createStartingState());
    becomePrivate(store);
    const deeds = {
      copyText: vi.fn(),
      activate: vi.fn(),
      close: vi.fn(),
      closeWindow: vi.fn(),
      setMuted: vi.fn(),
      unsplit: vi.fn(),
      expandPeek: vi.fn(),
      newLittle: vi.fn(),
      addToWhiteboard: vi.fn(),
      cannotCapture: vi.fn(),
      keepLittle: vi.fn(),
      setAsDefault: vi.fn(),
      openPage: vi.fn(),
      find: vi.fn(),
      reader: vi.fn(async () => 'none' as const),
      pictureInPicture: vi.fn(async () => false),
    };
    expect(runOwnAction(store, 'space.new', deeds)).toBe(true);
    expect(store.state.spaceOrder).toEqual([SPACE_ID]);
    expect(store.state.windows[WINDOW_ID]?.editing).toBeNull();
  });
});
