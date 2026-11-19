import type { ExtensionButton } from '@model/types';
import { Pin, PinOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { send } from '../common/bridge';
import { PuzzlePiece } from '../common/PuzzlePiece';
import { useBrowser, useWindow } from '../common/state';
import './ExtensionBar.css';

/*
 * The buttons of installed extensions: what a toolbar has beside its address
 * bar. The browser draws each button's picture for the tab in front, with
 * whatever the extension writes over it, and does the pressing: an
 * extension's own panel opens over the upper corner of the page.
 *
 * They are at the end of the address field. One extension alone has its
 * button there. More than one are behind a puzzle piece, which opens a list
 * of them; an extension pinned in that list also gets a button in a row
 * under the field.
 */

/** Presses an extension's button; its panel hangs from `anchor`. */
function press(id: string, anchor: Element) {
  const { x, y, width, height } = anchor.getBoundingClientRect();
  send('extensions.press', id, { x, y, width, height });
}

/** An extension's picture, or its initial when it has none. */
function Picture({ button }: { button: ExtensionButton }) {
  return button.icon ? (
    <img className="extension-picture" src={button.icon} alt="" draggable={false} />
  ) : (
    <span className="extension-button-letter">{(button.title || '?').charAt(0)}</span>
  );
}

/** One extension's button, as a toolbar would show it. */
function Button({ button }: { button: ExtensionButton }) {
  return (
    <button
      type="button"
      className="extension-button"
      aria-label={button.title || 'Extension'}
      title={button.title || 'Extension'}
      data-extension={button.id}
      data-idle={!button.enabled || undefined}
      // A panel takes the keyboard; the sidebar is not to hand it to the page.
      onPointerUp={(event) => event.stopPropagation()}
      onClick={(event) => press(button.id, event.currentTarget)}
      onContextMenu={(event) => {
        event.preventDefault();
        send('extensions.showMenu', button.id);
      }}
    >
      <Picture button={button} />
    </button>
  );
}

/**
 * The extensions at the end of the address field: the button of the only
 * one, or the puzzle piece and its list. Absent when no extension has a
 * button.
 */
export function ExtensionsInField() {
  const buttons = useWindow((window) => window.extensionButtons);
  const pinned = useBrowser((state) => state.settings.pinnedExtensions);
  // A private window changes nothing that is kept, so it offers no pinning.
  const canPin = useWindow((window) => window.kind === 'normal');
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const several = buttons.length > 1;

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      send('window.focusPage');
    };
    // A click on the page is not seen here; that the keyboard left is.
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', close);
    };
  }, [open]);

  if (buttons.length === 0) return null;
  const [only] = buttons;
  if (!several && only) return <Button button={only} />;

  return (
    <div
      ref={root}
      className="extensions"
      // While the list is open the keyboard stays here, so that its leaving
      // (a click on the page) can close the list.
      onPointerUp={(event) => event.stopPropagation()}
    >
      <button
        ref={toggle}
        type="button"
        className="address-field-star"
        aria-label="Extensions"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Extensions"
        onClick={() => {
          if (open) send('window.focusPage');
          setOpen(!open);
        }}
      >
        <PuzzlePiece />
      </button>
      {open && (
        <div className="extension-menu" role="menu" aria-label="Extensions">
          {buttons.map((button) => {
            const isPinned = pinned.includes(button.id);
            const title = button.title || 'Extension';
            return (
              <div key={button.id} className="extension-menu-row">
                <button
                  type="button"
                  role="menuitem"
                  className="extension-menu-open"
                  title={title}
                  data-idle={!button.enabled || undefined}
                  onClick={() => {
                    setOpen(false);
                    if (toggle.current) press(button.id, toggle.current);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    send('extensions.showMenu', button.id);
                  }}
                >
                  <span className="extension-menu-picture">
                    <Picture button={button} />
                  </span>
                  <span className="extension-menu-title">{title}</span>
                </button>
                {canPin && (
                  <button
                    type="button"
                    className="extension-menu-pin"
                    aria-label={isPinned ? `Unpin ${title}` : `Pin ${title}`}
                    aria-pressed={isPinned}
                    title={isPinned ? 'Unpin' : 'Pin under the address field'}
                    onClick={() => send('extensions.setPinned', button.id, !isPinned)}
                  >
                    {isPinned ? <PinOff /> : <Pin />}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * The pinned extensions, in a row under the address field. Absent when none
 * is pinned, and when there is only one extension: its button is in the
 * field already.
 */
export function ExtensionBar() {
  const buttons = useWindow((window) => window.extensionButtons);
  const pinned = useBrowser((state) => state.settings.pinnedExtensions);
  const shown = buttons.length > 1 ? buttons.filter((button) => pinned.includes(button.id)) : [];
  if (shown.length === 0) return null;

  return (
    <div className="extension-bar no-drag" role="toolbar" aria-label="Pinned extensions">
      {shown.map((button) => (
        <Button key={button.id} button={button} />
      ))}
    </div>
  );
}
