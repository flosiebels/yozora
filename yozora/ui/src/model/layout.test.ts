import { describe, expect, it } from 'vitest';
import {
  clampSidebarWidth,
  computeLayout,
  LAYOUT,
  type LayoutInput,
  LITTLE_FIELD,
  littleFieldRect,
  resizePanes,
  splitPanes,
  unionRect,
} from './layout';

const base: LayoutInput = {
  width: 1280,
  height: 800,
  sidebarWidth: 240,
  sidebarHidden: false,
  pageFullscreen: false,
  paneSizes: [1],
};

describe('computeLayout', () => {
  it('places the card next to a docked sidebar', () => {
    const layout = computeLayout(base);
    expect(layout.sidebar).toEqual({ x: 0, y: 0, width: 240, height: 800 });
    expect(layout.content).toEqual({
      x: 240,
      y: LAYOUT.gap,
      width: 1280 - 240 - LAYOUT.gap,
      height: 800 - LAYOUT.gap * 2,
    });
    expect(layout.panes).toEqual([layout.content]);
    expect(layout.radius).toBe(LAYOUT.radius);
  });

  it('wraps the card in an even gap when the sidebar is hidden', () => {
    const layout = computeLayout({ ...base, sidebarHidden: true });
    expect(layout.sidebar.width).toBe(0);
    expect(layout.content).toEqual({
      x: LAYOUT.gap,
      y: LAYOUT.gap,
      width: 1280 - LAYOUT.gap * 2,
      height: 800 - LAYOUT.gap * 2,
    });
  });

  it('gives the whole window to a fullscreen page', () => {
    const layout = computeLayout({ ...base, pageFullscreen: true });
    expect(layout.content).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
    expect(layout.radius).toBe(0);
  });

  it('has no panes when there is no tab', () => {
    expect(computeLayout({ ...base, paneSizes: [] }).panes).toEqual([]);
  });

  it('never produces negative sizes for tiny windows', () => {
    const layout = computeLayout({ ...base, width: 100, height: 10 });
    expect(layout.content.width).toBeGreaterThanOrEqual(0);
    expect(layout.content.height).toBeGreaterThanOrEqual(0);
  });

  it('floats a peek centred over most of the content area', () => {
    const { content, peek } = computeLayout(base);
    expect(peek.width).toBe(Math.round(content.width * 0.8));
    // Equal space either side; as tall as the content area.
    expect(peek.x - content.x).toBe(content.x + content.width - (peek.x + peek.width));
    expect(peek.y).toBe(content.y);
    expect(peek.height).toBe(content.height);
  });

  it('clamps the sidebar width', () => {
    expect(clampSidebarWidth(10)).toBe(LAYOUT.sidebarMinWidth);
    expect(clampSidebarWidth(5000)).toBe(LAYOUT.sidebarMaxWidth);
    expect(clampSidebarWidth(300.4)).toBe(300);
  });
});

describe('splitPanes', () => {
  const content = { x: 240, y: 8, width: 1000, height: 700 };

  it('divides the width and keeps a gap between panes', () => {
    const panes = splitPanes(content, [0.5, 0.5]);
    expect(panes).toHaveLength(2);
    const [left, right] = panes;
    expect(left?.x).toBe(240);
    expect(right?.x).toBe((left?.x ?? 0) + (left?.width ?? 0) + LAYOUT.splitGap);
    // The row ends exactly at the content edge whatever the rounding.
    expect((right?.x ?? 0) + (right?.width ?? 0)).toBe(content.x + content.width);
  });

  it('ends flush for uneven splits of an odd width', () => {
    const panes = splitPanes({ ...content, width: 1001 }, [0.3, 0.3, 0.4]);
    const last = panes.at(-1);
    expect((last?.x ?? 0) + (last?.width ?? 0)).toBe(content.x + 1001);
  });
});

describe('resizePanes', () => {
  it('moves the divider between two panes', () => {
    expect(resizePanes([0.5, 0.5], 0, 0.1)).toEqual([0.6, 0.4]);
  });

  it('respects the minimum pane size', () => {
    const [left, right] = resizePanes([0.5, 0.5], 0, 0.9);
    expect(right).toBeCloseTo(LAYOUT.minPaneFraction);
    expect((left ?? 0) + (right ?? 0)).toBeCloseTo(1);
  });

  it('leaves other panes alone', () => {
    const next = resizePanes([0.25, 0.25, 0.5], 0, 0.05);
    expect(next[2]).toBe(0.5);
  });
});

describe('unionRect', () => {
  it('covers every rectangle', () => {
    expect(
      unionRect([
        { x: 10, y: 10, width: 10, height: 10 },
        { x: 100, y: 0, width: 50, height: 5 },
      ]),
    ).toEqual({ x: 10, y: 0, width: 140, height: 20 });
    expect(unionRect([])).toBeNull();
  });
});

describe('a little window', () => {
  const input = {
    width: 980,
    height: 700,
    sidebarWidth: 230,
    sidebarHidden: true,
    pageFullscreen: false,
    paneSizes: [1],
  };

  it('has its page under a bar across the top, and the usual gap elsewhere', () => {
    const { content, panes, sidebar } = computeLayout({ ...input, topBar: LAYOUT.littleBarHeight });
    expect(sidebar.width).toBe(0);
    expect(content).toEqual({
      x: LAYOUT.gap,
      y: LAYOUT.littleBarHeight,
      width: 980 - LAYOUT.gap * 2,
      height: 700 - LAYOUT.littleBarHeight - LAYOUT.gap,
    });
    expect(panes).toEqual([content]);
  });

  it('gives the bar up when its page goes fullscreen', () => {
    const { content } = computeLayout({
      ...input,
      pageFullscreen: true,
      topBar: LAYOUT.littleBarHeight,
    });
    expect(content).toEqual({ x: 0, y: 0, width: 980, height: 700 });
  });

  it('is laid out like any other window without a bar', () => {
    expect(computeLayout({ ...input, topBar: 0 })).toEqual(computeLayout(input));
  });
});

describe('the field in the bar of a little window', () => {
  it('is in the middle of the bar, and moves aside for what the bar has at its end', () => {
    const y = (LAYOUT.littleBarHeight - LITTLE_FIELD.height) / 2;
    expect(littleFieldRect(1200, 0)).toEqual({
      x: (1200 - LITTLE_FIELD.maxWidth) / 2,
      y,
      width: LITTLE_FIELD.maxWidth,
      height: LITTLE_FIELD.height,
    });
    // Too narrow for the middle: as far aside as the button needs, no further.
    const aside = LITTLE_FIELD.right + LITTLE_FIELD.keep + LITTLE_FIELD.gap;
    expect(littleFieldRect(900, LITTLE_FIELD.keep)).toMatchObject({
      x: 900 - aside - LITTLE_FIELD.maxWidth,
      width: LITTLE_FIELD.maxWidth,
    });
  });

  it('is as far down as its bar is, under the row of tabs of a private window', () => {
    const little = littleFieldRect(1200, LITTLE_FIELD.badge);
    const under = littleFieldRect(1200, LITTLE_FIELD.badge, LAYOUT.tabStripHeight);
    expect(under).toEqual({ ...little, y: little.y + LAYOUT.tabStripHeight });
  });
});
