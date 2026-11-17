import type { Rect } from '@model/layout';
import type { Toast } from '@model/types';
import './Toasts.css';

/** Brief confirmations ("Copied URL") that appear over the page and fade by themselves. */
export function Toasts({ rect, toasts }: { rect: Rect; toasts: readonly Toast[] }) {
  return (
    <div
      className="toasts"
      aria-live="polite"
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="toast squircle">
          {toast.message}
        </div>
      ))}
    </div>
  );
}
