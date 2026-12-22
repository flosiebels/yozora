// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Imports use the archived browser source, after the test host is ready.
import {createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {App as Shell} from '@ui/shell/App';
import {App as Overlay} from '@ui/overlay/App';
import {Scrim} from '@ui/overlay/Scrim';
import '@ui/tab/App';
import {Settings} from '@ui/tab/Settings';
import {Archive} from '@ui/tab/Archive';
import {Whiteboards} from '@ui/tab/whiteboard/Whiteboards';
import {Welcome} from '@ui/tab/Welcome';
import {useResolvedTheme, useThemeVariables} from '@ui/common/theme';
import {connectState} from '@ui/common/state';
import '@ui/common/styles/base.css';

const params = new URLSearchParams(location.search);
function Page() {
  useThemeVariables(useResolvedTheme());
  const pages = {settings: Settings, archive: Archive, whiteboards: Whiteboards,
    board: Whiteboards, welcome: Welcome};
  return h('main', {className: 'own-page'}, h(pages[params.get('scene')]));
}

async function start() {
  await connectState();
  const views = {frame: Shell, overlay: Overlay, scrim: Scrim, page: Page};
  createRoot(document.querySelector('#root')).render(h(views[params.get('view')]));
}
start();
