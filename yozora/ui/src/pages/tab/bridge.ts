/**
 * The bridge of a page of Yozora's own that is shown in a tab: the shell's,
 * asked across the window, as the overlay asks it (`host/channel.ts`).
 *
 * The pages the browser makes for a window are told which window in their
 * address. A page in a tab is not: it was opened like any page. So it asks
 * the browser which window it is in.
 */
import { connectShell } from 'chromium:shell';
import { remoteBridge, windowChannel } from '@host/channel';
import { WINDOW_ID } from '@host/ids';

const { state } = await connectShell().handler.getWindowState();

Object.defineProperty(globalThis, 'yozora', {
  value: await remoteBridge(windowChannel(state.windowId), {
    windowId: WINDOW_ID,
    surface: 'tab',
    platform: 'darwin',
  }),
});
