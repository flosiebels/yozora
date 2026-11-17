// First, and before anything of the interface: the interface reads
// `window.yozora` as soon as its own modules load.
import './bridge';
import '@ui/common/styles/base.css';
import { connectState } from '@ui/common/state';
import { App } from '@ui/overlay/App';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('The overlay has nowhere to be drawn');

await connectState();

// What Yozora shows over the web page: the command bar, notices, the sidebar when it floats in. Chromium shows
// this page above its own page view, in the part of the window the shell
// names.
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
