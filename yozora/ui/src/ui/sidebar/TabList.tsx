import type { NodeId, SpaceId, TabId } from '@model/types';
import { ArrowDown } from 'lucide-react';
import { useMemo } from 'react';
import { send } from '../common/bridge';
import { useBrowser } from '../common/state';
import { NewTabRow } from './NewTabRow';
import { PinnedList } from './PinnedList';
import { SplitRow } from './SplitRow';
import { TabRow } from './TabRow';
import './TabList.css';

const NONE: NodeId[] = [];

export type Row = { split: null; tabId: TabId } | { split: string; tabIds: TabId[] };

/** Runs of neighbouring tabs that share a split become one row. */
export function groupSplits(tabs: readonly TabId[], splitIds: readonly string[]): Row[] {
  const rows: Row[] = [];
  tabs.forEach((tabId, index) => {
    const split = splitIds[index] || null;
    const last = rows.at(-1);
    if (split && last?.split === split) last.tabIds.push(tabId);
    else if (split) rows.push({ split, tabIds: [tabId] });
    else rows.push({ split: null, tabId });
  });
  return rows;
}

/**
 * A space's scrolling contents: pinned tabs and folders, the divider, the
 * New Tab row, then ordinary tabs.
 */
export function TabList({ spaceId }: { spaceId: SpaceId }) {
  const pinned = useBrowser((state) => state.spaces[spaceId]?.pinned ?? NONE);
  const tabs = useBrowser((state) => state.spaces[spaceId]?.tabs ?? NONE);
  // Which split each tab is in, as one string so the selector's result is stable.
  const splitKey = useBrowser((state) =>
    (state.spaces[spaceId]?.tabs ?? NONE).map((id) => state.tabs[id]?.splitId ?? '').join(','),
  );
  const rows = useMemo(() => groupSplits(tabs, splitKey.split(',')), [tabs, splitKey]);

  return (
    <div className="tab-list">
      <div className="tab-list-section" data-drop-list="pinned" data-space-id={spaceId}>
        <PinnedList nodes={pinned} />
      </div>
      <div className="tab-list-divider">
        <span />
        {tabs.length > 0 && (
          <button
            type="button"
            className="tab-list-clear no-drag"
            title="Close all unpinned tabs"
            onClick={() => send('actions.run', 'tab.closeUnpinned')}
          >
            <ArrowDown />
            Clear
          </button>
        )}
      </div>
      <NewTabRow />
      <div
        className="tab-list-section"
        role="tablist"
        aria-orientation="vertical"
        data-drop-list="tabs"
        data-space-id={spaceId}
      >
        {rows.map((row) =>
          row.split === null ? (
            <TabRow key={row.tabId} tabId={row.tabId} />
          ) : (
            <SplitRow key={row.split} tabIds={row.tabIds} />
          ),
        )}
      </div>
    </div>
  );
}
