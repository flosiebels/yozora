import type {
  ShellHandlerRemote,
  ShellPageCallbackRouter,
  WindowState,
} from 'chromium:shell-interface';
import { clampSidebarWidth, LAYOUT } from '@model/layout';
import { overlayBounds, overlayWantsKeyboard } from '@model/overlay';
import { activeTab, barFieldOf, hasSidebar, layoutOf, sidebarFloating } from '@model/selectors';
import type { Store } from '@model/state/store';
import type { BrowserState } from '@model/types';
import { WINDOW_ID } from './state';

/** Where what the user chose for the window is kept between runs. */
const KEPT = 'yozora.window';

interface Kept {
  sidebarWidth: number;
  sidebarHidden: boolean;
  /** The space the window was on. */
  spaceId: string;
  /** The tab in front in each space. */
  fronts: Record<string, string>;
}

/** The tab in front in each space: where the window is, the one it shows; elsewhere, the one it left. */
function frontsOf(state: BrowserState): Record<string, string> {
  const window = state.windows[WINDOW_ID];
  if (!window) return {};
  const fronts = { ...window.lastActiveBySpace };
  if (window.activeTabId) fronts[window.spaceId] = window.activeTabId;
  else delete fronts[window.spaceId];
  return fronts;
}

function readKept(): Partial<Kept> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '{}');
    return typeof value === 'object' && value !== null ? (value as Partial<Kept>) : {};
  } catch {
    return {};
  }
}

/**
 * The space a window was last on, for the next one to begin on: `null` when
 * none is remembered. Whether there still is such a space is for whoever
 * knows the spaces to say.
 */
export function rememberedSpace(): string | null {
  const { spaceId } = readKept();
  return typeof spaceId === 'string' && spaceId ? spaceId : null;
}

/**
 * Which tab was in front in each space when a window last wrote it down.
 * To be read at a window's start before `followWindow`, which writes the
 * window's own notes as soon as it runs, from a state that has no tabs yet.
 */
export function rememberedFronts(): Record<string, string> {
  const { fronts } = readKept();
  if (typeof fronts !== 'object' || fronts === null) return {};
  return Object.fromEntries(
    Object.entries(fronts).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '',
    ),
  );
}

/**
 * Puts back which tab was in front in each space (as `rememberedFronts`
 * read it), as far as those spaces are still there. For a window's start,
 * once what was kept is in the state and before its tabs are read; a tab
 * that turns out not to have come back is simply not gone to.
 */
export function restoreFronts(store: Store, fronts: Record<string, string>): void {
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (!window) return;
    for (const [spaceId, tabId] of Object.entries(fronts)) {
      // Whether the tab is still there shows when the window's tabs have
      // been read: an ordinary tab has no record before that.
      if (draft.spaces[spaceId]) window.lastActiveBySpace[spaceId] = tabId;
    }
  });
}

/** As much of the browser as following the window needs. */
export interface WindowConnection {
  handler: Pick<
    ShellHandlerRemote,
    'getWindowState' | 'setContentBounds' | 'setOverlay' | 'setWindowControls' | 'setPressDragAreas'
  >;
  page: Pick<ShellPageCallbackRouter, 'onWindowStateChanged' | 'onLinkHovered'>;
}

/**
 * The window, as far as the shell page is concerned with it.
 *
 * Chromium owns the window: it knows whether it is in front and where its
 * views go. This keeps the state's account of it true in both directions: what only
 * Chromium knows (in front, fullscreen) and what only the page knows (its
 * size) go into the state, and where the layout puts the web page goes back
 * to Chromium, which puts it there.
 *
 * `drawn` resolves when the shell has drawn the window for the first time.
 * Until then Chromium is told to show no page: a window that is opening
 * gets its page and what is around it together.
 */
export function followWindow(
  store: Store,
  { handler, page }: WindowConnection,
  drawn?: Promise<void>,
): void {
  // What was chosen last time, before the first drawing.
  const kept = readKept();
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (!window) return;
    if (typeof kept.sidebarWidth === 'number') {
      window.sidebar.width = clampSidebarWidth(kept.sidebarWidth);
    }
    if (typeof kept.sidebarHidden === 'boolean') window.sidebar.hidden = kept.sidebarHidden;
  });

  const setSize = () => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (!window) return;
      window.width = globalThis.innerWidth;
      window.height = globalThis.innerHeight;
    });
  };
  globalThis.addEventListener('resize', setSize);
  setSize();

  const setState = ({ active, fullscreen, pageFullscreen, accentColor }: WindowState) => {
    store.update((draft) => {
      // What is picked out in the interface is in the colour the user chose
      // for that in the system's settings.
      draft.system.accentColor = /^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : null;
      const window = draft.windows[WINDOW_ID];
      if (!window) return;
      window.focused = active;
      window.fullscreen = fullscreen;
      // The layout then gives the page the whole window, and nothing else
      // is drawn: Chromium is told so like any other place for the page.
      window.pageFullscreen = pageFullscreen;
    });
  };
  page.onWindowStateChanged.addListener(setState);

  // Where the link under the pointer leads, for the foot of the sidebar: the
  // job a status bar does in other browsers. The address comes from a page,
  // so it is kept to a sane length.
  page.onLinkHovered.addListener((url) => {
    const shown = url.length > 2000 ? `${url.slice(0, 2000)}…` : url;
    if (store.state.windows[WINDOW_ID]?.hoveredUrl === shown) return;
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.hoveredUrl = shown;
    });
  });
  void handler.getWindowState().then(({ state }) => setState(state));

  // The layout is worked out here, by the function the interface draws from,
  // so the frame the shell draws and the page Chromium puts in it agree to
  // the pixel. Chromium is told only when the place changes.
  let placed = '';
  let saved = '';
  let isDrawn = drawn === undefined;
  const place = () => {
    const { state } = store;
    const layout = layoutOf(state, WINDOW_ID);
    if (layout && layout.content.width > 0 && layout.content.height > 0) {
      const { x, y, width, height } = layout.content;
      // With no tab in front (the space has none, or its last was closed)
      // there is no page to put there: Chromium still has a tab in front,
      // of another space, and is told not to show it.
      const shown = isDrawn && activeTab(state, WINDOW_ID) !== undefined;
      const key = `${x},${y},${width},${height},${layout.radius},${shown}`;
      if (key !== placed) {
        placed = key;
        handler.setContentBounds({ x, y, width, height }, layout.radius, shown);
      }
    }

    const sidebar = state.windows[WINDOW_ID]?.sidebar;
    // A little window's space and bar are not what the next window begins with.
    if (!sidebar || state.windows[WINDOW_ID]?.kind === 'little') return;
    const keep = JSON.stringify({
      sidebarWidth: sidebar.width,
      sidebarHidden: sidebar.hidden,
      spaceId: state.windows[WINDOW_ID]?.spaceId ?? '',
      fronts: frontsOf(state),
    } satisfies Kept);
    if (keep !== saved) {
      saved = keep;
      try {
        localStorage.setItem(KEPT, keep);
      } catch {
        // Not kept, then; the window still works.
      }
    }
  };
  store.subscribe(place);
  place();
  void drawn?.then(() => {
    isDrawn = true;
    place();
  });

  // What is shown over the page (the command bar, a notice) is drawn by the
  // overlay page. Chromium shows that page only where there is something to
  // show, so that the web page under the rest of it takes its own presses,
  // and gives it the keyboard only while something in it is typed into.
  let overlaid = '';
  const overlay = () => {
    const bounds = overlayBounds(store.state, WINDOW_ID);
    const keyboard = bounds !== null && overlayWantsKeyboard(store.state, WINDOW_ID);
    const key = JSON.stringify([bounds, keyboard]);
    if (key === overlaid) return;
    overlaid = key;
    handler.setOverlay(bounds, keyboard);
  };
  store.subscribe(overlay);
  overlay();

  // The window's own buttons (close, minimise, zoom) sit in the sidebar's
  // corner. With the sidebar hidden they would sit on the web page, so they
  // go with it, and come back with it when it floats in: set in from the
  // window's edge as far as the floating sidebar is, to stay in its corner.
  // A little window has no sidebar, but a bar across its top that leaves
  // room for them, and a private window a row of tabs that does: there they
  // always show, whatever was last chosen for the sidebar of other windows.
  let controls = '';
  const showControls = () => {
    const window = store.state.windows[WINDOW_ID];
    if (!window) return;
    const barred = !hasSidebar(window);
    const floating = sidebarFloating(store.state, WINDOW_ID);
    const visible = !window.pageFullscreen && (barred || !window.sidebar.hidden || floating);
    const inset = window.sidebar.hidden && !barred ? LAYOUT.floatingInset : 0;
    const key = `${visible} ${inset}`;
    if (key === controls) return;
    controls = key;
    handler.setWindowControls(visible, inset);
  };
  store.subscribe(showControls);
  showControls();

  // The field in the bar of a little window takes most of the bar, so the
  // window is moved by it too: a drag that begins on it moves the window,
  // and a press that drags nowhere opens it. The same for the field in the
  // bar of a private window. The shell cannot mark that itself (what it
  // marks as moving the window takes no press at all), so Chromium is told
  // where the field is.
  let pressed = '';
  const pressDrag = () => {
    const window = store.state.windows[WINDOW_ID];
    const field = window && !window.pageFullscreen ? barFieldOf(store.state, WINDOW_ID) : null;
    const areas = field ? [field] : [];
    const key = JSON.stringify(areas);
    if (key === pressed) return;
    pressed = key;
    handler.setPressDragAreas(areas);
  };
  store.subscribe(pressDrag);
  pressDrag();
}
