import type { Rect } from '@model/layout';
import { overlayBounds } from '@model/overlay';
import { hasSidebar } from '@model/selectors';
import { useMemo } from 'react';
import { Background } from '../common/Background';
import { bridge, send } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import { useResolvedTheme, useThemeVariables } from '../common/theme';
import { useLayout } from '../common/useLayout';
import { Sidebar } from '../sidebar/Sidebar';
import { ContentFrame } from './ContentFrame';
import { LittleBar } from './LittleBar';
import { PrivateBar } from './PrivateBar';
import { SidebarResizer } from './SidebarResizer';
import './App.css';

/**
 * Where the overlay (the floating sidebar, the command bar, a toast) is over
 * this view right now, from the same function the host sizes it with.
 */
function useOverlayBounds(): Rect | null {
  // As text: the rectangle is rebuilt on every change of state.
  const encoded = useBrowser((state) => JSON.stringify(overlayBounds(state, bridge.windowId)));
  return useMemo(() => JSON.parse(encoded) as Rect | null, [encoded]);
}

/** The window frame: themed background, docked sidebar, and the cards under the pages. */
export function App() {
  const layout = useLayout();
  const theme = useResolvedTheme();
  useThemeVariables(theme);
  const focused = useWindow((window) => window.focused);
  const compact = useWindow((window) => window.sidebar.hidden && hasSidebar(window));
  // What a window without a sidebar has across the top: nothing over a page
  // that fills the window.
  const bar = useWindow((window) => (window.pageFullscreen ? null : window.kind));
  const docked = layout.sidebar.width > 0;
  const covered = useOverlayBounds();

  return (
    <div className="shell" data-focused={focused}>
      <Background theme={theme} />
      {docked && (
        <aside className="shell-sidebar" style={{ width: layout.sidebar.width }}>
          <Sidebar />
        </aside>
      )}
      {bar === 'little' && <LittleBar />}
      {bar === 'private' && <PrivateBar />}
      <ContentFrame layout={layout} />
      {docked && <SidebarResizer sidebarWidth={layout.sidebar.width} />}
      {/* Compact mode: touching the window's left edge brings the sidebar back, floating. */}
      {compact && (
        <div
          className="shell-edge"
          onPointerEnter={() => send('window.setSidebarFloating', true)}
        />
      )}
      {/* A part of the window that drags it does so through any view lying on
          top: the pointer never reaches what floats there. So whatever is
          under the overlay stops being such a part while it is. Last in the
          shell, because the last word on a spot is the one that counts. */}
      {covered && (
        <div
          className="shell-covered no-drag"
          style={{
            left: covered.x,
            top: covered.y,
            width: covered.width,
            height: covered.height,
          }}
        />
      )}
    </div>
  );
}
