import { tabsOfSpace, visibleTabIds } from '../selectors';
import type { BrowserState, TabId, WindowId } from '../types';

/**
 * Chooses the tab a window should show when `leaving` goes away.
 *
 * In order: the tab below it in its list, the tab above it, then the most
 * recently used tab of the space that is already loaded. Sleeping tabs are
 * never chosen as a fallback — closing a tab should not start loading another
 * one the user did not ask for — so the answer can be `null` (empty window).
 */
export function pickSuccessor(
  state: BrowserState,
  windowId: WindowId,
  leaving: TabId,
): TabId | null {
  const window = state.windows[windowId];
  const space = window ? state.spaces[window.spaceId] : undefined;
  if (!window || !space) return null;

  const takenElsewhere = new Set<TabId>();
  for (const other of Object.values(state.windows)) {
    if (other.id === windowId) continue;
    for (const id of visibleTabIds(state, other.id)) takenElsewhere.add(id);
  }
  const usable = (id: TabId | undefined): id is TabId =>
    id !== undefined && id !== leaving && state.tabs[id] !== undefined && !takenElsewhere.has(id);

  const index = space.tabs.indexOf(leaving);
  if (index >= 0) {
    const below = space.tabs[index + 1];
    if (usable(below)) return below;
    const above = space.tabs[index - 1];
    if (usable(above)) return above;
  }

  const loaded = tabsOfSpace(state, space)
    .filter(usable)
    .filter((id) => state.tabs[id]?.status !== 'asleep')
    .sort((a, b) => (state.tabs[b]?.lastActiveAt ?? 0) - (state.tabs[a]?.lastActiveAt ?? 0));
  return loaded[0] ?? null;
}
