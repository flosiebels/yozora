import { tabTitle } from '@model/selectors';
import type { TabId } from '@model/types';
import { X } from 'lucide-react';
import type { MouseEvent, PointerEvent } from 'react';
import { send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser, useWindow } from '../common/state';
import { beginDrag } from './drag';
import './SplitRow.css';

/** Tabs shown side by side appear in the sidebar as one row, a segment per page. */
export function SplitRow({ tabIds }: { tabIds: readonly TabId[] }) {
  const activeTabId = useWindow((window) => window.activeTabId);
  const selected = activeTabId !== null && tabIds.includes(activeTabId);

  return (
    <div className="split-row squircle no-drag" data-selected={selected || undefined}>
      {tabIds.map((tabId) => (
        <SplitSegment key={tabId} tabId={tabId} focused={tabId === activeTabId} />
      ))}
    </div>
  );
}

function SplitSegment({ tabId, focused }: { tabId: TabId; focused: boolean }) {
  const tab = useBrowser((state) => state.tabs[tabId]);
  if (!tab) return null;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    send('tabs.activate', tabId);
    beginDrag(event.nativeEvent, tabId);
  };
  const onAuxClick = (event: MouseEvent) => {
    if (event.button === 1) send('tabs.close', tabId);
  };

  return (
    <div
      className="split-segment"
      role="tab"
      tabIndex={focused ? 0 : -1}
      aria-selected={focused}
      data-node-id={tabId}
      data-focused={focused || undefined}
      data-loading={tab.status === 'loading' || undefined}
      title={tabTitle(tab)}
      onPointerDown={onPointerDown}
      onAuxClick={onAuxClick}
      onContextMenu={() => send('tabs.showContextMenu', tabId)}
    >
      <Favicon
        icon={tab.favicon}
        profileId={tab.profileId}
        pageUrl={tab.url}
        dimmed={tab.status === 'asleep'}
      />
      <span className="split-segment-title">{tabTitle(tab)}</span>
      <button type="button" aria-label="Close tab" onClick={() => send('tabs.close', tabId)}>
        <X />
      </button>
    </div>
  );
}
