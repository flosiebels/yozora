import { useRef, type WheelEvent } from 'react';
import { send } from '../common/bridge';
import { AddressField } from './AddressField';
import { BuildNote } from './BuildNote';
import { ExtensionBar } from './ExtensionBar';
import { FavoritesGrid } from './FavoritesGrid';
import { HoveredLink } from './HoveredLink';
import { MediaBar } from './MediaBar';
import { SidebarFooter } from './SidebarFooter';
import { SpaceStrip } from './SpaceStrip';
import { TopBar } from './TopBar';
import './Sidebar.css';
import './drag.css';

/** Horizontal scroll distance that counts as a swipe to the next space. */
const SWIPE_DISTANCE = 70;

/**
 * The sidebar: everything that is not the page.
 *
 * Rendered docked by the shell and, in compact mode, floating by the overlay —
 * the component is the same in both, only its container differs.
 */
export function Sidebar() {
  const swipe = useRef({ distance: 0, lastEvent: 0, lockedUntil: 0 });

  // A two-finger sideways swipe over the sidebar moves between spaces.
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) < Math.abs(event.deltaY) * 1.5) return;
    const state = swipe.current;
    const now = performance.now();
    // After a switch, ignore the rest of the gesture and its inertia.
    if (now < state.lockedUntil) {
      state.lockedUntil = now + 220;
      return;
    }
    if (now - state.lastEvent > 200) state.distance = 0;
    state.lastEvent = now;
    state.distance += event.deltaX;
    if (Math.abs(state.distance) < SWIPE_DISTANCE) return;

    send('actions.run', state.distance > 0 ? 'space.next' : 'space.previous');
    state.distance = 0;
    state.lockedUntil = now + 450;
  };

  // Clicking a button in the sidebar moves keyboard focus into this view. Hand
  // it back to the page afterwards, unless the click was into a text field.
  const returnFocusToPage = () => {
    setTimeout(() => {
      if (!(document.activeElement instanceof HTMLInputElement)) send('window.focusPage');
    });
  };

  return (
    <nav className="sidebar" onWheel={onWheel} onPointerUp={returnFocusToPage}>
      <TopBar />
      <AddressField />
      <ExtensionBar />
      <FavoritesGrid />
      <SpaceStrip />
      <MediaBar />
      <HoveredLink />
      <BuildNote />
      <SidebarFooter />
    </nav>
  );
}
