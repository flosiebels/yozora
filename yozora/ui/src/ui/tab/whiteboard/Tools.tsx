import { BOARD_COLORS, type Fill, LINE_SIZES, type TextScale } from '@model/whiteboard';
import {
  BringToFront,
  Circle,
  ClipboardCopy,
  Copy,
  Diamond,
  Download,
  Eraser,
  FileCode2,
  Hand,
  Image as ImageIcon,
  type LucideIcon,
  Maximize,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Redo2,
  SendToBack,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { paint } from './Item';

export type Tool =
  | 'select'
  | 'hand'
  | 'pen'
  | 'eraser'
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'arrow'
  | 'line'
  | 'text'
  | 'note';

/** How the next thing made will look, and what a change applies to what is picked out. */
export interface Style {
  color: string;
  size: number;
  fill: Fill;
  scale: TextScale;
}

/**
 * The tools, in the order of the bar, in groups: getting about; drawing by
 * hand; shapes and lines; words. Each has a letter that picks it.
 */
export const TOOLS: readonly (readonly [Tool, string, string, LucideIcon])[][] = [
  [
    ['select', 'Select and move', 'V', MousePointer2],
    ['hand', 'Move the board', 'H', Hand],
  ],
  [
    ['pen', 'Draw', 'P', Pencil],
    ['eraser', 'Rub out', 'E', Eraser],
  ],
  [
    ['rect', 'Rectangle', 'R', Square],
    ['ellipse', 'Ellipse', 'O', Circle],
    ['diamond', 'Diamond', 'D', Diamond],
    ['arrow', 'Arrow', 'A', MoveUpRight],
    ['line', 'Line', 'L', Minus],
  ],
  [
    ['text', 'Text', 'T', Type],
    ['note', 'Sticky note', 'N', StickyNote],
  ],
];

/** The tool a key picks, if it picks one. */
export function toolForKey(key: string): Tool | null {
  const letter = key.toUpperCase();
  for (const group of TOOLS) {
    for (const [tool, , picks] of group) if (picks === letter) return tool;
  }
  return null;
}

/** The bar of tools along the bottom of the board. */
export function ToolBar({ tool, onPick }: { tool: Tool; onPick(tool: Tool): void }) {
  return (
    <div className="wb-bar wb-tools" role="toolbar" aria-label="Tools">
      {TOOLS.map((group) => (
        <div key={group[0]?.[0]} className="wb-group">
          {group.map(([name, label, key, Icon]) => (
            <button
              key={name}
              type="button"
              className="wb-button"
              title={`${label} (${key})`}
              aria-label={label}
              aria-pressed={tool === name}
              onClick={() => onPick(name)}
            >
              <Icon />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Which of the looks have a say for a tool, or for what is picked out. */
export interface Styled {
  color: boolean;
  size: boolean;
  fill: boolean;
  scale: boolean;
}

interface StyleBarProps {
  style: Style;
  styled: Styled;
  /** Something is picked out: it can be ordered, copied and taken away. */
  picked: boolean;
  onStyle(change: Partial<Style>): void;
  onFront(): void;
  onBack(): void;
  onDuplicate(): void;
  onDelete(): void;
}

const FILLS: readonly [Fill, string][] = [
  ['none', 'No fill'],
  ['tint', 'Light fill'],
  ['solid', 'Solid fill'],
];
const SCALES: readonly [TextScale, string][] = [
  ['s', 'Small'],
  ['m', 'Medium'],
  ['l', 'Large'],
];

/**
 * How things look: shown only while it has something to say, which is when
 * a tool that makes something is in hand or something is picked out, and
 * then only with the choices that apply.
 */
export function StyleBar(props: StyleBarProps) {
  const { style, styled, picked, onStyle } = props;
  if (!styled.color && !picked) return null;
  return (
    <div className="wb-bar wb-style" role="toolbar" aria-label="Look">
      {styled.color && (
        <div className="wb-group">
          {BOARD_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className="wb-swatch"
              title={color === 'ink' ? 'Ink' : color}
              aria-label={color === 'ink' ? 'Ink' : `Colour ${color}`}
              aria-pressed={style.color === color}
              style={{ color: paint(color) }}
              onClick={() => onStyle({ color })}
            />
          ))}
        </div>
      )}
      {styled.size && (
        <div className="wb-group">
          {LINE_SIZES.map((size, index) => (
            <button
              key={size}
              type="button"
              className="wb-button"
              title={['Fine', 'Medium', 'Bold'][index]}
              aria-label={`${['Fine', 'Medium', 'Bold'][index]} line`}
              aria-pressed={style.size === size}
              onClick={() => onStyle({ size })}
            >
              <span className="wb-line-sample" style={{ height: size }} />
            </button>
          ))}
        </div>
      )}
      {styled.fill && (
        <div className="wb-group">
          {FILLS.map(([fill, label]) => (
            <button
              key={fill}
              type="button"
              className="wb-button"
              title={label}
              aria-label={label}
              aria-pressed={style.fill === fill}
              onClick={() => onStyle({ fill })}
            >
              <span className="wb-fill-sample" data-fill={fill} />
            </button>
          ))}
        </div>
      )}
      {styled.scale && (
        <div className="wb-group">
          {SCALES.map(([scale, label]) => (
            <button
              key={scale}
              type="button"
              className="wb-button wb-letter"
              data-scale={scale}
              title={`${label} text`}
              aria-label={`${label} text`}
              aria-pressed={style.scale === scale}
              onClick={() => onStyle({ scale })}
            >
              A
            </button>
          ))}
        </div>
      )}
      {picked && (
        <div className="wb-group">
          <IconButton label="Bring to front" icon={BringToFront} onClick={props.onFront} />
          <IconButton label="Send to back" icon={SendToBack} onClick={props.onBack} />
          <IconButton label="Duplicate" icon={Copy} onClick={props.onDuplicate} />
          <IconButton label="Delete (⌫)" icon={Trash2} onClick={props.onDelete} />
        </div>
      )}
    </div>
  );
}

function IconButton({
  label,
  icon: Icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className="wb-button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon />
    </button>
  );
}

interface ViewBarProps {
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
  onZoom(direction: 1 | -1): void;
  onActualSize(): void;
  onFit(): void;
}

/** Going back and forth in what was done, and how near the board is looked at. */
export function ViewBar(props: ViewBarProps) {
  return (
    <div className="wb-bar wb-view-bar" role="toolbar" aria-label="History and zoom">
      <div className="wb-group">
        <IconButton
          label="Undo (⌘Z)"
          icon={Undo2}
          disabled={!props.canUndo}
          onClick={props.onUndo}
        />
        <IconButton
          label="Redo (⇧⌘Z)"
          icon={Redo2}
          disabled={!props.canRedo}
          onClick={props.onRedo}
        />
      </div>
      <div className="wb-group">
        <IconButton label="Zoom out" icon={ZoomOut} onClick={() => props.onZoom(-1)} />
        <button
          type="button"
          className="wb-button wb-zoom"
          title="Actual size"
          onClick={props.onActualSize}
        >
          {Math.round(props.zoom * 100)}%
        </button>
        <IconButton label="Zoom in" icon={ZoomIn} onClick={() => props.onZoom(1)} />
        <IconButton label="Show everything" icon={Maximize} onClick={props.onFit} />
      </div>
    </div>
  );
}

export type ExportKind = 'png' | 'svg' | 'copy';

/** A button that opens the three ways a board leaves the browser. */
export function ExportMenu({
  picked,
  empty,
  onExport,
}: {
  picked: boolean;
  empty: boolean;
  onExport(kind: ExportKind): void;
}) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', onEscape);
    };
  }, [open]);
  const choose = (kind: ExportKind) => {
    setOpen(false);
    onExport(kind);
  };
  const what = picked ? 'Selection' : 'Board';
  return (
    <div className="wb-bar wb-export" ref={menu}>
      <button
        type="button"
        className="wb-button wb-export-button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={empty}
        onClick={() => setOpen(!open)}
      >
        <Download />
        Export
      </button>
      {open && (
        <div className="wb-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => choose('png')}>
            <ImageIcon />
            {what} as PNG image
          </button>
          <button type="button" role="menuitem" onClick={() => choose('svg')}>
            <FileCode2 />
            {what} as SVG drawing
          </button>
          <button type="button" role="menuitem" onClick={() => choose('copy')}>
            <ClipboardCopy />
            Copy {what.toLowerCase()} as image
          </button>
        </div>
      )}
    </div>
  );
}
