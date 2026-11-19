import { isFolderId, type MoveTarget, type NodeId } from '@model/types';
import { useSyncExternalStore } from 'react';
import { send } from '../common/bridge';
import { getBrowserState } from '../common/state';

/**
 * Drag and drop for the sidebar.
 *
 * Built on pointer events instead of the HTML drag API: the drag can start
 * instantly, the dragged row follows the pointer as a real element rather than
 * a system snapshot, and nothing is ever dropped on the page by accident.
 *
 * The sidebar's markup is the model here. A row carries `data-node-id`; a
 * container that accepts drops carries `data-drop-list` (`favorites`, `pinned`
 * or `tabs`) plus `data-space-id` or `data-folder-id`. Dropping asks the host to
 * move the node; the sidebar re-renders from the resulting state.
 *
 * The row of tabs across the top of a private window (`shell/TabStrip.tsx`)
 * is a list of tabs like the sidebar's, laid on its side: it says so with
 * `data-drop-axis="x"`, and its tabs are dragged along it by the same means.
 */

/** Pointer travel before a press becomes a drag, in pixels. */
const DRAG_THRESHOLD = 5;
/** Distance from the list's top or bottom edge, or a row's ends, at which it starts scrolling. */
const SCROLL_EDGE = 32;
/** How far under a row of tabs the pointer may stray and still be dragging along it. */
const ROW_REACH = 48;

interface Drop {
  target: MoveTarget;
  /** Where to draw the insertion line, in viewport coordinates. */
  line: { x: number; y: number; length: number; vertical: boolean } | null;
  /** A folder row to highlight instead, when dropping into it. */
  into: HTMLElement | null;
}

interface Drag {
  nodeId: NodeId;
  source: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  /** Pointer offset inside the row, so the ghost does not jump under the cursor. */
  grabX: number;
  grabY: number;
  ghost: HTMLElement | null;
  drop: Drop | null;
  scrollFrame: number;
}

let current: Drag | null = null;
let indicator: HTMLElement | null = null;
let highlighted: HTMLElement | null = null;

// React only needs to know *that* a drag is happening (to show drop zones that
// are otherwise absent); everything else is handled directly on the DOM.
const listeners = new Set<() => void>();
let dragging = false;
function setDragging(value: boolean): void {
  if (dragging === value) return;
  dragging = value;
  for (const listener of listeners) listener();
}

export function useDragging(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => dragging,
  );
}

/** Call from a row's `pointerdown`. The drag begins once the pointer has moved a little. */
export function beginDrag(event: PointerEvent, nodeId: NodeId): void {
  if (event.button !== 0 || current) return;
  const source = (event.target as Element).closest<HTMLElement>('[data-node-id]');
  if (!source || (event.target as Element).closest('button, input')) return;

  const rect = source.getBoundingClientRect();
  current = {
    nodeId,
    source,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    grabX: event.clientX - rect.left,
    grabY: event.clientY - rect.top,
    ghost: null,
    drop: null,
    scrollFrame: 0,
  };
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', onKeyDown, true);
}

function onPointerMove(event: PointerEvent): void {
  const drag = current;
  if (!drag || event.pointerId !== drag.pointerId) return;

  if (!drag.ghost) {
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (distance < DRAG_THRESHOLD) return;
    start(drag);
  }

  const ghost = drag.ghost;
  if (ghost) {
    ghost.style.translate = `${event.clientX - drag.grabX}px ${event.clientY - drag.grabY}px`;
  }
  drag.drop = findDrop(drag, event.clientX, event.clientY);
  showDrop(drag.drop);
  autoScroll(drag, event.clientX, event.clientY);
}

function start(drag: Drag): void {
  // Keep receiving pointer events even when the pointer leaves the sidebar
  // (over the page, which is a different view altogether).
  drag.source.setPointerCapture(drag.pointerId);

  const rect = drag.source.getBoundingClientRect();
  const ghost = drag.source.cloneNode(true) as HTMLElement;
  ghost.classList.add('drag-ghost');
  ghost.removeAttribute('data-node-id');
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  document.body.append(ghost);
  drag.ghost = ghost;

  drag.source.dataset.dragging = 'true';
  document.documentElement.dataset.dragging = 'true';
  setDragging(true);
}

function onPointerUp(event: PointerEvent): void {
  const drag = current;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const moved = drag.ghost !== null;
  // Decide from where the pointer actually was when it was released. Pointer
  // moves are delivered once per frame, so on a fast drag the last one handled
  // can be a few pixels — a whole row — short of the release point.
  const drop = moved ? findDrop(drag, event.clientX, event.clientY) : null;
  finish();

  if (!moved) return;
  // The press that started the drag must not also count as a click on release
  // (which would, for instance, toggle the folder that was just moved).
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, true), 0);
  if (drop) send('sidebar.move', drag.nodeId, drop.target);
}

function swallow(event: Event): void {
  event.stopPropagation();
  event.preventDefault();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation();
    cancel();
  }
}

function cancel(): void {
  finish();
}

function finish(): void {
  const drag = current;
  current = null;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', cancel);
  window.removeEventListener('keydown', onKeyDown, true);
  if (!drag) return;

  cancelAnimationFrame(drag.scrollFrame);
  drag.ghost?.remove();
  delete drag.source.dataset.dragging;
  delete document.documentElement.dataset.dragging;
  if (drag.source.hasPointerCapture(drag.pointerId)) {
    drag.source.releasePointerCapture(drag.pointerId);
  }
  showDrop(null);
  setDragging(false);
}

// ─── Finding where a drop would land ─────────────────────────────────────────

interface Entry {
  element: HTMLElement;
  /**
   * The nodes this row stands for in its list: one for a tab or folder,
   * several for a split, whose tabs are separate items in the list.
   */
  nodeIds: string[];
}

/** The rows of a list, top to bottom, without the node being dragged. */
function entriesOf(list: HTMLElement, draggedId: string): Entry[] {
  const entries: Entry[] = [];
  for (const child of list.children) {
    if (!(child instanceof HTMLElement)) continue;
    let nodeIds: string[] = [];
    if (child.dataset.nodeId) {
      nodeIds = [child.dataset.nodeId];
    } else if (child.classList.contains('folder')) {
      const header = child.querySelector<HTMLElement>(':scope > [data-node-id]');
      nodeIds = header?.dataset.nodeId ? [header.dataset.nodeId] : [];
    } else if (
      child.classList.contains('split-row') ||
      child.classList.contains('tab-strip-split')
    ) {
      nodeIds = [...child.querySelectorAll<HTMLElement>(':scope > [data-node-id]')].map(
        (segment) => segment.dataset.nodeId ?? '',
      );
    }
    nodeIds = nodeIds.filter((id) => id && id !== draggedId);
    if (nodeIds.length > 0) entries.push({ element: child, nodeIds });
  }
  return entries;
}

function findDrop(drag: Drag, x: number, y: number): Drop | null {
  // A tab of a row across the top is dragged along that row and nowhere
  // else. The row is thin, so the pointer need not stay on it.
  const row = drag.source.closest<HTMLElement>('[data-drop-axis="x"]');
  if (row) {
    const bounds = row.getBoundingClientRect();
    return y < bounds.bottom + ROW_REACH ? dropInRow(drag, row, x) : null;
  }

  const under = document.elementFromPoint(x, y);
  if (!under) return null;

  // A space's button in the footer: send the item to that space.
  const spaceButton = under.closest<HTMLElement>('[data-drop-space]');
  if (spaceButton?.dataset.dropSpace) {
    return {
      target: destinationInSpace(drag.nodeId, spaceButton.dataset.dropSpace),
      line: null,
      into: spaceButton,
    };
  }

  const list = under.closest<HTMLElement>('[data-drop-list]');
  if (!list) return null;
  const kind = list.dataset.dropList;
  const draggingFolder = isFolderId(drag.nodeId);

  if (kind === 'favorites') {
    if (draggingFolder) return null;
    return dropInGrid(drag, list, x, y);
  }
  if (kind === 'tabs' && draggingFolder) return null;

  // Over the middle of a folder's header: drop into the folder.
  const folderRow = under.closest<HTMLElement>('.folder-row');
  if (folderRow && folderRow !== drag.source && kind === 'pinned') {
    const rect = folderRow.getBoundingClientRect();
    const inMiddle = y > rect.top + rect.height * 0.25 && y < rect.bottom - rect.height * 0.25;
    const folderId = folderRow.dataset.nodeId;
    const spaceId = spaceOfList(list);
    if (inMiddle && folderId && spaceId) {
      return { target: { list: 'pinned', spaceId, folderId }, line: null, into: folderRow };
    }
  }

  return dropInList(drag, list, kind === 'tabs' ? 'tabs' : 'pinned', y);
}

function spaceOfList(list: HTMLElement): string | undefined {
  return list.closest<HTMLElement>('[data-space-id]')?.dataset.spaceId;
}

function dropInList(
  drag: Drag,
  list: HTMLElement,
  kind: 'tabs' | 'pinned',
  y: number,
): Drop | null {
  const spaceId = spaceOfList(list);
  if (!spaceId) return null;

  // Positions are counted with the dragged row taken out, which is how the host
  // interprets the index. A split row counts for as many tabs as it holds.
  const entries = entriesOf(list, drag.nodeId);
  const bounds = list.getBoundingClientRect();
  let index = 0;
  let lineY = bounds.top + 2;

  for (const entry of entries) {
    const rect = entry.element.getBoundingClientRect();
    if (y < rect.top + rect.height / 2) {
      lineY = rect.top - 2;
      break;
    }
    index += entry.nodeIds.length;
    lineY = rect.bottom + 2;
  }

  const folderId = list.dataset.folderId;
  const target: MoveTarget =
    kind === 'tabs'
      ? { list: 'tabs', spaceId, index }
      : { list: 'pinned', spaceId, folderId: folderId ?? null, index };
  // Indented lists (inside folders) get a correspondingly indented line.
  const first = entries[0]?.element.getBoundingClientRect();
  const left = first ? first.left : bounds.left + 2;
  return {
    target,
    line: { x: left, y: lineY, length: bounds.right - left - 2, vertical: false },
    into: null,
  };
}

/** Where a tab dragged along a row of tabs would land: between the two tabs the pointer is nearest. */
function dropInRow(drag: Drag, row: HTMLElement, x: number): Drop | null {
  const spaceId = spaceOfList(row);
  if (!spaceId) return null;

  // Counted with the dragged tab taken out, as in a list: see `dropInList`.
  const entries = entriesOf(row, drag.nodeId);
  const bounds = row.getBoundingClientRect();
  let index = 0;
  let lineX = bounds.left;

  for (const entry of entries) {
    const rect = entry.element.getBoundingClientRect();
    if (x < rect.left + rect.width / 2) {
      lineX = rect.left - 3;
      break;
    }
    index += entry.nodeIds.length;
    lineX = rect.right + 1;
  }

  // The line stands in the gap between two tabs, as tall as they are.
  const first = entries[0]?.element.getBoundingClientRect();
  const top = first ? first.top : bounds.top;
  const height = first ? first.height : bounds.height;
  // Tabs scrolled out of the row are still counted, but the line stays in it.
  lineX = Math.min(Math.max(lineX, bounds.left), bounds.right - 2);
  return {
    target: { list: 'tabs', spaceId, index },
    line: { x: lineX, y: top + 2, length: height - 4, vertical: true },
    into: null,
  };
}

function dropInGrid(drag: Drag, grid: HTMLElement, x: number, y: number): Drop | null {
  const tiles = entriesOf(grid, drag.nodeId).map((entry) => entry.element);
  if (tiles.length === 0) {
    return { target: { list: 'favorites', index: 0 }, line: null, into: grid };
  }

  // Nearest tile, then before or after it depending on which half the pointer is in.
  let nearest = 0;
  let best = Number.POSITIVE_INFINITY;
  for (const [position, tile] of tiles.entries()) {
    const rect = tile.getBoundingClientRect();
    const distance = Math.hypot(x - (rect.left + rect.width / 2), y - (rect.top + rect.height / 2));
    if (distance < best) {
      best = distance;
      nearest = position;
    }
  }
  const rect = tiles[nearest]?.getBoundingClientRect();
  if (!rect) return null;
  const after = x > rect.left + rect.width / 2;
  return {
    target: { list: 'favorites', index: nearest + (after ? 1 : 0) },
    line: {
      x: after ? rect.right + 2 : rect.left - 4,
      y: rect.top,
      length: rect.height,
      vertical: true,
    },
    into: null,
  };
}

/** Where an item goes when dropped on another space: same kind of place, at the top. */
function destinationInSpace(nodeId: NodeId, spaceId: string): MoveTarget {
  const tab = getBrowserState().tabs[nodeId];
  const pinned = isFolderId(nodeId) || tab?.placement === 'pinned';
  return pinned ? { list: 'pinned', spaceId } : { list: 'tabs', spaceId, index: 0 };
}

// ─── Showing it ──────────────────────────────────────────────────────────────

function showDrop(drop: Drop | null): void {
  if (highlighted && highlighted !== drop?.into) {
    delete highlighted.dataset.dropInto;
    highlighted = null;
  }
  if (drop?.into) {
    drop.into.dataset.dropInto = 'true';
    highlighted = drop.into;
  }

  if (!drop?.line) {
    indicator?.remove();
    indicator = null;
    return;
  }
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.className = 'drop-indicator';
    document.body.append(indicator);
  }
  const { x, y, length, vertical } = drop.line;
  indicator.dataset.vertical = String(vertical);
  indicator.style.translate = `${x}px ${y}px`;
  indicator.style.width = vertical ? '2px' : `${length}px`;
  indicator.style.height = vertical ? `${length}px` : '2px';
}

/**
 * Scrolls the tab list while the pointer rests near its top or bottom edge,
 * or a row of tabs while it rests near the row's left or right end.
 */
function autoScroll(drag: Drag, x: number, y: number): void {
  cancelAnimationFrame(drag.scrollFrame);
  const row = drag.source.closest<HTMLElement>('[data-drop-axis="x"]');
  const scroller = row ?? document.elementFromPoint(x, y)?.closest<HTMLElement>('.tab-list');
  if (!scroller) return;
  const rect = scroller.getBoundingClientRect();
  // A row scrolls only while the tab can be dropped on it: see `findDrop`.
  if (row && y >= rect.bottom + ROW_REACH) return;
  const at = row ? x : y;
  const start = row ? rect.left : rect.top;
  const end = row ? rect.right : rect.bottom;
  const speed = at < start + SCROLL_EDGE ? -6 : at > end - SCROLL_EDGE ? 6 : 0;
  if (speed === 0) return;

  const step = () => {
    if (current !== drag) return;
    if (row) scroller.scrollLeft += speed;
    else scroller.scrollTop += speed;
    // The pointer has not moved, but what is under it has.
    drag.drop = findDrop(drag, x, y);
    showDrop(drag.drop);
    drag.scrollFrame = requestAnimationFrame(step);
  };
  drag.scrollFrame = requestAnimationFrame(step);
}
