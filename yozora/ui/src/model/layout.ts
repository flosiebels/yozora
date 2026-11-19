/**
 * Window geometry.
 *
 * One pure function decides where everything in a window goes. The host uses it to
 * position the native web views; the shell uses the same numbers to draw the
 * shadows and handles that sit underneath them. Keeping it here, with no
 * dependencies, is what stops the two from drifting apart.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const LAYOUT = {
  /** Space between the window edge and the page card. */
  gap: 8,
  /** Corner radius of the page card. */
  radius: 10,
  /** Space between panes of a split. */
  splitGap: 8,
  /** A peeked page takes this much of the content area's width, and all of its height. */
  peekWidthFraction: 0.8,
  /** Height of the page's top strip that drags the window while the sidebar is hidden. */
  pageDragBand: 28,
  /** Space between the window edge and the sidebar when it floats in compact mode. */
  floatingInset: 6,
  sidebarDefaultWidth: 230,
  sidebarMinWidth: 169,
  sidebarMaxWidth: 500,
  /** A pane never gets narrower than this fraction of the content width. */
  minPaneFraction: 0.15,
  /** The bar across the top of a little window: its buttons, and where the page is from. */
  littleBarHeight: 40,
  /** The row of tabs a private window has above that bar. */
  tabStripHeight: 34,
  windowMinWidth: 520,
  windowMinHeight: 400,
} as const;

export interface LayoutInput {
  /** Window content size. */
  width: number;
  height: number;
  sidebarWidth: number;
  /** Compact mode: the docked sidebar takes no room. */
  sidebarHidden: boolean;
  /** A page is in fullscreen: the card covers the whole window, square corners. */
  pageFullscreen: boolean;
  /** Width fractions of the visible panes. One entry normally, several in a split. */
  paneSizes: number[];
  /**
   * Height of what is across the top, above the page. A little window has a
   * bar there, and a private one a row of tabs and that bar.
   */
  topBar?: number;
}

export interface Layout {
  /** The docked sidebar. Zero width when hidden. */
  sidebar: Rect;
  /** Everything the page card(s) may occupy. */
  content: Rect;
  /** One rectangle per pane, left to right. */
  panes: Rect[];
  /** Corner radius for the pane views. */
  radius: number;
  /** Where the sidebar floats when revealed in compact mode. */
  floatingSidebar: Rect;
  /** Where a peeked page floats: a card over the content area. */
  peek: Rect;
}

/**
 * The address field in the bar of a little window: in the middle of the
 * window and as wide as `maxWidth` where the window has the room. It keeps
 * clear of the window's own buttons (`left`) and of what the bar has at its
 * other end, with `gap` between the two: the button that keeps the page, for
 * which `keep` is set aside when there is a page to keep. `right` is what the
 * bar leaves at the window's edge.
 *
 * A private window has the same bar under its row of tabs, with the word
 * that says it is private where the button is: `badge` is set aside for it.
 */
export const LITTLE_FIELD = {
  left: 84,
  right: 8,
  height: 28,
  maxWidth: 520,
  keep: 200,
  badge: 92,
  gap: 10,
} as const;

/**
 * Where that field is. The shell draws the field at rest and the overlay
 * draws it while it has the keyboard, in the same place: both from these
 * numbers. `aside` is the room set aside at the bar's far end, none if it
 * has nothing there; `top` is how far down the window the bar begins, which
 * is under the row of tabs in a private window.
 *
 * In a window too narrow to have it in the middle, the field moves aside as
 * far as it must, and gets narrower only when that is not enough.
 */
export function littleFieldRect(windowWidth: number, aside: number, top = 0): Rect {
  const window = Math.round(windowWidth);
  const from = LITTLE_FIELD.left;
  const to = window - LITTLE_FIELD.right - (aside > 0 ? aside + LITTLE_FIELD.gap : 0);
  const width = Math.max(0, Math.min(LITTLE_FIELD.maxWidth, to - from));
  const middle = Math.round((window - width) / 2);
  return {
    x: Math.max(from, Math.min(middle, to - width)),
    y: top + Math.round((LAYOUT.littleBarHeight - LITTLE_FIELD.height) / 2),
    width,
    height: LITTLE_FIELD.height,
  };
}

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(LAYOUT.sidebarMaxWidth, Math.max(LAYOUT.sidebarMinWidth, width)));
}

export function computeLayout(input: LayoutInput): Layout {
  const width = Math.max(0, Math.round(input.width));
  const height = Math.max(0, Math.round(input.height));
  const sidebarWidth = clampSidebarWidth(input.sidebarWidth);
  const floatingSidebar: Rect = {
    x: LAYOUT.floatingInset,
    y: LAYOUT.floatingInset,
    width: sidebarWidth,
    height: Math.max(0, height - LAYOUT.floatingInset * 2),
  };

  if (input.pageFullscreen) {
    const content = { x: 0, y: 0, width, height };
    return {
      sidebar: { x: 0, y: 0, width: 0, height },
      content,
      panes: [content],
      radius: 0,
      floatingSidebar,
      peek: peekRect(content),
    };
  }

  const docked = input.sidebarHidden ? 0 : Math.min(sidebarWidth, width);
  // With the sidebar docked the card sits flush against it; the sidebar's own
  // padding provides the visual gap. Without it, the gap wraps all four sides.
  const left = input.sidebarHidden ? LAYOUT.gap : docked;
  // What is across the top is its own gap above the card.
  const top = input.topBar && input.topBar > 0 ? input.topBar : LAYOUT.gap;
  const content: Rect = {
    x: left,
    y: top,
    width: Math.max(0, width - left - LAYOUT.gap),
    height: Math.max(0, height - top - LAYOUT.gap),
  };

  return {
    sidebar: { x: 0, y: 0, width: docked, height },
    content,
    panes: splitPanes(content, input.paneSizes),
    radius: LAYOUT.radius,
    floatingSidebar,
    peek: peekRect(content),
  };
}

/**
 * The card a peeked page is shown in: most of the content area's width and
 * all of its height, centred, leaving the page beneath visible at the sides
 * and room on the right for the card's buttons.
 */
export function peekRect(content: Rect): Rect {
  const width = Math.round(content.width * LAYOUT.peekWidthFraction);
  return {
    x: content.x + Math.round((content.width - width) / 2),
    y: content.y,
    width,
    height: content.height,
  };
}

/** Divides `content` horizontally according to `sizes`, with gaps between panes. */
export function splitPanes(content: Rect, sizes: number[]): Rect[] {
  if (sizes.length === 0) return [];
  if (sizes.length === 1) return [{ ...content }];

  const total = sizes.reduce((sum, size) => sum + size, 0) || 1;
  const available = Math.max(0, content.width - LAYOUT.splitGap * (sizes.length - 1));
  const panes: Rect[] = [];
  let x = content.x;
  let used = 0;

  sizes.forEach((size, index) => {
    const isLast = index === sizes.length - 1;
    // The last pane absorbs rounding so the row always ends exactly at the edge.
    const paneWidth = isLast ? available - used : Math.round((available * size) / total);
    panes.push({ x, y: content.y, width: Math.max(0, paneWidth), height: content.height });
    used += paneWidth;
    x += paneWidth + LAYOUT.splitGap;
  });

  return panes;
}

/**
 * Applies a drag of the divider after pane `index` by `deltaFraction` of the
 * content width, keeping every pane above the minimum size.
 */
export function resizePanes(sizes: number[], index: number, deltaFraction: number): number[] {
  const left = sizes[index];
  const right = sizes[index + 1];
  if (left === undefined || right === undefined) return sizes;

  const min = LAYOUT.minPaneFraction;
  const pair = left + right;
  const nextLeft = Math.min(pair - min, Math.max(min, left + deltaFraction));
  const next = [...sizes];
  next[index] = nextLeft;
  next[index + 1] = pair - nextLeft;
  return next;
}

export function unionRect(rects: Rect[]): Rect | null {
  const first = rects[0];
  if (!first) return null;
  let left = first.x;
  let top = first.y;
  let right = first.x + first.width;
  let bottom = first.y + first.height;
  for (const rect of rects.slice(1)) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
