// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {SurfaceClientCallbackRouter, SurfaceHandler} from './yozora_page.mojom-webui.js';
import {applyChanges, paint, refreshBuildNote} from './paint.js';
import {gestures} from './gestures.js';

const root = document.querySelector('#root');
const client = new SurfaceClientCallbackRouter();
const handler = SurfaceHandler.getRemote();
function send(name, id = '', text = '', alternate = false, rect = {}) {
  const {x = 0, y = 0, width = 0, height = 0} = rect;
  handler.activate({name, id, text, alternate, x: Math.round(x), y: Math.round(y),
                    width: Math.round(width), height: Math.round(height)});
}

const repainted = gestures(root, send);
let frame;
function show() {
  if (!frame) return;
  paint(root, frame, send);
  repainted(frame);
}
client.paint.addListener(value => {
  const next = JSON.parse(value);
  next.controls = next.controls ? applyChanges(frame?.controls ?? [], next.controls) :
      frame.controls;
  if (!frame && location.pathname === '/shell.html') requestIdleCallback(importLayout);
  frame = next;
  show();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  show();
  if (location.pathname === '/shell.html') send('appearance');
});
handler.watch(client.$.bindNewPipeAndPassRemote());

// A window can stay open long enough to cross the build-age thresholds.
function refreshAge() {
  if (frame?.builtAt) refreshBuildNote(root, frame.builtAt);
}
window.addEventListener('focus', refreshAge);
setInterval(refreshAge, 60 * 60 * 1000);

// Import the last width and compact preference from pre-migration windows.
// Only the frame can do this. The controller ignores later copies. The first
// look at the storage waits for another process, so the window is drawn first.
function importLayout() {
  try {
    const saved = localStorage.getItem('yozora.window');
    if (saved && saved.length <= 16384) send('legacy-layout', '', saved);
  } catch {
    // Profile storage may be unavailable in a private window.
  }
}
