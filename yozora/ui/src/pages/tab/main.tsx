// First, and before anything of the interface: the interface reads
// `window.yozora` as soon as its own modules load.
import './bridge';
import '@ui/common/styles/base.css';
import { connectState } from '@ui/common/state';
import { App } from '@ui/tab/App';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('The page has nowhere to be drawn');

await connectState();

// A page of Yozora's own in a tab: its settings. It is a tab like any other
// to Chromium; what it shows and does goes through the window's shell.
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
