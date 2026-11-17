// First, and before anything of the interface: the interface reads
// `window.yozora` as soon as its own modules load.
import './bridge';
import '@ui/common/styles/base.css';
import { connectState } from '@ui/common/state';
import { Scrim } from '@ui/overlay/Scrim';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('The scrim has nowhere to be drawn');

await connectState();

// What lies between a page and a peek over it: the dimming, and the peek's buttons beside the card. Chromium
// shows this page above its own page view and below the peeked page, over
// the place of the web page, for as long as there is a peek.
createRoot(root).render(
  <StrictMode>
    <Scrim />
  </StrictMode>,
);
