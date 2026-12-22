// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import type {SettingsHandlerInterface} from './yozora_page.mojom-webui.js';

// Welcome and Settings control the same switch in uBlock Origin. Wait for
// the extension to finish starting before accepting changes, and read again
// after a visit to its dashboard or a different window.
export function watchBlocker(
    handler: SettingsHandlerInterface,
    show: (on: boolean|null, saving: boolean) => void) {
  let delay = 250;
  let timer = 0;
  let saving = false;
  let request = 0;
  let current: boolean|null = null;
  const refresh = async () => {
    window.clearTimeout(timer);
    if (document.hidden || saving) return;
    const latest = ++request;
    const {known, on} = await handler.getBlockerUpdates().catch(
        () => ({known: false, on: false}));
    if (latest !== request) return;
    current = known ? on : null;
    show(current, false);
    if (known) {
      delay = 250;
    } else {
      timer = window.setTimeout(refresh, delay);
      delay = Math.min(5000, delay * 2);
    }
  };
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  void refresh();
  return {
    async set(on: boolean) {
      if (current === null || saving) return false;
      const latest = ++request;
      saving = true;
      show(on, true);
      const {done} = await handler.setBlockerUpdates(on).catch(
          () => ({done: false}));
      if (latest !== request) return false;
      saving = false;
      if (done) current = on;
      show(current, false);
      if (!done) void refresh();
      return done;
    },
    disconnect() {
      ++request;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    },
  };
}
