import { computeLayout, type Layout } from '@model/layout';
import { hasSidebar, paneSizes, topBarOf } from '@model/selectors';
import { useMemo } from 'react';
import { bridge } from './bridge';
import { useBrowser, useWindow } from './state';

/**
 * This window's geometry, from the same function the host uses to place the web
 * views — so what the shell draws lines up with them to the pixel.
 */
export function useLayout(): Layout {
  const width = useWindow((window) => window.width);
  const height = useWindow((window) => window.height);
  const sidebarWidth = useWindow((window) => window.sidebar.width);
  const sidebarHidden = useWindow((window) => window.sidebar.hidden);
  const pageFullscreen = useWindow((window) => window.pageFullscreen);
  const sidebar = useWindow(hasSidebar);
  const topBar = useWindow(topBarOf);
  const panes = useBrowser((state) => paneSizes(state, bridge.windowId));

  return useMemo(
    () =>
      computeLayout({
        width,
        height,
        sidebarWidth,
        // A little window and a private one have no sidebar: as `layoutOf` has it.
        sidebarHidden: sidebarHidden || !sidebar,
        pageFullscreen,
        paneSizes: panes,
        topBar,
      }),
    [width, height, sidebarWidth, sidebarHidden, pageFullscreen, panes, sidebar, topBar],
  );
}
