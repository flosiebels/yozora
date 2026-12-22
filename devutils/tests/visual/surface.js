// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Replace just the Mojo transport. The preview binary uses the same
// layout and control builders as the running browser.
export * from './testpage.js';
const scenes = await (await fetch('data.json')).json();
const params = new URLSearchParams(location.search);
const surface = params.get('view');
const initial = params.get('scene');
let paint;
export class SurfaceClientCallbackRouter {
  paint = {addListener(fn) {paint = fn;}};
  $ = {bindNewPipeAndPassRemote() {}};
}

function show(name) {
  paint(JSON.stringify(scenes[name][surface]));
}
window.showWork = () => show('work');
window.showScene = show;
window.events = [];
export const SurfaceHandler = {getRemote: () => ({
  activate(event) {
    window.events.push(event);
    if (event.name === 'extensions') show('extensions');
    if (initial === 'results' && event.name === 'query' && event.text === 'exa') show('results');
  },
  watch() {
    show(({swipe: 'tabs', extensions: 'installed', results: 'newtab'})[initial] ?? initial);
  },
})};
