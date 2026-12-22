// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// The C++ preview in frame_preview.cc builds these same scenes independently.
import '@ui/common/styles/base.css';
import {addTab, addWindow, makeState} from '@model/state/fixtures';
import {createSpace} from '@model/state/initial';

const params = new URLSearchParams(location.search);
const scene = params.get('scene');
const state = makeState();
const w = addWindow(state, '1', 't_a');
w.width = innerWidth;
w.height = innerHeight;
w.sidebar.width = 230;
state.system.dark = params.has('dark');
const first = state.spaces[w.spaceId];

if (scene !== 'default') {
  const work = createSpace({id: 's_b', name: 'Work', icon: '💼',
    theme: {colors: ['#2563eb', '#2dd4bf'], opacity: 0.5, grain: 0}});
  state.spaceOrder.push(work.id);
  state.spaces[work.id] = work;
  if (scene === 'theme') {
    first.theme = {colors: ['#7c5cff', '#f472b6', '#2563eb'], opacity: 0.5, grain: 0.3};
  }
  for (let i = 0; i < 5; i++) {
    addTab(state, 't_f' + i, {placement: 'favorite', title: 'Favorite ' + i, status: 'asleep'});
  }
  addTab(state, 't_p', {placement: 'pinned', title: 'Design notes', status: 'asleep'});
}
const a = addTab(state, 't_a', {
  title: 'Example Domain', url: 'https://example.com/', canGoBack: true,
});
if (scene !== 'default') {
  const b = addTab(state, 't_b', {
    title: 'A long title that should fade instead of truncating at the edge', audible: true,
  });
  if (scene === 'loading') b.status = 'loading';
  if (['split', 'second', 'edge', 'privatesplit'].includes(scene)) {
    const ratio = scene === 'edge' ? 0.12 : scene === 'second' ? 0.61 : 0.5;
    a.splitId = b.splitId = 'pair';
    state.splits.pair = {id: 'pair', tabIds: ['t_a', 't_b'], sizes: [ratio, 1 - ratio]};
    if (scene === 'second') {
      w.activeTabId = b.id;
      b.url = a.url;
    }
  }
  if (scene === 'media' || scene === 'paused') {
    b.media = scene === 'media' ? 'playing' : 'paused';
    b.audible = b.media === 'playing';
  }
  if (scene === 'work') {
    w.spaceId = 's_b';
    w.activeTabId = null;
  }
}
if (scene === 'compact' || scene === 'floating') {
  w.sidebar.hidden = true;
  w.sidebar.floating = scene === 'floating';
}
if (scene === 'emptycompact') {
  w.sidebar.hidden = true;
  w.activeTabId = null;
}
if (scene === 'narrow' || scene === 'wide') w.sidebar.width = scene === 'narrow' ? 169 : 500;
if (scene.startsWith('private')) {
  w.kind = 'private';
  first.name = 'Private';
  first.icon = '🕶️';
  first.theme = {colors: ['#17151c'], opacity: 0.8, grain: 0};
}
if (scene === 'privateempty') {
  first.tabs = [];
  w.activeTabId = null;
}
if (scene === 'privateopening') w.commandBar = {mode: 'new-tab', initialText: ''};
if (scene === 'privatepath') a.url = 'https://www.example.com/trip/ideas?q=ma%C3%B1ana';
if (scene.startsWith('little')) w.kind = 'little';
if (scene === 'littleorigin') {
  w.origin = 's_b';
  a.url = 'http://example.com:8080/the%20sky/tonight';
  first.theme = state.spaces.s_b.theme;
}
if (scene === 'littleempty') {
  w.activeTabId = null;
  w.commandBar = {mode: 'new-tab', initialText: ''};
}
if (['privatefield', 'littlefield', 'address'].includes(scene)) {
  w.commandBar = {mode: 'edit-url', initialText: 'example.com'};
}
if (scene === 'peek') w.peek = {tabId: 't_b'};
if (scene === 'fullscreen') w.pageFullscreen = true;
if (scene === 'newtab' || scene === 'results') w.commandBar = {mode: 'new-tab', initialText: ''};
if (scene === 'splitcommand') w.commandBar = {mode: 'split', initialText: ''};
if (scene === 'find' || scene === 'combined') w.find = {query: 'design', matches: 5, current: 1};
if (scene === 'quit') w.quitAsked = true;
if (scene === 'toast' || scene === 'combined') w.toasts = [{id: 'one', message: 'Copied URL'}];
if (scene === 'notice' || scene === 'combined') {
  w.notices = [{id: '1', tabId: 't_a', message: 'Permission required',
    full: 'Permission required', accept: 'Allow', cancel: 'Cancel',
    link: 'Learn more', closeable: true}];
}
if (scene === 'extensions' || scene === 'installed') {
  w.extensionButtons = ['Ad blocker', 'Notes'].map((title, i) => ({
    id: i ? 'b' : 'a', title, enabled: true, icon: '', hasPanel: true, open: false,
  }));
  state.settings.pinnedExtensions = ['a'];
}
if (scene === 'extensions' || scene === 'installed' || scene === 'privatedownload') {
  state.downloads = {d: {id: 'd', filename: 'File', status: 'progressing',
    receivedBytes: 100, totalBytes: 200, canOpen: false}};
  state.downloadOrder = ['d'];
}
if (scene === 'folder' || scene === 'closed') {
  state.folders.f_test = {id: 'f_test', name: 'Design', children: first.pinned,
    spaceId: first.id, collapsed: scene === 'closed'};
  first.pinned = ['f_test'];
}
if (scene === 'edit') w.editing = {type: 'tab', id: 't_a'};
if (scene === 'busy') {
  Object.assign(w.indicators, {
    camera: true, microphone: true, zoom: 125, zoomed: true, popupsBlocked: true,
  });
  a.bookmarked = a.readable = true;
}
if (['hovered', 'fresh', 'aging', 'stale'].includes(scene)) {
  w.hoveredUrl = 'https://example.com/today%27s%20news';
  const days = {fresh: 1, aging: 35, stale: 100}[scene];
  if (days) state.system.builtAt = Date.now() - (24 * days + 1) * 3600000;
}
if (scene === 'icons') {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQCXvxHwAEhgJqxWnx4QAAAABJRU5ErkJggg==';
  for (const id of ['t_a', 't_f0', 't_f3', 't_p']) state.tabs[id].favicon = pixel;
  state.tabs.t_f0.muted = true;
}
if (scene === 'capture') w.capture = 't_a';
if (scene === 'detached') w.focused = false;
if (scene === 'editor') w.themeEditor = w.spaceId;
if (scene === 'othereditor') w.themeEditor = 's_b';

const board = {id: 'sample', profileId: 'default', name: 'Untitled Whiteboard',
  items: [], createdAt: 1712345678901, updatedAt: 1712345678901};
if (params.get('view') === 'page') {
  const local = params.has('manual');
  Object.assign(state.system, {defaultBrowser: !local, chromeVersion: '159.0.8154.112',
    appVersion: '0.1.2', updatesItself: !local, builtAt: local ? Date.now() - 37 * 86400000 : null});
  Object.assign(state.settings, {shields: {known: true, updateLists: true},
    searchSuggestions: false, confirmToQuit: true, automaticUpdates: true,
    appIcon: 'sunset', littleWindows: false,
    linkRoutes: [{pattern: 'example.com', spaceId: 's_b'}]});
  state.settings.tabs.archiveAfterHours = 24;
  w.profileId = 'default';
  state.archived = [{id: 't_a', title: 'Notebook', url: 'https://example.com/',
    spaceId: first.id, profileId: 'default', archivedAt: 1712345678901}];
  state.whiteboards = scene === 'board' ? [{...board, count: 0}] : [];
}

let changed;
window.yozora = {
  windowId: '1', platform: 'darwin',
  async invoke(key, args) {
    if (key === 'state.snapshot') return {version: 0, state};
    if (key === 'whiteboards.read') return board;
    if (key === 'omnibox.query' && args === 'exa') {
      return [
        {id: 'site', kind: 'history', title: 'Example', detail: 'example.com', completion: 'example.com'},
        {id: 'typed', kind: 'search', title: 'exa', detail: 'Search with DuckDuckGo'},
        {id: 'action', kind: 'action', title: 'Export', detail: '⇧⌘E'},
        {id: 'switch', kind: 'tab', title: 'Example Domain', detail: 'Switch to Tab'},
        {id: 'saved', kind: 'bookmark', title: 'Example notes', detail: 'example.com/notes'},
      ];
    }
    if (key === 'settings.set') {
      changed(1, Object.entries(args).map(([name, value]) => ({
        op: 'replace', path: ['settings', name], value,
      })));
    }
    return [];
  },
  on(key, cb) {
    if (key === 'state.patch') changed = cb;
    return () => {};
  },
};
window.showWork = () => changed(1, [
  {op: 'replace', path: ['windows', '1', 'spaceId'], value: 's_b'},
  {op: 'replace', path: ['windows', '1', 'activeTabId'], value: null},
]);
window.showScene = name => {
  if (name === 'closed') changed(1, [
    {op: 'replace', path: ['folders', 'f_test', 'collapsed'], value: true},
  ]);
};
import('./render.js');
