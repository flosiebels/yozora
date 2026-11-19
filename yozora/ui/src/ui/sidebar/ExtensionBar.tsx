import type { ExtensionButton } from '@model/types';
import { Pin } from 'lucide-react';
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
 * button there. More than one are behind a puzzle piece, which opens a grid
 * of their logos; an extension pinned in that grid also gets a button in a
 * row under the field.
 *
 * An extension's panel is the browser's: it hangs below the button that was
 * pressed for it, with an arrow at that button. The browser says which
 * panel is open, and that button is marked for as long.
 */

/** Presses an extension's button; its panel hangs from `anchor`. */
function press(id: string, anchor: Element) {
  const { x, y, width, height } = anchor.getBoundingClientRect();
  // The browser wants the place in the window. The floating sidebar is in a
  // view that may begin anywhere in the window, on a stage shifted to make
  // up for that: there, the place on the stage is the place in the window.
  const stage = anchor.closest('.overlay-stage')?.getBoundingClientRect();
  send('extensions.press', id, {
    x: x - (stage?.left ?? 0),
    y: y - (stage?.top ?? 0),
    width,
    height,
  });
}

/**
 * A panel that the browser put away because its window was used: a press did
 * that, and it may be one on the grid. The browser says that the panel has
 * gone and hands on the press, in either order and a moment apart.
 *
 * So the grid counts a press in it that ended this long ago as that press,
 * and otherwise waits for one: with the pointer on the grid the press is
 * most likely on a logo, and well worth the wait; with the pointer elsewhere
 * the wait is only in case the pointer's place is not known yet, and too
 * short to see.
 */
const PRESS_WAS_MS = 400;
const PRESS_FOLLOWS_MS = { onGrid: 350, elsewhere: 90 };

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
      data-open={button.open || undefined}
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
 * Moves the keyboard among the logos of the open grid with the arrow keys:
 * to the first one from anywhere else, and never past an edge. Says whether
 * the key was one of them.
 */
function stepThroughGrid(root: HTMLElement, key: string): boolean {
  const tiles = [...root.querySelectorAll<HTMLElement>('.extension-menu-open')];
  const [first] = tiles;
  if (!first) return false;
  // As many to a row as lie beside the first: fewer than four in a narrow
  // sidebar. A logo is measured by its tile; within its tile each is at the top.
  const row = (tile: HTMLElement) => tile.parentElement?.offsetTop;
  const columns = tiles.filter((tile) => row(tile) === row(first)).length;
  const steps: Record<string, number> = {
    ArrowRight: 1,
    ArrowLeft: -1,
    ArrowDown: columns,
    ArrowUp: -columns,
  };
  const step = steps[key];
  if (!step) return false;
  const at = tiles.indexOf(document.activeElement as HTMLElement);
  (at < 0 ? first : tiles[at + step])?.focus();
  return true;
}

/**
 * The extensions at the end of the address field: the button of the only
 * one, or the puzzle piece and its grid of logos. Absent when no extension has a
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
  // A panel hangs from a logo in the grid, so the grid stays for as long as
  // the panel is there. The browser says it is from the press on.
  const panelOpen = buttons.some((button) => button.open);
  const panelOpenNow = useRef(panelOpen);
  panelOpenNow.current = panelOpen;
  const hadPanel = useRef(panelOpen);
  // Whether the pointer is held down in here, and when it last was.
  const held = useRef(false);
  const pressedAt = useRef(Number.NEGATIVE_INFINITY);
  // The grid on its way out with its panel, unless a press in it comes first.
  const going = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stay = () => clearTimeout(going.current);

  // Why the panel that was open is not: told with its going.
  const gone = useWindow((window) => window.extensionPanelGone);
  const goneNow = useRef(gone);
  goneNow.current = gone;

  useEffect(() => {
    clearTimeout(going.current);
    // The panel was put away, and the browser says why.
    if (hadPanel.current && !panelOpen) {
      if (goneNow.current === 'window') {
        // Its window was used. By a press in here (on another logo, on a
        // pin, on its own logo again), the user is still at the grid, and
        // it stays: closing it would take the logo from under the pointer
        // before the press is finished. By anything else, the grid goes.
        const pressed = held.current || performance.now() - pressedAt.current < PRESS_WAS_MS;
        if (!pressed) {
          const onGrid = root.current?.matches(':hover') === true;
          going.current = setTimeout(
            () => setOpen(false),
            onGrid ? PRESS_FOLLOWS_MS.onGrid : PRESS_FOLLOWS_MS.elsewhere,
          );
        }
      } else if (goneNow.current !== 'button') {
        // By itself, with a key, with its tab: the grid goes with it. A
        // button pressed for it is one in here, or one that closed the grid
        // when it was pressed.
        setOpen(false);
      }
    }
    hadPanel.current = panelOpen;
  }, [panelOpen]);

  useEffect(() => () => clearTimeout(going.current), []);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      // The keyboard leaves for the panel when it opens.
      if (!panelOpenNow.current) setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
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
      onPointerDown={(event) => {
        stay();
        // Only the button that presses: the other one opens a menu, and its
        // letting go may never be heard of.
        if (event.button !== 0) return;
        held.current = true;
        pressedAt.current = performance.now();
        // Let go anywhere: the pointer may leave the grid while held.
        const letGo = () => {
          held.current = false;
          pressedAt.current = performance.now();
          window.removeEventListener('pointerup', letGo, true);
          window.removeEventListener('pointercancel', letGo, true);
        };
        window.addEventListener('pointerup', letGo, true);
        window.addEventListener('pointercancel', letGo, true);
      }}
      onPointerUp={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (open && stepThroughGrid(event.currentTarget, event.key)) event.preventDefault();
      }}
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
          stay();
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
              <div
                key={button.id}
                className="extension-menu-tile"
                data-open={button.open || undefined}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="extension-menu-open"
                  aria-label={title}
                  title={title}
                  data-idle={!button.enabled || undefined}
                  onClick={(event) => {
                    // What opens no panel is done with the press: the grid
                    // goes, as a menu does. A panel hangs from this logo,
                    // and the grid stays under it.
                    if (!button.hasPanel || !button.enabled) {
                      setOpen(false);
                      if (toggle.current) press(button.id, toggle.current);
                      return;
                    }
                    press(button.id, event.currentTarget);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    send('extensions.showMenu', button.id);
                  }}
                >
                  <Picture button={button} />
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
                    <Pin />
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
