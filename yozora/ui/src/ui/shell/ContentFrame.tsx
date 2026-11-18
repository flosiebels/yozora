import { LAYOUT, type Layout, type Rect, resizePanes } from '@model/layout';
import { pageTopMovesWindow, paneSizes, visibleTabIds } from '@model/selectors';
import { type PointerEvent, useRef } from 'react';
import { bridge, send } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import './ContentFrame.css';

/**
 * What sits *under* the page views: a card per pane, giving each its shadow
 * and a background to show before the page has painted. In a split it also
 * rings the pane in use and puts a draggable divider in each gap. With no tab
 * open it draws the empty state instead.
 */
export function ContentFrame({ layout }: { layout: Layout }) {
  const activeIndex = useBrowser((state) =>
    visibleTabIds(state, bridge.windowId).indexOf(
      state.windows[bridge.windowId]?.activeTabId ?? '',
    ),
  );

  const topMovesWindow = useBrowser((state) => pageTopMovesWindow(state, bridge.windowId));

  if (layout.panes.length === 0) {
    const { x, y, width, height } = layout.content;
    return (
      <div className="content-empty drag" style={{ left: x, top: y, width, height }}>
        <p>
          Press <kbd>⌘</kbd>
          <kbd>T</kbd> to open a new tab
        </p>
      </div>
    );
  }

  const split = layout.panes.length > 1;

  return (
    <>
      {layout.panes.map((pane, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: panes are positional
          key={index}
          className="content-card"
          data-active={(split && index === activeIndex) || undefined}
          style={{
            left: pane.x,
            top: pane.y,
            width: pane.width,
            height: pane.height,
            borderRadius: layout.radius,
          }}
        />
      ))}
      {/* Lies under the page. The browser reads the mark and treats a drag
          on the page there as a window drag; a click still goes to the page. */}
      {topMovesWindow &&
        layout.panes.map((pane, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: panes are positional
            key={index}
            className="content-drag drag"
            style={{
              left: pane.x,
              top: pane.y,
              width: pane.width,
              height: Math.min(LAYOUT.pageDragBand, pane.height),
            }}
          />
        ))}
      {layout.panes.slice(0, -1).map((pane, index) => (
        <SplitDivider
          // biome-ignore lint/suspicious/noArrayIndexKey: dividers are positional
          key={index}
          index={index}
          content={layout.content}
          rect={{
            x: pane.x + pane.width,
            y: pane.y,
            width: LAYOUT.splitGap,
            height: pane.height,
          }}
        />
      ))}
    </>
  );
}

interface SplitDividerProps {
  /** The divider sits after pane `index`. */
  index: number;
  rect: Rect;
  content: Rect;
}

/** The gap between two panes of a split; drag it to resize them. */
function SplitDivider({ index, rect, content }: SplitDividerProps) {
  const tabId = useWindow((window) => window.activeTabId);
  const sizes = useBrowser((state) => paneSizes(state, bridge.windowId));
  const drag = useRef<{ startX: number; sizes: number[] } | null>(null);
  const frame = useRef(0);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, sizes: [...sizes] };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || !tabId) return;
    // Always measured from where the drag began, so rounding never accumulates.
    const usable = content.width - LAYOUT.splitGap * (start.sizes.length - 1);
    const next = resizePanes(start.sizes, index, (event.clientX - start.startX) / usable);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => send('tabs.resizeSplit', tabId, next));
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  // Double-click evens the panes out again.
  const reset = () => {
    if (tabId)
      send(
        'tabs.resizeSplit',
        tabId,
        sizes.map(() => 1),
      );
  };

  return (
    <div
      className="split-divider no-drag"
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={reset}
    />
  );
}
