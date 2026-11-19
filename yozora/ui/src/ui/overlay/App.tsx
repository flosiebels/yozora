import type { Rect } from '@model/layout';
import { type OverlaySurfaces, overlayBounds, overlaySurfaces } from '@model/overlay';
import { useEffect, useMemo, useRef } from 'react';
import { bridge } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import { useResolvedTheme, useThemeVariables } from '../common/theme';
import { CapturePicker } from './CapturePicker';
import { CommandBar } from './CommandBar';
import { FindBar } from './FindBar';
import { FloatingSidebar } from './FloatingSidebar';
import { LittleField } from './LittleField';
import { Notices } from './Notices';
import { QuitDialog } from './QuitDialog';
import { ThemeEditor } from './ThemeEditor';
import { Toasts } from './Toasts';
import './App.css';

interface Geometry {
  bounds: Rect | null;
  surfaces: OverlaySurfaces;
}

/** Where this view sits in the window and where each surface goes, as the host computed it. */
function useGeometry(): Geometry {
  // Selected as a string: the rectangles are rebuilt on every state change,
  // and comparing text is the cheapest way to notice they have not moved.
  const encoded = useBrowser((state) =>
    JSON.stringify({
      bounds: overlayBounds(state, bridge.windowId),
      surfaces: overlaySurfaces(state, bridge.windowId),
    }),
  );
  return useMemo(() => JSON.parse(encoded) as Geometry, [encoded]);
}

/**
 * Everything that floats above the page. The overlay is a separate,
 * transparent view that the host sizes to exactly what is showing here.
 */
export function App() {
  useThemeVariables(useResolvedTheme());
  const { bounds, surfaces } = useGeometry();
  const width = useWindow((window) => window.width);
  const height = useWindow((window) => window.height);
  const commandBar = useWindow((window) => window.commandBar);
  const find = useWindow((window) => window.find);
  const toasts = useWindow((window) => window.toasts);
  const notices = useWindow((window) => window.notices);
  const themeEditor = useWindow((window) => window.themeEditor);
  const hidden = useWindow((window) => window.sidebar.hidden);
  const lastHidden = useRef(hidden);
  const toggled = lastHidden.current !== hidden;
  useEffect(() => {
    lastHidden.current = hidden;
  }, [hidden]);

  return (
    <>
      {/* Unmounting on close and keying on mode gives every opening a fresh state.
          A little window has a plain field in its bar in the command bar's place. */}
      {commandBar &&
        (surfaces.littleField ? (
          <LittleField key={commandBar.mode} rect={surfaces.littleField} {...commandBar} />
        ) : (
          <CommandBar key={commandBar.mode} {...commandBar} />
        ))}
      {themeEditor && <ThemeEditor key={themeEditor} spaceId={themeEditor} />}
      {surfaces.quit && <QuitDialog />}
      {/* Surfaces are placed in window coordinates; the stage is shifted so
          that those line up, wherever in the window this view happens to be. */}
      <div
        className="overlay-stage"
        style={{ left: -(bounds?.x ?? 0), top: -(bounds?.y ?? 0), width, height }}
      >
        {surfaces.capture && <CapturePicker rect={surfaces.capture} />}
        {surfaces.sidebar && <FloatingSidebar rect={surfaces.sidebar} instant={toggled} />}
        {find && surfaces.find && <FindBar rect={surfaces.find} find={find} />}
        {surfaces.notices && <Notices rect={surfaces.notices} notices={notices} />}
        {surfaces.toasts && <Toasts rect={surfaces.toasts} toasts={toasts} />}
      </div>
    </>
  );
}
