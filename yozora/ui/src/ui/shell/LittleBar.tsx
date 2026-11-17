import { LAYOUT } from '@model/layout';
import { tabTitle } from '@model/selectors';
import { displayUrl } from '@model/url';
import { CornerDownLeft } from 'lucide-react';
import { bridge, send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import { useBrowser, useWindow } from '../common/state';
import './LittleBar.css';

/**
 * The bar across the top of a little window: the window's buttons, what the
 * page is, and the one thing to do with it besides closing, which is to keep
 * it as a tab of the space the window was opened from.
 */
export function LittleBar() {
  const tab = useBrowser((state) => {
    const active = state.windows[bridge.windowId]?.activeTabId;
    return active ? state.tabs[active] : undefined;
  });
  const origin = useWindow((window) => window.origin);
  const space = useBrowser((state) => (origin ? state.spaces[origin] : undefined));

  return (
    <header className="little-bar drag" style={{ height: LAYOUT.littleBarHeight }}>
      {tab && (
        <div className="little-bar-page" title={tab.url}>
          <Favicon icon={tab.favicon} profileId={tab.profileId} pageUrl={tab.url} />
          <span className="little-bar-title">{tabTitle(tab)}</span>
          <span className="little-bar-host">{displayUrl(tab.url)}</span>
        </div>
      )}
      {tab && (
        <button
          type="button"
          className="little-bar-keep no-drag"
          title="Keep this page as a tab (⌘O)"
          onClick={() => send('actions.run', 'window.keepLittle')}
        >
          <CornerDownLeft />
          Open in {space ? `${space.icon} ${space.name}` : 'a Space'}
        </button>
      )}
    </header>
  );
}
