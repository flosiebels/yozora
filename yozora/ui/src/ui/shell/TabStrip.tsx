import { LAYOUT, LITTLE_FIELD } from '@model/layout';
import { tabTitle } from '@model/selectors';
import type { TabId } from '@model/types';
import { Moon, Plus, Volume2, VolumeX, X } from 'lucide-react';
import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  type WheelEvent,
} from 'react';
import { send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser, useWindow } from '../common/state';
import { DownloadsButton } from '../sidebar/DownloadsButton';
import { beginDrag } from '../sidebar/drag';
import { groupSplits } from '../sidebar/TabList';
import '../sidebar/drag.css';
import './TabStrip.css';

const NONE: TabId[] = [];

/**
 * The row of tabs across the top of a private window, which has no sidebar
 * to list them in: the window's tabs from left to right, the newest last,
 * and after them the button that opens another. Whatever of the row is not
 * a tab moves the window. A window with no page has one tab all the same,
 * for the new tab it is on.
 *
 * It is the sidebar's list of tabs laid on its side: a press goes to a tab,
 * a drag puts it elsewhere in the row, the middle button closes it, and its
 * menu is the same. Tabs get narrower as they get more, down to their icons;
 * after that the row scrolls, and keeps the tab in front in sight.
 */
export function TabStrip() {
  const spaceId = useWindow((window) => window.spaceId);
  const fullscreen = useWindow((window) => window.fullscreen);
  const front = useWindow((window) => window.activeTabId);
  const opening = useWindow((window) => window.commandBar?.mode === 'new-tab');
  const tabs = useBrowser((state) => state.spaces[spaceId]?.tabs ?? NONE);
  // Which split each tab is in, as one string so the selector's result is stable.
  const splitKey = useBrowser((state) =>
    (state.spaces[spaceId]?.tabs ?? NONE).map((id) => state.tabs[id]?.splitId ?? '').join(','),
  );
  const rows = useMemo(() => groupSplits(tabs, splitKey.split(',')), [tabs, splitKey]);

  // A press on the row moves keyboard focus into this view. It is handed
  // back to the page afterwards, as the sidebar does.
  const returnFocusToPage = () => {
    setTimeout(() => {
      if (!(document.activeElement instanceof HTMLInputElement)) send('window.focusPage');
    });
  };

  // A wheel that only turns up and down still moves along the row.
  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.currentTarget.scrollLeft += event.deltaY;
    }
  };

  return (
    <div
      className="tab-strip"
      style={{
        // The window's own buttons are at the head of the row, except in
        // fullscreen, where they are in the system's title bar.
        left: fullscreen ? LAYOUT.gap : LITTLE_FIELD.left,
        right: LAYOUT.gap,
        height: LAYOUT.tabStripHeight,
      }}
      onPointerUp={returnFocusToPage}
    >
      <div
        className="tab-strip-tabs"
        role="tablist"
        aria-orientation="horizontal"
        data-drop-list="tabs"
        data-drop-axis="x"
        data-space-id={spaceId}
        onWheel={onWheel}
      >
        {rows.length === 0 && <EmptyTab />}
        {rows.map((row) =>
          row.split === null ? (
            <StripTab key={row.tabId} tabId={row.tabId} />
          ) : (
            <div
              key={row.split}
              className="tab-strip-split"
              data-selected={(front !== null && row.tabIds.includes(front)) || undefined}
              // How many tabs it stands for, so that it gets no narrower than they can.
              style={{ '--tab-strip-parts': row.tabIds.length } as CSSProperties}
            >
              {row.tabIds.map((tabId) => (
                <StripTab key={tabId} tabId={tabId} />
              ))}
            </div>
          ),
        )}
      </div>
      <button
        type="button"
        className="tab-strip-new no-drag"
        aria-label="New Tab"
        title="New Tab (⌘T)"
        // With no tab in the row, the one that stands for a new tab is that tab.
        data-open={(opening && rows.length > 0) || undefined}
        onClick={() => send('window.openCommandBar', 'new-tab')}
      >
        <Plus />
      </button>
      <div className="tab-strip-room" />
      <DownloadsButton />
    </div>
  );
}

/**
 * The tab of a window that has no page: the new tab the window is on, which
 * becomes the page that is opened next. A press on it asks for an address;
 * closing it closes the window, as closing the last tab would.
 */
function EmptyTab() {
  return (
    <div
      className="tab-strip-tab no-drag"
      role="tab"
      tabIndex={0}
      aria-selected
      data-selected
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest('button')) return;
        send('window.openCommandBar', 'new-tab');
      }}
    >
      <span className="favicon">
        <Moon className="favicon-fallback" />
      </span>
      <span className="tab-strip-title">New Tab</span>
      <button
        type="button"
        className="tab-strip-button tab-strip-close"
        aria-label="Close window"
        onClick={() => send('actions.run', 'window.close')}
      >
        <X />
      </button>
    </div>
  );
}

/** One tab in the row: a page of its own, or one of those side by side in a split. */
function StripTab({ tabId }: { tabId: TabId }) {
  const tab = useBrowser((state) => state.tabs[tabId]);
  const selected = useWindow((window) => window.activeTabId === tabId);
  const element = useRef<HTMLDivElement>(null);

  // In a row with more tabs than room, the one in front is brought into sight.
  useLayoutEffect(() => {
    const own = element.current;
    const row = own?.closest<HTMLElement>('.tab-strip-tabs');
    if (!selected || !own || !row) return;
    const here = own.getBoundingClientRect();
    const all = row.getBoundingClientRect();
    if (here.left < all.left) row.scrollLeft -= all.left - here.left;
    else if (here.right > all.right) row.scrollLeft += here.right - all.right;
  }, [selected]);

  if (!tab) return null;
  const title = tabTitle(tab);

  const onPointerDown = (event: PointerEvent) => {
    // Select on press, not release: it makes switching tabs feel immediate.
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    send('tabs.activate', tabId);
    beginDrag(event.nativeEvent, tabId);
  };

  const onAuxClick = (event: MouseEvent) => {
    if (event.button === 1) send('tabs.close', tabId);
  };

  return (
    <div
      ref={element}
      className="tab-strip-tab no-drag"
      role="tab"
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      data-node-id={tabId}
      data-selected={selected || undefined}
      data-loading={tab.status === 'loading' || undefined}
      title={title}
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
      {(tab.audible || tab.muted) && (
        <button
          type="button"
          className="tab-strip-button tab-strip-audio"
          aria-label={tab.muted ? 'Unmute tab' : 'Mute tab'}
          onClick={() => send('tabs.setMuted', tabId, !tab.muted)}
        >
          {tab.muted ? <VolumeX /> : <Volume2 />}
        </button>
      )}
      <span className="tab-strip-title">{title}</span>
      <button
        type="button"
        className="tab-strip-button tab-strip-close"
        aria-label="Close tab"
        onClick={() => send('tabs.close', tabId)}
      >
        <X />
      </button>
    </div>
  );
}
