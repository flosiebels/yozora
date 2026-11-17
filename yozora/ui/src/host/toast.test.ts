import { Store } from '@model/state/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStartingState, WINDOW_ID } from './state';
import { toast } from './toast';

// The state asks the page whether the system is dark.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));

const shown = (store: Store) =>
  (store.state.windows[WINDOW_ID]?.toasts ?? []).map((notice) => notice.message);

describe('a notice over the page', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('shows, gives way to the next, and goes by itself', () => {
    const store = new Store(createStartingState());
    toast(store, 'Copied');
    expect(shown(store)).toEqual(['Copied']);
    vi.advanceTimersByTime(1);
    toast(store, 'Copied again');
    expect(shown(store)).toEqual(['Copied again']);
    vi.advanceTimersByTime(5000);
    expect(shown(store)).toEqual([]);
  });
});
