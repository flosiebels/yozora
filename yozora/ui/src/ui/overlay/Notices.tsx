import type { NoticeAnswer } from '@model/bridge';
import type { Rect } from '@model/layout';
import { NOTICE } from '@model/overlay';
import type { Notice } from '@model/types';
import { X } from 'lucide-react';
import { send } from '../common/bridge';
import './Notices.css';

/**
 * What the browser has to say about the page in front, each as a card at the
 * top of the page: that an extension is debugging this tab, that a changed
 * setting takes effect after a reload. Chromium shows these as bars across
 * the top of the page; the browser passes them here instead, with the
 * answers each offers. Pressing one tells the browser, which takes the
 * notice away when it is done with it.
 *
 * A notice does not take the keyboard: it is never what the user came for.
 */
export function Notices({ rect, notices }: { rect: Rect; notices: readonly Notice[] }) {
  const answer = (notice: Notice, choice: NoticeAnswer) => {
    send('notices.answer', notice.id, choice);
  };

  return (
    <div
      className="notices"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        gap: NOTICE.gap,
        // All of them are here, however many. Up to as many as the frame
        // holds they are drawn as they are, shadows and all; with more,
        // the frame scrolls, and half of the next card shows at its foot.
        overflowY: notices.length > NOTICE.most ? 'auto' : undefined,
      }}
      // A press anywhere on a notice, not only on a button, gave this page
      // the keyboard: it goes back to the web page.
      onPointerUp={() => send('window.focusPage')}
    >
      {notices.map((notice) => (
        <div key={notice.id} className="notice" role="alert" style={{ height: NOTICE.height }}>
          <p title={notice.full}>{notice.message}</p>
          {/* Beside the words, not among them: they are cut to two lines,
              and a link at their end would be cut away with it. */}
          {notice.link && (
            <button type="button" className="notice-link" onClick={() => answer(notice, 'link')}>
              {notice.link}
            </button>
          )}
          {notice.cancel && (
            <button type="button" onClick={() => answer(notice, 'cancel')}>
              {notice.cancel}
            </button>
          )}
          {notice.accept && (
            <button
              type="button"
              className="notice-primary"
              onClick={() => answer(notice, 'accept')}
            >
              {notice.accept}
            </button>
          )}
          {notice.closeable && (
            <button
              type="button"
              className="notice-close"
              aria-label="Dismiss"
              onClick={() => answer(notice, 'dismiss')}
            >
              <X />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
