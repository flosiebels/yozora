import { activeTab } from '@model/selectors';
import { ArrowLeft, ArrowRight, PanelLeft, RotateCw, X } from 'lucide-react';
import { bridge, send } from '../common/bridge';
import { IconButton } from '../common/IconButton';
import { useBrowser, useWindow } from '../common/state';
import './TopBar.css';

/** Window controls, the sidebar toggle and page navigation. */
export function TopBar() {
  const fullscreen = useWindow((window) => window.fullscreen);
  const compact = useWindow((window) => window.sidebar.hidden);
  const tabId = useWindow((window) => window.activeTabId);
  const canGoBack = useBrowser((state) => activeTab(state, bridge.windowId)?.canGoBack ?? false);
  const canGoForward = useBrowser(
    (state) => activeTab(state, bridge.windowId)?.canGoForward ?? false,
  );
  const loading = useBrowser((state) => activeTab(state, bridge.windowId)?.status === 'loading');

  // macOS draws its window buttons over our top-left corner; leave room for
  // them, except in fullscreen where they live in the system title bar.
  const reserveWindowButtons = bridge.platform === 'darwin' && !fullscreen;

  return (
    <div className="topbar drag">
      {reserveWindowButtons && <div className="topbar-window-buttons" />}
      {/* Docked, this tucks the sidebar away; floating, it docks it again. */}
      <IconButton
        label={compact ? 'Keep sidebar open' : 'Hide sidebar'}
        onClick={() => send('window.setSidebarHidden', !compact)}
      >
        <PanelLeft />
      </IconButton>
      <div className="topbar-space" />
      <IconButton
        label="Back"
        disabled={!tabId || !canGoBack}
        onClick={() => tabId && send('tabs.goBack', tabId)}
      >
        <ArrowLeft />
      </IconButton>
      <IconButton
        label="Forward"
        disabled={!tabId || !canGoForward}
        onClick={() => tabId && send('tabs.goForward', tabId)}
      >
        <ArrowRight />
      </IconButton>
      {loading ? (
        <IconButton label="Stop" onClick={() => tabId && send('tabs.stop', tabId)}>
          <X />
        </IconButton>
      ) : (
        <IconButton
          label="Reload"
          disabled={!tabId}
          onClick={() => tabId && send('tabs.reload', tabId)}
        >
          <RotateCw />
        </IconButton>
      )}
    </div>
  );
}
