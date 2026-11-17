import type { Rect } from '@model/layout';
import { SMALLEST_CAPTURE } from '@model/whiteboard';
import { type PointerEvent, useEffect, useState } from 'react';
import { send } from '../common/bridge';
import './CapturePicker.css';

/**
 * Picking out a part of a page for a whiteboard. Laid over the page, which stays
 * as it is beneath: drag over what is wanted and let go, or press Return for
 * everything that can be seen. Escape, or a click that drags nowhere, gives
 * it up.
 */
export function CapturePicker({ rect }: { rect: Rect }) {
  /** Where the drag began and where it is now, within the page. */
  const [drag, setDrag] = useState<{ fromX: number; fromY: number; x: number; y: number } | null>(
    null,
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') send('whiteboards.finishCapture', null);
      else if (event.key === 'Enter') send('whiteboards.finishCapture', 'all');
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pointOf = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const within = (value: number, limit: number) => Math.min(Math.max(value, 0), limit);
    return {
      x: within(event.clientX - box.left, rect.width),
      y: within(event.clientY - box.top, rect.height),
    };
  };

  const chosen = drag && {
    x: Math.min(drag.fromX, drag.x),
    y: Math.min(drag.fromY, drag.y),
    width: Math.abs(drag.x - drag.fromX),
    height: Math.abs(drag.y - drag.fromY),
  };

  return (
    <div
      className="capture-picker"
      role="application"
      aria-label="Drag over the part of the page to capture"
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const { x, y } = pointOf(event);
        setDrag({ fromX: x, fromY: y, x, y });
      }}
      onPointerMove={(event) => {
        if (drag) setDrag({ ...drag, ...pointOf(event) });
      }}
      onPointerUp={() => {
        const large = chosen && Math.min(chosen.width, chosen.height) >= SMALLEST_CAPTURE;
        send('whiteboards.finishCapture', large ? chosen : null);
      }}
    >
      {chosen ? (
        <div
          className="capture-picker-chosen"
          style={{ left: chosen.x, top: chosen.y, width: chosen.width, height: chosen.height }}
        />
      ) : (
        <p className="capture-picker-hint">
          Drag over what you want to keep <kbd>↩</kbd> the whole page <kbd>esc</kbd> cancel
        </p>
      )}
    </div>
  );
}
