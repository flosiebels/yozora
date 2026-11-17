import type { QuitAnswer } from '@model/bridge';
import { useEffect, useRef } from 'react';
import { send } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import './QuitDialog.css';

const answer = (choice: QuitAnswer) => send('quit.answer', choice);

/**
 * What ⌘Q asks, with "Ask before quitting" on: quit, or only close the tab
 * in front, which is what ⌘Q pressed by mistake for ⌘W was meant to do.
 * Return quits, Escape or a click beside it gives up. The box switches the
 * asking itself off, and the browser's own setting with it.
 */
export function QuitDialog() {
  const ask = useBrowser((state) => state.settings.confirmToQuit);
  const hasTab = useWindow((window) => window.activeTabId !== null && window.kind !== 'little');
  const quit = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    quit.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        answer('cancel');
      } else if (event.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
        // A focused button is pressed by Return as it is; anywhere else,
        // Return quits, as the key on the button says.
        event.preventDefault();
        answer('quit');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="quit-backdrop" onPointerDown={() => answer('cancel')}>
      <div
        className="quit-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="quit-title"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <h2 id="quit-title" className="quit-title">
          Quit Yozora or close current tab?
        </h2>
        <label className="quit-ask">
          <input
            type="checkbox"
            checked={ask}
            onChange={(event) => send('settings.set', { confirmToQuit: event.target.checked })}
          />
          Ask before quitting with ⌘Q
        </label>
        <div className="quit-buttons">
          <button type="button" className="quit-button" onClick={() => answer('cancel')}>
            Cancel <kbd className="quit-key">esc</kbd>
          </button>
          <button
            type="button"
            className="quit-button"
            disabled={!hasTab}
            onClick={() => answer('closeTab')}
          >
            Close current tab
          </button>
          <button
            ref={quit}
            type="button"
            className="quit-button quit-main"
            onClick={() => answer('quit')}
          >
            Quit Yozora
            <span className="quit-return">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M12.5 3.5v4a2 2 0 0 1-2 2H3.5M6.5 6.5l-3 3 3 3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
