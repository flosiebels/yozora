import { computeLayout, LAYOUT, type Layout } from '@model/layout';
import { paneSizes } from '@model/selectors';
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
  const little = useWindow((window) => window.kind === 'little');
  const panes = useBrowser((state) => paneSizes(state, bridge.windowId));

  return useMemo(
    () =>
      computeLayout({
        width,
        height,
        sidebarWidth,
        // A little window has no sidebar: as `layoutOf` has it.
        sidebarHidden: sidebarHidden || little,
        pageFullscreen,
        paneSizes: panes,
        topBar: little ? LAYOUT.littleBarHeight : 0,
      }),
    [width, height, sidebarWidth, sidebarHidden, pageFullscreen, panes, little],
  );
}
