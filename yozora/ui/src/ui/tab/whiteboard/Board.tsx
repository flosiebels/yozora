import type { Rect } from '@model/layout';
import {
  allowedMove,
  BOARD,
  type BoardItem,
  boundsOf,
  boundsOfAll,
  copiesOf,
  dragHandle,
  type Handle,
  handlesOf,
  LINE_HEIGHT,
  type LineItem,
  MAX_ITEMS,
  moved,
  NOTE_COLOR,
  type NoteItem,
  overlaps,
  rectFrom,
  resized,
  TEXT_SIZES,
  type TextItem,
  type Whiteboard,
  ZOOM_LEAST,
  ZOOM_MOST,
  zoomStep,
  zoomToFit,
} from '@model/whiteboard';
import { NOTE_PADDING, NOTE_TEXT_SIZE } from '@model/whiteboard-svg';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { send } from '../../common/bridge';
import { fileName, lookOf, pictureOf, pngOf, save } from './export';
import { Item, textStyle } from './Item';
import {
  type ExportKind,
  ExportMenu,
  type Style,
  StyleBar,
  type Styled,
  type Tool,
  ToolBar,
  toolForKey,
  ViewBar,
} from './Tools';

const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);
/**
 * What was copied, for pasting: on this board or on another. With the board
 * it was copied on: a picture of a page is a file of that board, and there
 * is none of it on another.
 */
let clipboard: { boardId: string; items: BoardItem[] } = { boardId: '', items: [] };
/** How many steps back can be gone. */
const MOST_STEPS = 100;
/** A press that moves less than this is a click, not a drag. */
const SLIP = 4;

interface Point {
  x: number;
  y: number;
}

/** What the pointer is in the middle of doing. */
type Gesture =
  | { kind: 'draw'; from: Point; item: BoardItem }
  | { kind: 'place'; tool: 'text' | 'note'; at: Point }
  | {
      kind: 'move';
      from: Point;
      dx: number;
      dy: number;
      ids: readonly string[];
      /** Leaves the originals where they are and moves copies of them. */
      copy: boolean;
      dragged: boolean;
      /** What a press that does not become a drag does to what is picked out. */
      click: { id: string; shift: boolean; was: boolean };
    }
  | {
      kind: 'resize';
      handle: Handle;
      from: Rect;
      to: Rect;
      ids: readonly string[];
      /** How far from the frame's own corner the handle was taken hold of. */
      grip: Point;
    }
  | { kind: 'end'; id: string; which: 1 | 2; at: Point }
  | { kind: 'marquee'; from: Point; to: Point; add: boolean }
  | { kind: 'pan'; x: number; y: number; left: number; top: number }
  | { kind: 'erase'; ids: readonly string[] };

type Typed = TextItem | NoteItem;

/** A point on a line from another, kept to the nearest eighth of a turn: with Shift, lines are straight. */
function straight(from: Point, to: Point): Point {
  const angle =
    Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return {
    x: Math.round(from.x + length * Math.cos(angle)),
    y: Math.round(from.y + length * Math.sin(angle)),
  };
}

/** An item with another look, as far as that look is one it has. */
function withStyle(item: BoardItem, change: Partial<Style>): BoardItem {
  const next = { ...item } as BoardItem & Partial<Style>;
  if (change.color !== undefined && 'color' in item) next.color = change.color;
  if (change.size !== undefined && 'size' in item) next.size = change.size;
  if (change.fill !== undefined && 'fill' in item) next.fill = change.fill;
  if (change.scale !== undefined && item.kind === 'text') next.scale = change.scale;
  return next as BoardItem;
}

/** Which looks a kind of item has. */
function styledBy(kind: BoardItem['kind'] | Tool): Styled {
  const none = { color: false, size: false, fill: false, scale: false };
  switch (kind) {
    case 'pen':
    case 'stroke':
    case 'arrow':
    case 'line':
      return { ...none, color: true, size: true };
    case 'rect':
    case 'ellipse':
    case 'diamond':
      return { ...none, color: true, size: true, fill: true };
    case 'text':
      return { ...none, color: true, scale: true };
    case 'note':
      return { ...none, color: true };
    default:
      return none;
  }
}

interface BoardProps {
  board: Whiteboard;
  /** What the board now holds, to be kept. */
  onChange(items: BoardItem[]): void;
}

/**
 * A whiteboard: the board itself, larger than the window and looked at
 * through it, with the tools along the bottom.
 *
 * What is on the board is a list of items (`@model/whiteboard`). Everything
 * the pointer does is a gesture: it begins with a press, shows what it would
 * come to while it is held, and changes the list once, when it is let go.
 * So every gesture is one step that can be undone.
 */
export function Board({ board, onChange }: BoardProps) {
  const [items, setItems] = useState<BoardItem[]>(board.items);
  const [past, setPast] = useState<BoardItem[][]>([]);
  const [future, setFuture] = useState<BoardItem[][]>([]);
  const [tool, setTool] = useState<Tool>('select');
  const [style, setStyle] = useState<Style>({ color: 'ink', size: 4, fill: 'none', scale: 'm' });
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [typing, setTyping] = useState<{ item: Typed; fresh: boolean } | null>(null);
  // What the pointer is doing is drawn from the state, and gone by from a
  // reference: a movement and the letting go that follows it can come before
  // the page is drawn again, and the second has to know of the first.
  const [gesture, drawGesture] = useState<Gesture | null>(null);
  const held = useRef<Gesture | null>(null);
  const setGesture = (next: Gesture | null) => {
    held.current = next;
    drawGesture(next);
  };
  const [zoom, setZoom] = useState(1);
  const [space, setSpace] = useState(false);
  const [said, setSaid] = useState('');
  const view = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  /** Where the view is to be scrolled to once the board has its new size. */
  const scrollTo = useRef<{ left: number; top: number } | null>(null);
  // What the handlers that outlive a drawing of the page go by.
  const live = useRef({ items, picked, zoom, tool, typing });
  live.current = { items, picked, zoom, tool, typing };

  // ─── Changing what the board holds ────────────────────────────────────────

  /** One step: what the board holds from now on. It can be gone back from. */
  const commit = useCallback(
    (next: BoardItem[]) => {
      // What the board held, taken now: by the time the step is noted the
      // board may have been drawn again, and hold what it is being given.
      const before = live.current.items;
      live.current.items = next;
      setPast((steps) => [...steps.slice(-(MOST_STEPS - 1)), before]);
      setFuture([]);
      setItems(next);
      onChange(next);
    },
    [onChange],
  );
  const undo = () => {
    const previous = past.at(-1);
    if (!previous) return;
    setPast(past.slice(0, -1));
    setFuture([items, ...future]);
    setItems(previous);
    setPicked(picked.filter((id) => previous.some((item) => item.id === id)));
    onChange(previous);
  };
  const redo = () => {
    const [next, ...rest] = future;
    if (!next) return;
    setFuture(rest);
    setPast([...past, items]);
    setItems(next);
    setPicked(picked.filter((id) => next.some((item) => item.id === id)));
    onChange(next);
  };
  /** Text has come to another height than was kept: noted, and not a step of its own. */
  const onMeasure = useCallback(
    (id: string, height: number) => {
      const next = live.current.items.map((item) =>
        item.id === id && item.kind === 'text' ? { ...item, height: Math.round(height) } : item,
      );
      setItems(next);
      onChange(next);
    },
    [onChange],
  );

  const pickedItems = useMemo(
    () => items.filter((item) => picked.includes(item.id)),
    [items, picked],
  );
  const remove = (ids: readonly string[]) => {
    if (ids.length === 0) return;
    commit(items.filter((item) => !ids.includes(item.id)));
    setPicked(picked.filter((id) => !ids.includes(id)));
  };
  const add = (made: BoardItem[]) => {
    const room = MAX_ITEMS - items.length;
    if (room <= 0 || made.length === 0) return;
    const fitting = made.slice(0, room);
    commit([...items, ...fitting]);
    setPicked(fitting.map((item) => item.id));
  };
  const reorder = (toFront: boolean) => {
    if (pickedItems.length === 0) return;
    const rest = items.filter((item) => !picked.includes(item.id));
    commit(toFront ? [...rest, ...pickedItems] : [...pickedItems, ...rest]);
  };
  const restyle = (change: Partial<Style>) => {
    setStyle({ ...style, ...change });
    if (pickedItems.length > 0) {
      commit(items.map((item) => (picked.includes(item.id) ? withStyle(item, change) : item)));
    }
  };

  // ─── Looking at the board ──────────────────────────────────────────────────

  const zoomTo = (next: number, clientX?: number, clientY?: number) => {
    const frame = view.current;
    if (!frame) return;
    const to = Math.min(Math.max(next, ZOOM_LEAST), ZOOM_MOST);
    const box = frame.getBoundingClientRect();
    // What is under the pointer (or in the middle) stays where it is.
    const overX = (clientX ?? box.left + box.width / 2) - box.left;
    const overY = (clientY ?? box.top + box.height / 2) - box.top;
    const boardX = (frame.scrollLeft + overX) / zoom;
    const boardY = (frame.scrollTop + overY) / zoom;
    scrollTo.current = { left: boardX * to - overX, top: boardY * to - overY };
    setZoom(to);
  };
  const show = (box: Rect | null, atMost = 1) => {
    const frame = view.current;
    if (!frame) return;
    // With nothing on it, the middle of the board.
    const target = box ?? { x: BOARD.width / 2, y: BOARD.height / 2, width: 0, height: 0 };
    const to = box ? Math.min(zoomToFit(box, frame.clientWidth, frame.clientHeight), atMost) : 1;
    scrollTo.current = {
      left: (target.x + target.width / 2) * to - frame.clientWidth / 2,
      top: (target.y + target.height / 2) * to - frame.clientHeight / 2,
    };
    setZoom(to);
  };
  const showAll = () => show(boundsOfAll(items));
  // The board is opened showing what is on it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the board is first drawn.
  useLayoutEffect(() => show(boundsOfAll(items)), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: after the board has taken the size its zoom gives it.
  useLayoutEffect(() => {
    const frame = view.current;
    if (!frame || !scrollTo.current) return;
    frame.scrollLeft = scrollTo.current.left;
    frame.scrollTop = scrollTo.current.top;
    scrollTo.current = null;
  }, [zoom]);
  // Pinching, or the wheel with Command held, zooms about the pointer. The
  // page itself would zoom otherwise, so the listener has to be able to stop it.
  useEffect(() => {
    const frame = view.current;
    if (!frame) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(live.current.zoom * Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
    };
    frame.addEventListener('wheel', onWheel, { passive: false });
    return () => frame.removeEventListener('wheel', onWheel);
  });

  // ─── The pointer ───────────────────────────────────────────────────────────

  const pointOf = (event: { clientX: number; clientY: number }): Point => {
    const box = surface.current?.getBoundingClientRect();
    const within = (value: number, limit: number) =>
      Math.round(Math.min(Math.max(value, 0), limit));
    return {
      x: within((event.clientX - (box?.left ?? 0)) / zoom, BOARD.width),
      y: within((event.clientY - (box?.top ?? 0)) / zoom, BOARD.height),
    };
  };
  /** The item under the pointer, whatever has the pointer captured. */
  const itemAt = (event: { clientX: number; clientY: number }): string | null =>
    document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement | SVGElement>('[data-item]')?.dataset.item ?? null;

  const startTyping = (item: Typed, fresh: boolean) => {
    setTyping({ item, fresh });
    setPicked([]);
    setTool('select');
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A press outside the field ends what is being typed; that is all it does.
    if (typing || (event.button !== 0 && event.button !== 1)) return;
    const at = pointOf(event);
    const using: Tool = event.button === 1 || space ? 'hand' : tool;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that cannot be held is still followed while it is over the board.
    }
    const frame = view.current;
    const look = { color: style.color, size: style.size };
    if (using === 'hand') {
      if (frame) {
        setGesture({
          kind: 'pan',
          x: event.clientX,
          y: event.clientY,
          left: frame.scrollLeft,
          top: frame.scrollTop,
        });
      }
    } else if (using === 'pen') {
      const item: BoardItem = { id: newId(), kind: 'stroke', points: [at.x, at.y], ...look };
      setGesture({ kind: 'draw', from: at, item });
    } else if (using === 'eraser') {
      const id = itemAt(event);
      setGesture({ kind: 'erase', ids: id ? [id] : [] });
    } else if (using === 'rect' || using === 'ellipse' || using === 'diamond') {
      const item: BoardItem = {
        id: newId(),
        kind: using,
        x: at.x,
        y: at.y,
        width: 0,
        height: 0,
        ...look,
        fill: style.fill,
      };
      setGesture({ kind: 'draw', from: at, item });
    } else if (using === 'arrow' || using === 'line') {
      const item: BoardItem = {
        id: newId(),
        kind: 'line',
        x1: at.x,
        y1: at.y,
        x2: at.x,
        y2: at.y,
        ...look,
        arrow: using === 'arrow',
      };
      setGesture({ kind: 'draw', from: at, item });
    } else if (using === 'text' || using === 'note') {
      setGesture({ kind: 'place', tool: using, at });
    } else {
      const target = event.target as Element;
      const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle;
      const only = pickedItems.length === 1 ? pickedItems[0] : undefined;
      if ((handle === 'p1' || handle === 'p2') && only?.kind === 'line') {
        setGesture({ kind: 'end', id: only.id, which: handle === 'p1' ? 1 : 2, at });
        return;
      }
      const frameOf = boundsOfAll(pickedItems);
      if (handle && frameOf) {
        // The handle sits a little outside the corner it moves: the corner
        // keeps that distance from the pointer, and does not jump to it.
        const cornerX = handle.includes('w')
          ? frameOf.x
          : handle.includes('e')
            ? frameOf.x + frameOf.width
            : at.x;
        const cornerY = handle.includes('n')
          ? frameOf.y
          : handle.includes('s')
            ? frameOf.y + frameOf.height
            : at.y;
        setGesture({
          kind: 'resize',
          handle: handle as Handle,
          from: frameOf,
          to: frameOf,
          ids: picked,
          grip: { x: at.x - cornerX, y: at.y - cornerY },
        });
        return;
      }
      const id = target.closest<HTMLElement | SVGElement>('[data-item]')?.dataset.item;
      if (id) {
        const was = picked.includes(id);
        const ids = was ? picked : event.shiftKey ? [...picked, id] : [id];
        setPicked(ids);
        setGesture({
          kind: 'move',
          from: at,
          dx: 0,
          dy: 0,
          ids,
          copy: event.altKey,
          dragged: false,
          click: { id, shift: event.shiftKey, was },
        });
      } else {
        if (!event.shiftKey) setPicked([]);
        setGesture({ kind: 'marquee', from: at, to: at, add: event.shiftKey });
      }
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = held.current;
    if (!gesture) return;
    const at = pointOf(event);
    if (gesture.kind === 'pan') {
      const frame = view.current;
      if (frame) {
        frame.scrollLeft = gesture.left - (event.clientX - gesture.x);
        frame.scrollTop = gesture.top - (event.clientY - gesture.y);
      }
    } else if (gesture.kind === 'draw') {
      const { item, from } = gesture;
      if (item.kind === 'stroke') {
        const lastX = item.points.at(-2) ?? at.x;
        const lastY = item.points.at(-1) ?? at.y;
        // A point every few pixels of the screen is enough, and keeps a line short.
        if (Math.hypot(at.x - lastX, at.y - lastY) * zoom >= 3) {
          setGesture({ ...gesture, item: { ...item, points: [...item.points, at.x, at.y] } });
        }
      } else if (item.kind === 'line') {
        const end = event.shiftKey ? straight(from, at) : at;
        setGesture({ ...gesture, item: { ...item, x2: end.x, y2: end.y } });
      } else if (item.kind === 'rect' || item.kind === 'ellipse' || item.kind === 'diamond') {
        let box = rectFrom(from.x, from.y, at.x, at.y);
        if (event.shiftKey) {
          // Shift makes it as high as it is wide: a square, a circle.
          const side = Math.max(box.width, box.height);
          box = rectFrom(
            from.x,
            from.y,
            from.x + (at.x < from.x ? -side : side),
            from.y + (at.y < from.y ? -side : side),
          );
        }
        setGesture({ ...gesture, item: { ...item, ...box } });
      }
    } else if (gesture.kind === 'move') {
      const lifted = items.filter((item) => gesture.ids.includes(item.id));
      const { dx, dy } = allowedMove(lifted, at.x - gesture.from.x, at.y - gesture.from.y);
      const dragged =
        gesture.dragged || Math.hypot(at.x - gesture.from.x, at.y - gesture.from.y) * zoom >= SLIP;
      setGesture({ ...gesture, dx, dy, dragged });
    } else if (gesture.kind === 'resize') {
      // A picture keeps its shape; anything does with Shift held.
      const keep = event.shiftKey || pickedItems.some((item) => item.kind === 'capture');
      setGesture({
        ...gesture,
        to: dragHandle(
          gesture.from,
          gesture.handle,
          at.x - gesture.grip.x,
          at.y - gesture.grip.y,
          keep,
        ),
      });
    } else if (gesture.kind === 'end') {
      const line = items.find((item) => item.id === gesture.id);
      const fixed =
        line?.kind === 'line'
          ? gesture.which === 1
            ? { x: line.x2, y: line.y2 }
            : { x: line.x1, y: line.y1 }
          : at;
      setGesture({ ...gesture, at: event.shiftKey ? straight(fixed, at) : at });
    } else if (gesture.kind === 'marquee') {
      setGesture({ ...gesture, to: at });
    } else if (gesture.kind === 'erase') {
      const id = itemAt(event);
      if (id && !gesture.ids.includes(id)) setGesture({ ...gesture, ids: [...gesture.ids, id] });
    }
  };

  const onPointerUp = () => {
    const done = held.current;
    setGesture(null);
    if (!done) return;
    if (done.kind === 'draw') {
      let { item } = done;
      if (item.kind === 'line') {
        // A line that goes nowhere was a slip.
        if (Math.hypot(item.x2 - item.x1, item.y2 - item.y1) * zoom < SLIP) return;
      } else if (item.kind === 'rect' || item.kind === 'ellipse' || item.kind === 'diamond') {
        // A press without a drag puts a shape of an ordinary size there.
        if (item.width * zoom < SLIP && item.height * zoom < SLIP) {
          item = {
            ...item,
            x: Math.max(0, done.from.x - 80),
            y: Math.max(0, done.from.y - 55),
            width: 160,
            height: 110,
          };
        }
      }
      add([item]);
      // A line drawn by hand is seldom the only one; a shape is placed, and then arranged.
      if (item.kind === 'stroke') setPicked([]);
      else setTool('select');
    } else if (done.kind === 'place') {
      const size = TEXT_SIZES[style.scale];
      const base = { id: newId(), x: done.at.x, text: '' };
      startTyping(
        done.tool === 'text'
          ? {
              ...base,
              kind: 'text',
              y: Math.max(0, done.at.y - Math.round((size * LINE_HEIGHT) / 2)),
              width: 260,
              height: Math.round(size * LINE_HEIGHT),
              color: style.color,
              scale: style.scale,
            }
          : {
              ...base,
              kind: 'note',
              x: Math.max(0, done.at.x - 100),
              y: Math.max(0, done.at.y - 80),
              width: 200,
              height: 160,
              // A note is a slip of coloured paper: ink would make it a black one.
              color: style.color === 'ink' ? NOTE_COLOR : style.color,
            },
        true,
      );
    } else if (done.kind === 'move') {
      const { click } = done;
      if (!done.dragged) {
        // A click: with Shift it takes one that was picked out of the set; alone, it picks just that one.
        if (click.shift && click.was) setPicked(picked.filter((id) => id !== click.id));
        else if (!click.shift) setPicked([click.id]);
        return;
      }
      const lifted = items.filter((item) => done.ids.includes(item.id));
      if (done.copy) {
        const copies = lifted.map((item) => ({ ...moved(item, done.dx, done.dy), id: newId() }));
        add(copies);
      } else {
        commit(
          items.map((item) => (done.ids.includes(item.id) ? moved(item, done.dx, done.dy) : item)),
        );
      }
    } else if (done.kind === 'resize') {
      if (
        done.to.width !== done.from.width ||
        done.to.height !== done.from.height ||
        done.to.x !== done.from.x ||
        done.to.y !== done.from.y
      ) {
        commit(
          items.map((item) =>
            done.ids.includes(item.id) ? resized(item, done.from, done.to) : item,
          ),
        );
      }
    } else if (done.kind === 'end') {
      commit(
        items.map((item) =>
          item.id === done.id && item.kind === 'line'
            ? done.which === 1
              ? { ...item, x1: done.at.x, y1: done.at.y }
              : { ...item, x2: done.at.x, y2: done.at.y }
            : item,
        ),
      );
    } else if (done.kind === 'marquee') {
      const box = rectFrom(done.from.x, done.from.y, done.to.x, done.to.y);
      if (Math.max(box.width, box.height) * zoom < SLIP) return;
      const inside = items.filter((item) => overlaps(boundsOf(item), box)).map((item) => item.id);
      setPicked(done.add ? [...new Set([...picked, ...inside])] : inside);
    } else if (done.kind === 'erase') {
      remove(done.ids);
    }
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'select' || typing) return;
    const id = (event.target as Element).closest<HTMLElement | SVGElement>('[data-item]')?.dataset
      .item;
    const item = items.find((one) => one.id === id);
    if (!item) {
      // On the bare board: text, there.
      const at = pointOf(event);
      const size = TEXT_SIZES[style.scale];
      startTyping(
        {
          id: newId(),
          kind: 'text',
          x: at.x,
          y: Math.max(0, at.y - Math.round((size * LINE_HEIGHT) / 2)),
          width: 260,
          height: Math.round(size * LINE_HEIGHT),
          text: '',
          color: style.color,
          scale: style.scale,
        },
        true,
      );
    } else if (item.kind === 'text' || item.kind === 'note') {
      startTyping(item, false);
    } else if (item.kind === 'link' || item.kind === 'capture') {
      send('tabs.create', { input: item.url });
    }
  };

  /** What was typed is kept; text with nothing in it was a slip, and goes. */
  const finishTyping = (text: string, height: number) => {
    const done = live.current.typing;
    if (!done) return;
    setTyping(null);
    const { item, fresh } = done;
    const kept: Typed =
      item.kind === 'text'
        ? { ...item, text, height: Math.max(10, Math.round(height)) }
        : { ...item, text };
    if (!text.trim() && (fresh || item.kind === 'text')) {
      if (!fresh) remove([item.id]);
      return;
    }
    if (fresh) add([kept]);
    else if (text !== item.text) commit(items.map((one) => (one.id === item.id ? kept : one)));
  };

  /** Says something for a moment, over the board. */
  const tell = (text: string) => {
    setSaid(text);
    setTimeout(() => setSaid(''), 2200);
  };

  // ─── The keyboard ──────────────────────────────────────────────────────────

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (typing || target?.closest('input, textarea, [contenteditable]')) return;
      const command = event.metaKey || event.ctrlKey;
      const key = event.key;
      if (command) {
        const letter = key.toLowerCase();
        if (letter === 'z') event.shiftKey ? redo() : undo();
        else if (letter === 'a') {
          setTool('select');
          setPicked(items.map((item) => item.id));
        } else if (letter === 'c' || letter === 'x') {
          if (pickedItems.length === 0) return;
          clipboard = { boardId: board.id, items: pickedItems };
          if (letter === 'x') remove(picked);
        } else if (letter === 'v') {
          // On another board than they were copied on, pictures of pages are
          // left out: their files are the other board's.
          const here = clipboard.boardId === board.id;
          const fitting = here
            ? clipboard.items
            : clipboard.items.filter((item) => item.kind !== 'capture');
          if (fitting.length < clipboard.items.length) {
            tell('Pictures of pages stay on their whiteboard');
          }
          if (fitting.length === 0) return;
          const copies = copiesOf(fitting, newId);
          // Pasted once more, the copies go a little further on.
          clipboard = { boardId: board.id, items: copies };
          setTool('select');
          add(copies);
        } else return;
        event.preventDefault();
        return;
      }
      if (event.altKey) return;
      if (key === 'Backspace' || key === 'Delete') remove(picked);
      else if (key === 'Escape') {
        setTool('select');
        setPicked([]);
        setGesture(null);
      } else if (key === ' ') setSpace(true);
      else if (key === 'Enter' && pickedItems.length === 1) {
        const [only] = pickedItems;
        if (only?.kind === 'text' || only?.kind === 'note') startTyping(only, false);
        else return;
      } else if (key.startsWith('Arrow') && pickedItems.length > 0) {
        const step = event.shiftKey ? 10 : 1;
        const { dx, dy } = allowedMove(
          pickedItems,
          key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0,
          key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0,
        );
        commit(items.map((item) => (picked.includes(item.id) ? moved(item, dx, dy) : item)));
      } else {
        const picks = key.length === 1 ? toolForKey(key) : null;
        if (!picks) return;
        setTool(picks);
        if (picks !== 'select') setPicked([]);
      }
      event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') setSpace(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  // ─── A picture of the board ────────────────────────────────────────────────

  const exportAs = async (kind: ExportKind) => {
    const element = surface.current;
    const what = pickedItems.length > 0 ? pickedItems : items;
    const picture = element ? await pictureOf(board.id, what, lookOf(element)) : null;
    if (!picture) return;
    if (kind === 'svg') {
      save(new Blob([picture.svg], { type: 'image/svg+xml' }), fileName(board.name, 'svg'));
      return;
    }
    const png = await pngOf(picture);
    if (!png) {
      tell('The picture could not be made');
    } else if (kind === 'png') {
      save(png, fileName(board.name, 'png'));
    } else {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        tell('Copied');
      } catch {
        tell('It could not be copied');
      }
    }
  };

  // ─── What is drawn ─────────────────────────────────────────────────────────

  /** The items as the gesture in hand would leave them. */
  const shown = useMemo(() => {
    if (!gesture) return items;
    if (gesture.kind === 'draw') return [...items, gesture.item];
    if (gesture.kind === 'move' && gesture.dragged) {
      const lifted = items.filter((item) => gesture.ids.includes(item.id));
      const there = lifted.map((item) => moved(item, gesture.dx, gesture.dy));
      if (gesture.copy)
        return [...items, ...there.map((item) => ({ ...item, id: `${item.id}-copy` }))];
      return items.map((item) => there.find((one) => one.id === item.id) ?? item);
    }
    if (gesture.kind === 'resize') {
      return items.map((item) =>
        gesture.ids.includes(item.id) ? resized(item, gesture.from, gesture.to) : item,
      );
    }
    if (gesture.kind === 'end') {
      return items.map((item) =>
        item.id === gesture.id && item.kind === 'line'
          ? gesture.which === 1
            ? { ...item, x1: gesture.at.x, y1: gesture.at.y }
            : { ...item, x2: gesture.at.x, y2: gesture.at.y }
          : item,
      );
    }
    return items;
  }, [items, gesture]);

  const shownPicked = shown.filter((item) => picked.includes(item.id));
  const frame = gesture?.kind === 'draw' ? null : boundsOfAll(shownPicked);
  const only = shownPicked.length === 1 ? shownPicked[0] : undefined;
  const line: LineItem | null = only?.kind === 'line' ? only : null;
  const handles: readonly Handle[] = only ? handlesOf(only) : ['nw', 'ne', 'se', 'sw'];
  const marquee =
    gesture?.kind === 'marquee'
      ? rectFrom(gesture.from.x, gesture.from.y, gesture.to.x, gesture.to.y)
      : null;
  const fading = gesture?.kind === 'erase' ? gesture.ids : [];

  const kinds = pickedItems.length > 0 ? pickedItems.map((item) => item.kind) : [tool];
  const styled = kinds.map(styledBy).reduce((all, one) => ({
    color: all.color || one.color,
    size: all.size || one.size,
    fill: all.fill || one.fill,
    scale: all.scale || one.scale,
  }));
  // The bar shows the look of what is picked out, where it has one.
  const first = pickedItems[0];
  const current: Style = {
    color: first && 'color' in first ? first.color : style.color,
    size: first && 'size' in first ? first.size : style.size,
    fill: first && 'fill' in first ? first.fill : style.fill,
    scale: first?.kind === 'text' ? first.scale : style.scale,
  };
  const using: Tool = space || gesture?.kind === 'pan' ? 'hand' : tool;

  return (
    <div className="wb" style={{ '--wb-unit': `${1 / zoom}px` } as React.CSSProperties}>
      <div className="wb-view" ref={view}>
        <div style={{ width: BOARD.width * zoom, height: BOARD.height * zoom }}>
          <div
            ref={surface}
            className="wb-board"
            data-tool={using}
            data-held={gesture?.kind === 'pan' || undefined}
            style={{ width: BOARD.width, height: BOARD.height, transform: `scale(${zoom})` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => setGesture(null)}
            onDoubleClick={onDoubleClick}
          >
            {shown.map((item) => (
              <Item
                key={item.id}
                item={item}
                boardId={board.id}
                profileId={board.profileId}
                fading={fading.includes(item.id)}
                hidden={typing?.item.id === item.id}
                onMeasure={onMeasure}
              />
            ))}
            {frame && !typing && (
              <div
                className="wb-frame"
                data-line={line ? true : undefined}
                style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
              >
                {line
                  ? ([1, 2] as const).map((which) => (
                      <span
                        key={which}
                        className="wb-handle"
                        data-handle={`p${which}`}
                        style={{
                          left: (which === 1 ? line.x1 : line.x2) - frame.x,
                          top: (which === 1 ? line.y1 : line.y2) - frame.y,
                        }}
                      />
                    ))
                  : handles.map((handle) => (
                      <span key={handle} className="wb-handle" data-handle={handle} />
                    ))}
              </div>
            )}
            {marquee && (
              <div
                className="wb-marquee"
                style={{
                  left: marquee.x,
                  top: marquee.y,
                  width: marquee.width,
                  height: marquee.height,
                }}
              />
            )}
            {typing && <Field item={typing.item} onDone={finishTyping} />}
          </div>
        </div>
      </div>
      <StyleBar
        style={current}
        styled={styled}
        picked={pickedItems.length > 0}
        onStyle={restyle}
        onFront={() => reorder(true)}
        onBack={() => reorder(false)}
        onDuplicate={() => add(copiesOf(pickedItems, newId))}
        onDelete={() => remove(picked)}
      />
      {said && (
        <output className="wb-said" aria-live="polite">
          {said}
        </output>
      )}
      <ToolBar
        tool={tool}
        onPick={(next) => {
          setTool(next);
          if (next !== 'select') setPicked([]);
        }}
      />
      <div className="wb-corner">
        <ViewBar
          zoom={zoom}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          onUndo={undo}
          onRedo={redo}
          onZoom={(direction) => zoomTo(zoomStep(zoom, direction))}
          onActualSize={() => zoomTo(1)}
          onFit={showAll}
        />
        <ExportMenu
          picked={pickedItems.length > 0}
          empty={items.length === 0}
          onExport={exportAs}
        />
      </div>
    </div>
  );
}

/** The field text or a note is typed in: where the item is, set as the item is. */
function Field({ item, onDone }: { item: Typed; onDone(text: string, height: number): void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const grow = () => {
    const element = field.current;
    if (!element || item.kind !== 'text') return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the field appears.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    grow();
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  }, []);
  const note = item.kind === 'note';
  return (
    <textarea
      ref={field}
      className={note ? 'wb-field wb-note' : 'wb-field wb-text'}
      style={
        note
          ? {
              left: item.x,
              top: item.y,
              width: item.width,
              height: item.height,
              background: item.color,
              padding: NOTE_PADDING,
              fontSize: NOTE_TEXT_SIZE,
            }
          : { left: item.x, top: item.y, width: item.width, ...textStyle(item) }
      }
      defaultValue={item.text}
      spellCheck={false}
      onInput={grow}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // Escape, or Command with Return, ends the typing; Return alone is a new line.
        if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
          event.preventDefault();
          event.currentTarget.blur();
        }
        event.stopPropagation();
      }}
      onBlur={(event) => onDone(event.currentTarget.value, event.currentTarget.scrollHeight)}
    />
  );
}
