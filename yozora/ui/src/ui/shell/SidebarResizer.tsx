import { LAYOUT } from '@model/layout';
import { type PointerEvent, useRef } from 'react';
import { send } from '../common/bridge';
import './SidebarResizer.css';

/** The draggable edge between the sidebar and the page. */
export function SidebarResizer({ sidebarWidth }: { sidebarWidth: number }) {
  const frame = useRef(0);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const width = event.clientX;
    // One update per frame is as much as the screen can show.
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => send('window.setSidebarWidth', width));
  };

  return (
    <div
      className="sidebar-resizer no-drag"
      style={{ left: sidebarWidth - 6 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onDoubleClick={() => send('window.setSidebarWidth', LAYOUT.sidebarDefaultWidth)}
    />
  );
}
