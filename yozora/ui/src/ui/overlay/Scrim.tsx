import { Columns2, Maximize2, X } from 'lucide-react';
import { send } from '../common/bridge';
import { useWindow } from '../common/state';
import { useResolvedTheme, useThemeVariables } from '../common/theme';
import { useLayout } from '../common/useLayout';
import './Scrim.css';

/**
 * The layer between a page and a peek floating over it: it dims the page,
 * closes the peek when the dimmed area is clicked, and carries the peek's
 * buttons in the margin beside the card.
 *
 * It is its own view because of where it has to sit — above the page, below
 * the peeked page — and this view covers exactly the content area.
 */
export function Scrim() {
  useThemeVariables(useResolvedTheme());
  const { content, peek } = useLayout();
  const open = useWindow((window) => window.peek !== null);
  if (!open) return null;

  return (
    <div className="scrim" onPointerDown={() => send('peek.close')}>
      <div
        className="scrim-controls"
        // The view starts at the content area's corner, the card a little inside it.
        style={{ left: peek.x - content.x + peek.width + 12, top: peek.y - content.y + 27 }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close peek"
          title="Close (Esc)"
          onClick={() => send('peek.close')}
        >
          <X />
        </button>
        <button
          type="button"
          aria-label="Open as tab"
          title="Open as tab (⌘O)"
          onClick={() => send('peek.expand')}
        >
          <Maximize2 />
        </button>
        <button
          type="button"
          aria-label="Open in split view"
          title="Open in split view"
          onClick={() => send('peek.split')}
        >
          <Columns2 />
        </button>
      </div>
    </div>
  );
}
