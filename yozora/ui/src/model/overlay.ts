/**
 * Geometry of the overlay: the transparent view that floats UI above the page.
 *
 * A web view swallows every click inside its bounds, so the overlay is kept
 * exactly as large as what it is showing. The host sizes the view from
 * `overlayBounds`; the overlay page places each surface from
 * `overlaySurfaces`. Same function, same numbers.
 */

import { type Rect, unionRect } from './layout';
import { layoutOf, littleFieldOf, sidebarFloating, topBarOf, visibleTabIds } from './selectors';
import type { BrowserState, WindowId } from './types';

/** Room around a surface for its shadow, inside the view. */
const SHADOW_MARGIN = 24;

const FIND_BAR = { width: 372, height: 44, inset: 12 };
const TOAST = { width: 440, height: 48, gap: 10, bottomInset: 28 };
/** What the browser has to say about the page: cards at the top of it, one under the other. */
export const NOTICE = { width: 560, height: 64, gap: 8, inset: 12, most: 3 };

export interface OverlaySurfaces {
  /** The command bar is open; it claims the whole window so an outside click closes it. */
  commandBar: boolean;
  /**
   * In a little window the command bar is a plain field in the window's bar:
   * where that field is. `null` in any other window, and while it is closed.
   */
  littleField: Rect | null;
  /** Where the find bar goes (top-right of the page), in window coordinates. */
  find: Rect | null;
  /** The strip toasts are centred in. */
  toasts: Rect | null;
  /** The browser's notices about the page in front (top of the page, in the middle). */
  notices: Rect | null;
  /** The sidebar, floating over the page in compact mode. */
  sidebar: Rect | null;
  /** The theme editor is open; like the command bar it closes on an outside click. */
  themeEditor: boolean;
  /** The page a part of which is being picked out for a whiteboard: where it is in the window. */
  capture: Rect | null;
  /** ⌘Q was pressed: the dialog asking whether to quit, over the whole window. */
  quit: boolean;
}

export function overlaySurfaces(state: BrowserState, windowId: WindowId): OverlaySurfaces {
  const window = state.windows[windowId];
  const layout = layoutOf(state, windowId);
  if (!window || !layout) {
    return {
      commandBar: false,
      littleField: null,
      find: null,
      toasts: null,
      notices: null,
      sidebar: null,
      themeEditor: false,
      capture: null,
      quit: false,
    };
  }
  const { content } = layout;
  // The surfaces that take the whole window. What belongs to the page beneath
  // them (the browser's notices) waits until they are gone.
  const modal =
    window.commandBar !== null ||
    window.themeEditor !== null ||
    window.capture !== null ||
    window.quitAsked;

  // The pane of the tab being captured, if it is still one of those on screen.
  const pane = window.capture ? visibleTabIds(state, windowId).indexOf(window.capture) : -1;
  const capture = layout.panes[pane] ?? null;

  const find: Rect | null = window.find
    ? {
        x: Math.max(content.x, content.x + content.width - FIND_BAR.width - FIND_BAR.inset),
        y: content.y + FIND_BAR.inset,
        width: Math.min(FIND_BAR.width, content.width),
        height: FIND_BAR.height,
      }
    : null;

  // At the top of the page, in the middle; under the find bar when that is
  // open, which they would otherwise lie across on a narrow page. They are
  // about the page, so they wait for whatever takes the whole window to go;
  // and for a peek to go, which shows another page over this one: a notice
  // across its top would read as being about that page, with buttons that
  // act on the one behind.
  let notices: Rect | null = null;
  const count = window.notices.length;
  if (count > 0 && !modal && window.peek === null) {
    const width = Math.min(NOTICE.width, Math.max(0, content.width - NOTICE.inset * 2));
    const top = find ? find.y + find.height + NOTICE.gap : content.y + NOTICE.inset;
    notices = {
      x: content.x + Math.round((content.width - width) / 2),
      y: top,
      width,
      // As many as there are, up to `most`. With more, the rest are
      // scrolled to, and half of the next one shows to say so: none is
      // left out, since the browser draws none of them itself.
      height:
        count <= NOTICE.most
          ? count * NOTICE.height + (count - 1) * NOTICE.gap
          : NOTICE.most * (NOTICE.height + NOTICE.gap) + Math.round(NOTICE.height / 2),
    };
  }

  let toasts: Rect | null = null;
  if (window.toasts.length > 0) {
    const width = Math.min(TOAST.width, content.width);
    // Normally bottom-centre of the page. With the find bar open, tuck under
    // it instead, so that together they still cover only a corner of the
    // page. Under the notices when there are any, for the same reason: the
    // overlay is one rectangle around all it shows, and takes every press
    // inside it, so a toast at the foot of the page with a notice at its
    // head would make the page between them deaf for as long as the toast
    // is there. And under them, not beside: under the find bar the two
    // would overlap.
    toasts = notices
      ? {
          x: notices.x + Math.round((notices.width - Math.min(width, notices.width)) / 2),
          y: notices.y + notices.height + TOAST.gap,
          width: Math.min(width, notices.width),
          height: TOAST.height,
        }
      : find
        ? {
            x: find.x + find.width - width,
            y: find.y + find.height + TOAST.gap,
            width,
            height: TOAST.height,
          }
        : {
            x: content.x + Math.round((content.width - width) / 2),
            y: content.y + content.height - TOAST.height - TOAST.bottomInset,
            width,
            height: TOAST.height,
          };
  }

  const sidebar =
    sidebarFloating(state, windowId) && !window.pageFullscreen ? layout.floatingSidebar : null;

  return {
    commandBar: window.commandBar !== null,
    littleField: window.commandBar !== null ? littleFieldOf(state, windowId) : null,
    find,
    toasts,
    notices,
    sidebar,
    themeEditor: window.themeEditor !== null,
    capture,
    quit: window.quitAsked,
  };
}

/** The area the overlay view must cover, or `null` when it should be hidden. */
export function overlayBounds(state: BrowserState, windowId: WindowId): Rect | null {
  const window = state.windows[windowId];
  if (!window) return null;
  const surfaces = overlaySurfaces(state, windowId);
  if (surfaces.commandBar || surfaces.themeEditor || surfaces.capture || surfaces.quit) {
    return { x: 0, y: 0, width: window.width, height: window.height };
  }

  const rects = [surfaces.find, surfaces.toasts, surfaces.notices, surfaces.sidebar].filter(
    (rect) => rect !== null,
  );
  const union = unionRect(rects);
  if (!union) return null;

  // Grow for shadows, without leaving the window. In a window with a bar
  // across the top (a little one, a private one), not into what is above
  // the page either: the view takes every press inside it, and the foot of
  // the bar's field and button would be deaf under it.
  const bar = topBarOf(window) > 0 ? (layoutOf(state, windowId)?.content.y ?? 0) : 0;
  const x = Math.max(0, union.x - SHADOW_MARGIN);
  const y = Math.max(bar, union.y - SHADOW_MARGIN);
  return {
    x,
    y,
    width: Math.min(window.width, union.x + union.width + SHADOW_MARGIN) - x,
    height: Math.min(window.height, union.y + union.height + SHADOW_MARGIN) - y,
  };
}

/** Whether the overlay is showing something the user types into. */
export function overlayWantsKeyboard(state: BrowserState, windowId: WindowId): boolean {
  const window = state.windows[windowId];
  return (
    window !== undefined &&
    (window.commandBar !== null ||
      window.find !== null ||
      window.themeEditor !== null ||
      window.capture !== null ||
      window.quitAsked)
  );
}
