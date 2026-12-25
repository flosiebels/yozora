// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * A whiteboard as a picture: what Export writes to a file, and what Copy
 * puts on the clipboard.
 *
 * The picture is built as SVG, which says a drawing in words: every item of
 * the board becomes the same shape it is on screen. A PNG is that SVG drawn
 * onto a canvas by the page. The shapes that take reckoning (a line drawn by
 * hand, a diamond, an arrowhead) are worked out here once, for the screen
 * and for the picture alike, so that the two cannot drift apart.
 */

import type {BoardItem, Fill, LineItem, NoteItem, Rect, ShapeItem} from './whiteboard.js';
import {
  boundsOfAll,
  CARD_HEIGHT,
  fine,
  fontOf,
  isShape,
  LINE_HEIGHT,
  NOTE_PADDING,
  siteOf,
} from './whiteboard.js';
import {strokePath} from './whiteboard_ink.js';

/** The corner radius of a rectangle. */
const cornerOf = ({ width, height }: Rect) => Math.min(8, width / 2, height / 2);

/** The outline of a shape with the given bounds, as a path. */
export function shapePath(kind: ShapeItem['kind'], box: Rect): string {
  const { x, y, width, height } = box;
  const [right, bottom] = [fine(x + width), fine(y + height)];
  if (kind === 'ellipse') {
    const [a, b, middle] = [fine(width / 2), fine(height / 2), fine(y + height / 2)];
    return `M${fine(x)} ${middle}A${a} ${b} 0 1 1 ${right} ${middle}A${a} ${b} 0 1 1 ${fine(x)} ${middle}Z`;
  }
  if (kind === 'diamond') return `M${diamondPoints(box).replaceAll(' ', 'L').replaceAll(',', ' ')}Z`;
  const corner = fine(cornerOf(box));
  const turn = (toX: number, toY: number) => `A${corner} ${corner} 0 0 1 ${fine(toX)} ${fine(toY)}`;
  return `M${fine(x + corner)} ${fine(y)}H${fine(right - corner)}${turn(right, y + corner)}` +
    `V${fine(bottom - corner)}${turn(right - corner, bottom)}H${fine(x + corner)}${turn(x, bottom - corner)}` +
    `V${fine(y + corner)}${turn(x + corner, y)}Z`;
}

/** The four corners of a diamond in a rectangle, as `x,y x,y …`. */
export function diamondPoints(box: Rect): string {
  const { x, y, width, height } = box;
  const [middleX, middleY] = [fine(x + width / 2), fine(y + height / 2)];
  return `${middleX},${fine(y)} ${fine(x + width)},${middleY} ${middleX},${fine(y + height)} ${fine(x)},${middleY}`;
}

/**
 * The head of an arrow at the end of a line: two short strokes back from the
 * point, as a path. Larger for a thicker line, and never longer than the
 * line itself.
 */
export function arrowHead(
  line: Pick<LineItem, 'x1' | 'y1' | 'x2' | 'y2' | 'size'>,
  dx = 0,
  dy = 0,
): string {
  const length = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
  if (length < 1) return '';
  const reach = Math.min(10 + line.size * 3, length * 0.6);
  const angle = Math.atan2(line.y2 - line.y1, line.x2 - line.x1);
  const wing = (turn: number) => {
    const x = line.x2 + dx - reach * Math.cos(angle + turn);
    const y = line.y2 + dy - reach * Math.sin(angle + turn);
    return `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
  };
  return `M${wing(0.5)}L${fine(line.x2 + dx)} ${fine(line.y2 + dy)}L${wing(-0.5)}`;
}

/** A straight line as a path, moved by a distance. */
export const linePath = ({ x1, y1, x2, y2 }: Pick<LineItem, 'x1' | 'y1' | 'x2' | 'y2'>, dx = 0, dy = 0): string =>
  `M${fine(x1 + dx)} ${fine(y1 + dy)}L${fine(x2 + dx)} ${fine(y2 + dy)}`;

const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

/**
 * Text as the pieces a line may end between: each letter as it is read,
 * whole. A face with its skin colour, a flag, a letter with its accents are
 * several numbers and one letter, and half of one is nothing a picture can
 * hold.
 */
export function lettersOf(text: string): string[] {
  return segmenter
    ? Array.from(segmenter.segment(text), (piece) => piece.segment)
    : Array.from(text);
}

/** How strongly a light fill shows its colour. */
export const TINT = 0.18;

/** The colours of a picture that the page's theme decides. */
export interface SvgLook {
  /** What `ink` is: the text colour of the board. */
  ink: string;
  /** The board's own ground. */
  page: string;
  /** The ground of a page's card. */
  card: string;
  /** The colour of a card's second line. */
  muted: string;
}

export interface SvgOptions {
  look: SvgLook;
  /** The pictures on the board, by file name, each as a `data:` address. */
  images: Readonly<Record<string, string>>;
  /** Splits each paragraph of a text into lines of at most `width`. */
  wrap(text: string, width: number, fontSize: number, bold?: boolean): string[][];
  /** The rectangle in which a shape's text is laid out. */
  room(item: ShapeItem): Rect;
  /** Room left around what is drawn. */
  padding?: number;
  /** Whether the board's ground is painted, or left see-through. */
  background?: boolean;
}

/**
 * What XML has no way to hold, not even by another name: the control
 * characters other than tab and the ends of a line, half of a pair of
 * surrogates, and the two that are no characters at all. One of them in a
 * file and no program reads the file, so text is written without them.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters to be left out.
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu;

const xml = (text: string) =>
  text
    .replace(NOT_XML, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** The same fonts as in common.css, so that every script looks as it does on the board. */
const FONT = 'system-ui, sans-serif, "Apple Color Emoji"';
const DARK = '#1d1d1f';

/**
 * The text colour of a note or a shape; `plain` for a shape without a solid
 * fill. All board colours are light and need dark text, except for ink, on
 * which the text has the colour of the page.
 */
export const letteringIn = (item: NoteItem | ShapeItem, page: string, plain: string): string =>
  isShape(item) && item.fill !== 'solid' ? plain : item.color === 'ink' ? page : DARK;

function fillOf(fill: Fill, color: string): string {
  if (fill === 'none') return 'fill="none"';
  return `fill="${color}"${fill === 'tint' ? ` fill-opacity="${TINT}"` : ''}`;
}

/** Matches a right-to-left paragraph, which is one that begins with a letter of such a script. */
const FROM_RIGHT =
  /^[^\p{L}\u200E\u200F]*[\u200F\p{Script=Hebr}\p{Script=Arab}\p{Script=Syrc}\p{Script=Thaa}\p{Script=Nkoo}\p{Script=Adlm}]/u;

/** The SVG elements for paragraphs in a column that starts at `left` and is `width` wide. */
function textLines(
  paragraphs: readonly (readonly string[])[],
  left: number,
  width: number,
  y: number,
  fontSize: number,
  color: string,
  weight = 400,
  anchor: 'start' | 'middle' = 'start',
): string {
  const step = Math.round(fontSize * LINE_HEIGHT * 10) / 10;
  // Combine consecutive paragraphs with the same direction into one element.
  const texts: { right: boolean; above: number; lines: string[] }[] = [];
  let count = 0;
  for (const lines of paragraphs) {
    const right = FROM_RIGHT.test(lines.join(''));
    const last = texts.at(-1);
    if (last?.right === right) last.lines.push(...lines);
    else texts.push({ right, above: count, lines: [...lines] });
    count += lines.length;
  }
  return texts
    .map(({ right, above, lines }) => {
      const x = fine(anchor === 'middle' ? left + width / 2 : right ? left + width : left);
      const spans = lines
        .map(
          (line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : step}">${xml(line) || ' '}</tspan>`,
        )
        .join('');
      // The first line's letters sit on a line a little below its top.
      const baseline = Math.round((y + above * step + fontSize * 1.08) * 10) / 10;
      return `<text x="${x}" y="${baseline}" font-family='${FONT}' font-size="${fontSize}" font-weight="${weight}" fill="${color}"${anchor === 'middle' ? ' text-anchor="middle"' : ''}${right ? ' direction="rtl"' : ''} xml:space="preserve">${spans}</text>`;
    })
    .join('');
}

/**
 * Items as an SVG picture, just large enough for them and a margin. `null`
 * when there is nothing to draw.
 */
export function boardSvg(
  items: readonly BoardItem[],
  options: SvgOptions,
): { svg: string; width: number; height: number } | null {
  const box = boundsOfAll(items);
  if (!box) return null;
  const { look, images, wrap, room: roomOf } = options;
  const padding = options.padding ?? 32;
  const dx = padding - box.x;
  const dy = padding - box.y;
  const width = Math.ceil(box.width + padding * 2);
  const height = Math.ceil(box.height + padding * 2);
  const paint = (color: string) => (color === 'ink' ? look.ink : color);

  const parts: string[] = [];
  if (options.background !== false) {
    parts.push(`<rect width="${width}" height="${height}" fill="${look.page}"/>`);
  }
  for (const item of items) {
    if (item.kind === 'stroke') {
      const { path, filled } = strokePath(item, dx, dy);
      parts.push(
        filled
          ? `<path d="${path}" fill="${paint(item.color)}"/>`
          : `<path d="${path}" fill="none" stroke="${paint(item.color)}" stroke-width="${item.size}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
      continue;
    }
    if (item.kind === 'line') {
      const stroke = `fill="none" stroke="${paint(item.color)}" stroke-width="${item.size}" stroke-linecap="round" stroke-linejoin="round"`;
      parts.push(
        `<path d="${linePath(item, dx, dy)}" ${stroke}/>`,
      );
      if (item.arrow) parts.push(`<path d="${arrowHead(item, dx, dy)}" ${stroke}/>`);
      continue;
    }
    const x = fine(item.x + dx);
    const y = fine(item.y + dy);
    if (isShape(item)) {
      const style = `${fillOf(item.fill, paint(item.color))} stroke="${paint(item.color)}" stroke-width="${item.size}" stroke-linejoin="round"`;
      if (item.kind === 'rect') {
        parts.push(
          `<rect x="${x}" y="${y}" width="${item.width}" height="${item.height}" rx="${cornerOf(item)}" ${style}/>`,
        );
      } else if (item.kind === 'ellipse') {
        parts.push(
          `<ellipse cx="${x + item.width / 2}" cy="${y + item.height / 2}" rx="${item.width / 2}" ry="${item.height / 2}" ${style}/>`,
        );
      } else {
        parts.push(
          `<polygon points="${diamondPoints({ x, y, width: item.width, height: item.height })}" ${style}/>`,
        );
      }
      if (item.text) {
        const room = roomOf(item);
        const fontSize = fontOf(item);
        const lines = wrap(item.text, room.width, fontSize);
        const top = room.y + dy + (room.height - lines.flat().length * fontSize * LINE_HEIGHT) / 2;
        const color = letteringIn(item, look.page, look.ink);
        parts.push(textLines(lines, room.x + dx, room.width, top, fontSize, color, 400, 'middle'));
      }
      continue;
    }
    if (item.kind === 'text') {
      const fontSize = fontOf(item);
      parts.push(
        textLines(wrap(item.text, item.hug ?? item.width, fontSize), x, item.width, y, fontSize, paint(item.color)),
      );
      continue;
    }
    if (item.kind === 'note') {
      parts.push(
        `<rect x="${x}" y="${y}" width="${item.width}" height="${item.height}" rx="4" fill="${paint(item.color)}"/>`,
        textLines(
          wrap(item.text, item.width - NOTE_PADDING * 2, fontOf(item)),
          x + NOTE_PADDING,
          item.width - NOTE_PADDING * 2,
          y + NOTE_PADDING,
          fontOf(item),
          letteringIn(item, look.page, look.ink),
        ),
      );
      continue;
    }
    if (item.kind === 'link') {
      const inner = item.width - 28;
      // Only show the first line, with an ellipsis if there is more.
      const start = (words: string, size: number, bold: boolean) => {
        const line = (width: number) => wrap(words, width, size, bold).flat();
        return line(inner).length > 1 ? `${line(inner - size)[0]}…` : words;
      };
      const title = start((item.title || item.url).replace(/\s+/g, ' '), 13, true);
      const site = start(siteOf(item.url), 12, false);
      parts.push(
        `<rect x="${x}" y="${y}" width="${item.width}" height="${CARD_HEIGHT}" rx="8" fill="${look.card}" stroke="${look.muted}" stroke-opacity="0.35"/>`,
        textLines([[title]], x + 14, inner, y + 13, 13, look.ink, 600),
        textLines([[site]], x + 14, inner, y + 35, 12, look.muted),
      );
      continue;
    }
    if (item.kind !== 'capture') continue;
    const picture = images[item.image];
    if (picture) {
      parts.push(
        `<image x="${x}" y="${y}" width="${item.width}" height="${item.height}" preserveAspectRatio="none" href="${xml(picture)}"/>`,
      );
    } else {
      // A picture that could not be read leaves its place, marked.
      parts.push(
        `<rect x="${x}" y="${y}" width="${item.width}" height="${item.height}" fill="none" stroke="${look.muted}" stroke-dasharray="6 6"/>`,
      );
    }
  }
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`,
    width,
    height,
  };
}
