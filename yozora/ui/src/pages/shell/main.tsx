// First, and before anything of the interface: see `host/install.ts`.
import { drawn, ready } from '@host/install';
import '@ui/common/styles/base.css';
import { connectState } from '@ui/common/state';
import { App } from '@ui/shell/App';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('The shell has nowhere to be drawn');

// The tabs are read before the first drawing, so that it is of them.
await ready;
await connectState();

// The window's shell: the space's colour, the sidebar, the card the page sits
// on. Chromium lays its own page view over the card, in the place
// `host/window.ts` reports.
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The page is put in its place once this has reached the screen, which is a
// frame after the next. A window that is out of sight draws no frames, so
// it does not wait for one for long.
requestAnimationFrame(() => requestAnimationFrame(drawn));
setTimeout(drawn, 300);
