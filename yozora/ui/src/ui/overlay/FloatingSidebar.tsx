import { LAYOUT, type Rect } from '@model/layout';
import { activeTab } from '@model/selectors';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { Background } from '../common/Background';
import { bridge, send } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import { useResolvedTheme } from '../common/theme';
import { useDragging } from '../sidebar/drag';
import { Sidebar } from '../sidebar/Sidebar';
import './FloatingSidebar.css';

/** How long the pointer may be away before the sidebar slides back out. */
const LINGER_MS = 150;
const SLIDE_OUT_MS = 150;
/** How far past the panel's edge the pointer still counts as being at it. */
const HOVER_MARGIN = 14;
/** The strip along the panel's right edge that resizes it; half in, half out. */
const RESIZER_WIDTH = 8;

/**
 * The sidebar in compact mode: the very same component as when docked, shown
 * as a panel floating over the page. It appears when the pointer reaches the
 * window's edge and leaves shortly after the pointer does.
 */
export function FloatingSidebar({ rect, instant }: { rect: Rect; instant: boolean }) {
  const theme = useResolvedTheme();
  // Mid-rename or mid-drag the pointer may wander; the panel must stay.
  const editing = useWindow((window) => window.editing !== null);
  const dragging = useDragging();
  const [resizing, setResizing] = useState(false);
  // An extension's panel hangs from its button in the sidebar, and the
  // pointer goes to the panel: the sidebar stays for as long as it is open.
  const panelOpen = useWindow((window) => window.extensionButtons.some((button) => button.open));
  const wasPanelOpen = useRef(panelOpen);
  const busy = editing || dragging || resizing || panelOpen;
  // With no tab in front there is no page to make room for: the panel stays.
  const pinned = useBrowser((state) => {
    const window = state.windows[bridge.windowId];
    return Boolean(window?.tabsRead) && activeTab(state, bridge.windowId) === undefined;
  });
  const held = useWindow((window) => window.sidebar.floating);
  const wasPinned = useRef(pinned);
  const hovered = useRef(false);
  const [skipSlideIn] = useState(instant);
  const [leaving, setLeaving] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const zone = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  const clearTimers = () => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  };

  const stay = () => {
    clearTimers();
    setLeaving(false);
  };

  const leave = (evenIfBusy = false) => {
    stay();
    if (pinned) return;
    if (busy && !evenIfBusy) return;
    timers.current = [
      setTimeout(() => setLeaving(true), LINGER_MS),
      // Tell the host only once the slide-out has played, so the view is not
      // hidden mid-animation.
      setTimeout(() => send('window.setSidebarFloating', false), LINGER_MS + SLIDE_OUT_MS),
    ];
  };

  useEffect(() => {
    if (pinned && !held) send('window.setSidebarFloating', true);
    if (wasPinned.current !== pinned) {
      for (const timer of timers.current) clearTimeout(timer);
      timers.current = [];
      setLeaving(false);
      if (!pinned && !hovered.current) {
        timers.current = [
          setTimeout(() => setLeaving(true), LINGER_MS),
          setTimeout(() => send('window.setSidebarFloating', false), LINGER_MS + SLIDE_OUT_MS),
        ];
      }
    }
    wasPinned.current = pinned;
  }, [pinned, held]);

  // The panel was put away with the pointer elsewhere: that is the pointer
  // having left, which went unremarked while the panel was open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the panel's going matters
  useEffect(() => {
    // Opened while the sidebar was already on its way out (the pointer left
    // for where the panel will be): it comes back.
    if (panelOpen && !wasPanelOpen.current) stay();
    if (wasPanelOpen.current && !panelOpen && !hovered.current) leave();
    wasPanelOpen.current = panelOpen;
  }, [panelOpen]);

  // Pending timers must not fire into a panel that is no longer there.
  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
    },
    [],
  );

  // ─── Its right edge, dragged, makes it wider or narrower ───────────────────
  //
  // The width is the sidebar's own: what is set here is what it has when it
  // is docked again.

  /** Where the pointer is across the window; this view may begin anywhere in it. */
  const acrossWindow = (event: PointerEvent) =>
    event.clientX - (zone.current?.getBoundingClientRect().left ?? 0);

  const onResizeStart = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing(true);
    stay();
  };

  const onResizeMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const width = acrossWindow(event) - rect.x;
    // One update per frame is as much as the screen can show.
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => send('window.setSidebarWidth', width));
  };

  const onResizeEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!resizing) return;
    setResizing(false);
    // Let go beyond the panel (it stops growing at its widest, the pointer
    // need not): that is the pointer having left, which went unremarked
    // while the edge was held.
    const across = acrossWindow(event);
    const inside =
      across >= 0 &&
      across <= rect.x + rect.width + HOVER_MARGIN &&
      event.clientY >= 0 &&
      event.clientY <= window.innerHeight;
    if (!inside) leave(true);
  };

  return (
    // The hover zone is a little wider than the panel: brushing past its edge
    // should not count as leaving.
    <div
      ref={zone}
      className="floating-sidebar-zone"
      style={{ width: rect.x + rect.width + HOVER_MARGIN }}
      onPointerEnter={() => {
        stay();
        hovered.current = true;
      }}
      onPointerLeave={() => {
        hovered.current = false;
        leave();
      }}
    >
      <div
        className="floating-sidebar"
        data-leaving={leaving || undefined}
        data-instant={skipSlideIn || undefined}
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      >
        <Background theme={theme} />
        <Sidebar />
      </div>
      <div
        className="floating-sidebar-resizer no-drag"
        data-resizing={resizing || undefined}
        style={{ left: rect.x + rect.width - RESIZER_WIDTH / 2, top: rect.y, height: rect.height }}
        onPointerDown={onResizeStart}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        onDoubleClick={() => send('window.setSidebarWidth', LAYOUT.sidebarDefaultWidth)}
      />
    </div>
  );
}
