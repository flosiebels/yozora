/**
 * Sound and video playing in a tab that is not on screen: which tab the
 * sidebar's player is for.
 *
 * A tab is a media tab once it has made a sound. Silent video (a muted clip
 * above an article, an ad) never counts, or every other page would qualify.
 */

import { windowShowing } from './selectors';
import type { BrowserState, Tab, WindowId } from './types';

/**
 * The tab the player in a window's sidebar is for: one that is playing or was
 * paused, and that no window is showing. A playing tab comes before a
 * paused one, and the one last looked at before the others.
 */
export function backgroundMediaTab(state: BrowserState, windowId: WindowId): Tab | undefined {
  if (!state.windows[windowId]) return undefined;
  // Not on screen in this window or any other: one that is has its own controls.
  const candidates = Object.values(state.tabs).filter(
    (tab) =>
      tab.media !== null && windowShowing(state, tab.id) === undefined && !isPrivate(state, tab),
  );
  candidates.sort(
    (a, b) =>
      Number(b.media === 'playing') - Number(a.media === 'playing') ||
      b.lastActiveAt - a.lastActiveAt,
  );
  return candidates[0];
}

/** A private window's tabs are its own business; they are not shown elsewhere. */
function isPrivate(state: BrowserState, tab: Tab): boolean {
  return state.profiles[tab.profileId]?.ephemeral === true;
}
