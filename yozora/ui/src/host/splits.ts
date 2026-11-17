import { dissolveSplit } from '@model/tabs/tree';
import type { BrowserState, SplitId, TabId } from '@model/types';

/** Two tabs Chromium shows side by side, by Yozora's ids for them. */
export interface FoundSplit {
  id: SplitId;
  /** In the order they are shown. */
  tabIds: TabId[];
  /** The part of the width the first takes. */
  ratio: number;
}

/** No pane is drawn narrower than this part of the width, whatever Chromium says. */
const NARROWEST = 0.1;

/** A split's sizes for the part of the width its first pane takes. */
export function sizesFor(ratio: number): [number, number] {
  const first = Number.isFinite(ratio) ? Math.min(1 - NARROWEST, Math.max(NARROWEST, ratio)) : 0.5;
  return [first, 1 - first];
}

/**
 * Makes the state's splits those Chromium has.
 *
 * Which pages are side by side is Chromium's to say: it shows them, restores
 * them with a session, and ends a split of its own accord when one of the two
 * goes. The sidebar follows: the two are one row there, so the second is
 * brought next to the first.
 *
 * A split has to be of two ordinary tabs of one space to be one in the
 * sidebar. Chromium may bring back one that is not (the two were moved apart
 * while it was not looking); such a split is left out, and one tab of each is
 * returned for it to be ended there too.
 */
export function syncSplits(state: BrowserState, found: FoundSplit[]): TabId[] {
  const refused: TabId[] = [];
  const kept = new Set<SplitId>();

  for (const { id, tabIds, ratio } of found) {
    const [first, second] = tabIds.map((tabId) => state.tabs[tabId]);
    const list = first?.spaceId ? state.spaces[first.spaceId]?.tabs : undefined;
    const fits =
      tabIds.length === 2 &&
      first !== undefined &&
      second !== undefined &&
      first.placement === 'tab' &&
      second.placement === 'tab' &&
      first.spaceId === second.spaceId &&
      list !== undefined;
    if (!fits || !first || !second || !list) {
      const known = tabIds.find((tabId) => state.tabs[tabId] !== undefined);
      if (known) refused.push(known);
      continue;
    }

    kept.add(id);
    state.splits[id] = { id, tabIds: [first.id, second.id], sizes: sizesFor(ratio) };
    first.splitId = id;
    second.splitId = id;

    // One row in the sidebar, in the order of the panes, where the first is.
    const from = list.indexOf(second.id);
    if (from >= 0 && list.indexOf(first.id) >= 0 && from !== list.indexOf(first.id) + 1) {
      list.splice(from, 1);
      list.splice(list.indexOf(first.id) + 1, 0, second.id);
    }
  }

  for (const split of Object.values(state.splits)) {
    if (!kept.has(split.id)) dissolveSplit(state, split.id);
  }
  for (const tab of Object.values(state.tabs)) {
    if (tab.splitId && !state.splits[tab.splitId]) tab.splitId = null;
  }
  return refused;
}
