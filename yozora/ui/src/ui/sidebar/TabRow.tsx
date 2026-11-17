import { isAwayFromHome, tabTitle } from '@model/selectors';
import type { TabId } from '@model/types';
import { CornerUpLeft, Minus, Volume2, VolumeX, X } from 'lucide-react';
import type { MouseEvent, PointerEvent } from 'react';
import { bridge, send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { InlineEdit } from '../common/InlineEdit';
import { useBrowser, useWindow } from '../common/state';
import { beginDrag } from './drag';
import './TabRow.css';

interface TabRowProps {
  tabId: TabId;
  /** Nesting level inside folders; indents the row. */
  depth?: number;
}

/** One tab in the sidebar: an ordinary tab, or a pinned one. */
export function TabRow({ tabId, depth = 0 }: TabRowProps) {
  const tab = useBrowser((state) => state.tabs[tabId]);
  const selected = useBrowser((state) => state.windows[bridge.windowId]?.activeTabId === tabId);
  const editing = useWindow(
    (window) => window.editing?.type === 'tab' && window.editing.id === tabId,
  );
  if (!tab) return null;

  const pinned = tab.placement === 'pinned';
  const awake = tab.status !== 'asleep';
  const title = tabTitle(tab);

  const onPointerDown = (event: PointerEvent) => {
    // Select on press, not release: it makes switching tabs feel immediate.
    if (event.button !== 0 || (event.target as Element).closest('button, input')) return;
    send('tabs.activate', tabId);
    beginDrag(event.nativeEvent, tabId);
  };

  const onAuxClick = (event: MouseEvent) => {
    if (event.button === 1) send('tabs.close', tabId);
  };

  const finishRename = (value: string | null) => {
    if (value !== null) send('tabs.rename', tabId, value.trim() === tab.title ? null : value);
    send('window.setEditing', null);
  };

  return (
    <div
      className="tab-row squircle no-drag"
      role="tab"
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      data-node-id={tabId}
      data-selected={selected || undefined}
      data-loading={tab.status === 'loading' || undefined}
      style={depth > 0 ? { marginLeft: 2 + depth * 14 } : undefined}
      title={title}
      onPointerDown={onPointerDown}
      onAuxClick={onAuxClick}
      onContextMenu={() => send('tabs.showContextMenu', tabId)}
    >
      <Favicon icon={tab.favicon} profileId={tab.profileId} pageUrl={tab.url} dimmed={!awake} />
      {(tab.audible || tab.muted) && (
        <button
          type="button"
          className="tab-row-button tab-row-audio"
          aria-label={tab.muted ? 'Unmute tab' : 'Mute tab'}
          onClick={() => send('tabs.setMuted', tabId, !tab.muted)}
        >
          {tab.muted ? <VolumeX /> : <Volume2 />}
        </button>
      )}
      {editing ? (
        <InlineEdit value={title} label="Tab name" onDone={finishRename} />
      ) : (
        <span className="tab-row-title">{title}</span>
      )}
      {pinned && isAwayFromHome(tab) && (
        <button
          type="button"
          className="tab-row-button tab-row-hover"
          aria-label="Back to pinned page"
          title="Back to pinned page"
          onClick={() => send('tabs.goHome', tabId)}
        >
          <CornerUpLeft />
        </button>
      )}
      {/* A pinned tab is never removed by closing; the button unloads and resets it. */}
      {(!pinned || awake) && (
        <button
          type="button"
          className="tab-row-button tab-row-hover"
          aria-label={pinned ? 'Close and reset tab' : 'Close tab'}
          onClick={() => send('tabs.close', tabId)}
        >
          {pinned ? <Minus /> : <X />}
        </button>
      )}
    </div>
  );
}
