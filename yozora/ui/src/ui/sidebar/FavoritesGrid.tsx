import { activeSpace, tabTitle } from '@model/selectors';
import { DEFAULT_PROFILE_ID, type TabId } from '@model/types';
import { faviconSrc } from '@model/url';
import { VolumeX } from 'lucide-react';
import type { CSSProperties, MouseEvent, PointerEvent } from 'react';
import { bridge, send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser } from '../common/state';
import { beginDrag, useDragging } from './drag';
import './FavoritesGrid.css';

const NO_FAVORITES: TabId[] = [];

/**
 * The grid of favorite sites at the top of the sidebar. Favorites are tabs
 * like any other, but they belong to the profile rather than one space, so
 * they are there whichever space you are in.
 */
export function FavoritesGrid() {
  const profileId = useBrowser(
    (state) => activeSpace(state, bridge.windowId)?.profileId ?? DEFAULT_PROFILE_ID,
  );
  const favorites = useBrowser((state) => state.profiles[profileId]?.favorites ?? NO_FAVORITES);
  const dragging = useDragging();

  if (favorites.length === 0) {
    // Nothing to show — except, mid-drag, somewhere to drop the first favorite.
    if (!dragging) return null;
    // It floats over the space header rather than taking room of its own: rows
    // must not move under the pointer the instant a drag begins.
    return (
      <div className="favorites-anchor">
        <div className="favorites-empty squircle" data-drop-list="favorites">
          Drop here to add to Favorites
        </div>
      </div>
    );
  }

  return (
    <div className="favorites no-drag" data-drop-list="favorites">
      {favorites.map((tabId) => (
        <FavoriteTile key={tabId} tabId={tabId} />
      ))}
    </div>
  );
}

function FavoriteTile({ tabId }: { tabId: TabId }) {
  const tab = useBrowser((state) => state.tabs[tabId]);
  const selected = useBrowser((state) => state.windows[bridge.windowId]?.activeTabId === tabId);
  if (!tab) return null;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    send('tabs.activate', tabId);
    beginDrag(event.nativeEvent, tabId);
  };
  const onAuxClick = (event: MouseEvent) => {
    if (event.button === 1) send('tabs.close', tabId);
  };

  // The selected tile glows with its own icon's colours: the icon itself,
  // enlarged and blurred, shows as a ring around the tile's plate.
  const icon = faviconSrc(tab.favicon);
  const style = { '--tile-icon': icon ? `url("${icon}")` : 'none' } as CSSProperties;

  return (
    <div
      className="favorite squircle"
      role="tab"
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      aria-label={tabTitle(tab)}
      title={tabTitle(tab)}
      data-node-id={tabId}
      data-selected={selected || undefined}
      data-loading={tab.status === 'loading' || undefined}
      style={style}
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
      {tab.muted && (
        <span className="favorite-badge">
          <VolumeX />
        </span>
      )}
    </div>
  );
}
