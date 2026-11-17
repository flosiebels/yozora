/**
 * The overlay page's bridge: the shell's, asked across the window.
 *
 * The shell page holds the state and talks to Chromium. This page only
 * draws, so its `window.yozora` passes every call on to the shell and hears
 * the state's changes from it (`host/channel.ts`).
 */
import { remoteBridge, windowChannel } from '@host/channel';
import { WINDOW_ID } from '@host/ids';

Object.defineProperty(globalThis, 'yozora', {
  value: await remoteBridge(windowChannel(), {
    windowId: WINDOW_ID,
    surface: 'overlay',
    platform: 'darwin',
  }),
});
