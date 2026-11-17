import type { StatePatch } from '@model/bridge';
import type { BrowserState, WindowState } from '@model/types';
import { applyPatches, enablePatches } from 'immer';
import { create } from 'zustand';
import { bridge, request } from './bridge';

enablePatches();

/**
 * A page's mirror of `BrowserState`.
 *
 * The shell page's host owns the state; this copy is read-only and kept
 * current by applying the patches it sends. Because patches preserve the identity of everything that
 * did not change, selectors below re-render a component only when the slice it
 * reads actually moved.
 */
const useMirror = create<{ state: BrowserState | null }>(() => ({ state: null }));

/** Loads the initial snapshot and starts following patches. Call once at startup. */
export async function connectState(): Promise<void> {
  let version = -1;
  let buffered: { version: number; patches: StatePatch[] }[] | null = [];

  const apply = (patchVersion: number, patches: StatePatch[]) => {
    if (patchVersion <= version) return;
    version = patchVersion;
    useMirror.setState(({ state }) => (state ? { state: applyPatches(state, patches) } : {}));
  };

  // Listen first and buffer, so nothing sent while the snapshot is in flight is lost.
  bridge.on('state.patch', (patchVersion, patches) => {
    if (buffered) buffered.push({ version: patchVersion, patches });
    else apply(patchVersion, patches);
  });

  const snapshot = await request('state.snapshot');
  version = snapshot.version;
  useMirror.setState({ state: snapshot.state });

  const pending = buffered;
  buffered = null;
  for (const entry of pending) apply(entry.version, entry.patches);
}

/** Reads a slice of browser state. Only call after `connectState` has resolved. */
export function useBrowser<T>(selector: (state: BrowserState) => T): T {
  return useMirror((mirror) => {
    if (!mirror.state) throw new Error('State is not connected yet');
    return selector(mirror.state);
  });
}

export function useWindow<T>(selector: (window: WindowState) => T): T {
  return useBrowser((state) => {
    const window = state.windows[bridge.windowId];
    if (!window) throw new Error(`Window ${bridge.windowId} is not in state`);
    return selector(window);
  });
}

/** Current state outside React (event handlers, effects). */
export function getBrowserState(): BrowserState {
  const { state } = useMirror.getState();
  if (!state) throw new Error('State is not connected yet');
  return state;
}
