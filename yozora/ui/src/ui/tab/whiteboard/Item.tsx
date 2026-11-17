import { displayHost, iconOf } from '@model/url';
import {
  type BoardItem,
  boundsOf,
  LINE_HEIGHT,
  TEXT_SIZES,
  type TextItem,
} from '@model/whiteboard';
import { arrowHead, diamondPoints, NOTE_INK, strokePath, TINT } from '@model/whiteboard-svg';
import { memo, useLayoutEffect, useRef } from 'react';
import { Favicon } from '../../common/Favicon';

/** A colour of an item as a colour of the page: `ink` is the text's own. */
export const paint = (color: string) => (color === 'ink' ? 'currentColor' : color);

/** Room around a drawn item for what goes beyond its rectangle: half a thick line, an arrowhead. */
const ROOM = 24;
/** A thin line is picked by pressing near it, not exactly on it. */
const REACH = 14;

interface ItemProps {
  item: BoardItem;
  boardId: string;
  profileId: string;
  /** Shown faintly: it is about to be rubbed out. */
  fading: boolean;
  /** Hidden while it is being typed in, where a field stands in for it. */
  hidden: boolean;
  /** Text that has come to another height than is kept for it says so. */
  onMeasure(id: string, height: number): void;
}

/**
 * One thing on the board, drawn where it is. Every item is an element of its
 * own, in the order the board has them, so that what was made later lies on
 * top whatever kind it is. What an item looks like when it is picked out is
 * not drawn here: that is the selection's frame, over everything.
 */
export const Item = memo(function Item({
  item,
  boardId,
  profileId,
  fading,
  hidden,
  onMeasure,
}: ItemProps) {
  const state = { 'data-item': item.id, 'data-fading': fading || undefined };

  if (item.kind === 'stroke' || item.kind === 'line' || isShape(item)) {
    const box = boundsOf(item);
    const dx = ROOM - box.x;
    const dy = ROOM - box.y;
    const color = paint(item.color);
    const line = {
      fill: 'none',
      stroke: color,
      strokeWidth: item.size,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
    };
    /** The same shape again, unseen and thick: what the pointer finds. */
    const reach = { fill: 'none', stroke: 'transparent', strokeWidth: Math.max(item.size, REACH) };
    return (
      <svg
        className="wb-item wb-drawn"
        {...state}
        style={{ left: box.x - ROOM, top: box.y - ROOM }}
        width={box.width + ROOM * 2}
        height={box.height + ROOM * 2}
        aria-hidden="true"
      >
        {item.kind === 'stroke' && (
          <>
            <path d={strokePath(item.points, dx, dy)} {...reach} strokeLinecap="round" />
            <path d={strokePath(item.points, dx, dy)} {...line} />
          </>
        )}
        {item.kind === 'line' && (
          <>
            <path
              d={`M${item.x1 + dx} ${item.y1 + dy}L${item.x2 + dx} ${item.y2 + dy}`}
              {...reach}
            />
            <path
              d={`M${item.x1 + dx} ${item.y1 + dy}L${item.x2 + dx} ${item.y2 + dy}`}
              {...line}
            />
            {item.arrow && <path d={arrowHead(item, dx, dy)} {...line} />}
          </>
        )}
        {isShape(item) &&
          (() => {
            const filled = item.fill !== 'none';
            const look = {
              ...line,
              fill: filled ? color : 'none',
              fillOpacity: item.fill === 'tint' ? TINT : 1,
              // A shape with nothing in it is picked by its edge, so that
              // what it is drawn around can still be reached. As a style, which
              // the page's own rule for drawn things gives way to.
              style: { pointerEvents: filled ? ('all' as const) : ('stroke' as const) },
            };
            const x = ROOM;
            const y = ROOM;
            if (item.kind === 'rect') {
              const corner = Math.min(8, item.width / 2, item.height / 2);
              const shape = { x, y, width: item.width, height: item.height, rx: corner };
              return (
                <>
                  <rect {...shape} {...reach} />
                  <rect {...shape} {...look} />
                </>
              );
            }
            if (item.kind === 'ellipse') {
              const shape = {
                cx: x + item.width / 2,
                cy: y + item.height / 2,
                rx: item.width / 2,
                ry: item.height / 2,
              };
              return (
                <>
                  <ellipse {...shape} {...reach} />
                  <ellipse {...shape} {...look} />
                </>
              );
            }
            const points = diamondPoints({ x, y, width: item.width, height: item.height });
            return (
              <>
                <polygon points={points} {...reach} />
                <polygon points={points} {...look} />
              </>
            );
          })()}
      </svg>
    );
  }

  if (item.kind === 'text') {
    return <TextView item={item} state={state} hidden={hidden} onMeasure={onMeasure} />;
  }

  const place = { left: item.x, top: item.y, width: item.width };
  if (item.kind === 'note') {
    return (
      <div
        className="wb-item wb-note"
        {...state}
        style={{
          ...place,
          height: item.height,
          background: paint(item.color),
          color: NOTE_INK,
          visibility: hidden ? 'hidden' : undefined,
        }}
      >
        {item.text}
      </div>
    );
  }
  if (item.kind === 'link') {
    return (
      <div className="wb-item wb-card" {...state} style={place} title={item.url}>
        <Favicon icon={iconOf(item.url)} profileId={profileId} />
        <span className="wb-card-title">{item.title || displayHost(item.url)}</span>
        <span className="wb-card-site">{displayHost(item.url)}</span>
      </div>
    );
  }
  return (
    <img
      className="wb-item wb-picture"
      {...state}
      style={{ ...place, height: item.height }}
      src={`whiteboard-image/${boardId}/${item.image}`}
      alt={item.title}
      title={item.title || item.url}
      draggable={false}
    />
  );
});

const isShape = (
  item: BoardItem,
): item is Extract<BoardItem, { kind: 'rect' | 'ellipse' | 'diamond' }> =>
  item.kind === 'rect' || item.kind === 'ellipse' || item.kind === 'diamond';

/** How text of an item is set: the same for the text as it stands and for the field it is typed in. */
export function textStyle(item: Pick<TextItem, 'scale' | 'color'>) {
  return {
    color: paint(item.color),
    fontSize: TEXT_SIZES[item.scale],
    lineHeight: LINE_HEIGHT,
  };
}

function TextView({
  item,
  state,
  hidden,
  onMeasure,
}: {
  item: TextItem;
  state: Record<string, unknown>;
  hidden: boolean;
  onMeasure(id: string, height: number): void;
}) {
  const element = useRef<HTMLDivElement>(null);
  // How high text is depends on how it breaks at its width, which only the
  // page knows. The board keeps the height, for its frame and its picture.
  useLayoutEffect(() => {
    const height = element.current?.offsetHeight ?? 0;
    if (height > 0 && Math.abs(height - item.height) >= 1) onMeasure(item.id, height);
  });
  return (
    <div
      ref={element}
      className="wb-item wb-text"
      {...state}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        ...textStyle(item),
        visibility: hidden ? 'hidden' : undefined,
      }}
    >
      {item.text}
    </div>
  );
}
