import { LAYOUT, LITTLE_FIELD, littleFieldRect } from '@model/layout';
import { activeTab, tabTitle } from '@model/selectors';
import { displayUrl } from '@model/url';
import { CornerDownLeft, Search } from 'lucide-react';
import { bridge, send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser, useWindow } from '../common/state';
import '../common/LittleField.css';
import './LittleBar.css';

/**
 * The bar across the top of a little window: the window's buttons, a field
 * that says what the page is and takes an address or a search, and the one
 * thing to do with the page besides closing it, which is to keep it as a tab
 * of the space the window was opened from.
 *
 * The field is shown here and typed into in the overlay, which draws it over
 * this one (`ui/overlay/LittleField.tsx`): a press on it asks for that.
 */
export function LittleBar() {
  const tab = useBrowser((state) => activeTab(state, bridge.windowId));
  const origin = useWindow((window) => window.origin);
  const space = useBrowser((state) => (origin ? state.spaces[origin] : undefined));
  const width = useWindow((window) => window.width);
  // In the middle of the window, where the overlay draws it while it is typed into.
  const field = littleFieldRect(width, tab !== undefined);

  return (
    <header className="little-bar drag" style={{ height: LAYOUT.littleBarHeight }}>
      <button
        type="button"
        className="little-field little-bar-field no-drag"
        style={{ left: field.x, top: field.y, width: field.width, height: field.height }}
        title={tab ? tab.url : undefined}
        aria-label="Search or enter address"
        // With a page, what is typed replaces it; without one, it is the page.
        onClick={() => send('window.openCommandBar', tab ? 'edit-url' : 'new-tab')}
      >
        <span className="little-field-icon">
          {tab ? (
            <Favicon icon={tab.favicon} profileId={tab.profileId} pageUrl={tab.url} />
          ) : (
            <Search />
          )}
        </span>
        {tab ? (
          <>
            <span className="little-bar-title">{tabTitle(tab)}</span>
            <span className="little-bar-host">{displayUrl(tab.url)}</span>
          </>
        ) : (
          <span className="little-bar-placeholder">Search or enter address…</span>
        )}
      </button>
      {tab && (
        <button
          type="button"
          className="little-bar-keep no-drag"
          style={{ right: LITTLE_FIELD.right, maxWidth: LITTLE_FIELD.keep }}
          title="Keep this page as a tab (⌘O)"
          onClick={() => send('actions.run', 'window.keepLittle')}
        >
          <CornerDownLeft />
          <span>Open in {space ? `${space.icon} ${space.name}` : 'a Space'}</span>
        </button>
      )}
    </header>
  );
}
