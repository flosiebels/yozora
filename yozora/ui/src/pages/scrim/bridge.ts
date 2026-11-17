/**
 * The scrim page's bridge: the shell's, asked across the window, as the
 * overlay's is (`overlay/bridge.ts`).
 */
import { remoteBridge, windowChannel } from '@host/channel';
import { WINDOW_ID } from '@host/ids';

Object.defineProperty(globalThis, 'yozora', {
  value: await remoteBridge(windowChannel(), {
    windowId: WINDOW_ID,
    surface: 'scrim',
    platform: 'darwin',
  }),
});
