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

import type {BoardItem, Fill, LineItem, Rect} from './whiteboard.js';
import {
  boundsOfAll,
  CARD_HEIGHT,
  LINE_HEIGHT,
  TEXT_SIZES,
} from './whiteboard.js';

/** The path of a line drawn by hand, moved by a distance: `M x y L x y …`. */
export function strokePath(points: readonly number[], dx = 0, dy = 0): string {
  let path = '';
  for (let index = 0; index + 1 < points.length; index += 2) {
    const x = (points[index] as number) + dx;
    const y = (points[index + 1] as number) + dy;
    path += `${index === 0 ? 'M' : 'L'}${x} ${y}`;
  }
  // A single point is a dot: a line to itself, which a round end makes one.
  return points.length === 2
    ? `${path}L${(points[0] as number) + dx} ${(points[1] as number) + dy}`
    : path;
}

/** The four corners of a diamond in a rectangle, as `x,y x,y …`. */
export function diamondPoints(box: Rect): string {
  const { x, y, width, height } = box;
  return `${x + width / 2},${y} ${x + width},${y + height / 2} ${x + width / 2},${y + height} ${x},${y + height / 2}`;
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
  return `M${wing(0.5)}L${line.x2 + dx} ${line.y2 + dy}L${wing(-0.5)}`;
}

/** The site of an address, as a card shows it: its host, without `www.`. */
function siteOf(address: string): string {
  try {
    return new URL(address).host.replace(/^www\./, '');
  } catch {
    return address;
  }
}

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

/**
 * Breaks text into the lines it takes at a width, as the board breaks it: at
 * spaces, and inside a word that is too long, between two of its letters.
 * `measure` says how wide a piece of text is.
 */
export function wrapLines(
  text: string,
  width: number,
  measure: (part: string) => number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (measure(line + word) <= width || line === '') {
        line += word;
      } else {
        lines.push(line.trimEnd());
        line = word;
      }
      // A word wider than the line is broken where the line ends: as many
      // of its letters as fit, and one at least.
      if (measure(line) > width) {
        let letters = lettersOf(line);
        while (letters.length > 1 && measure(letters.join('')) > width) {
          let head = letters[0] as string;
          let fits = 1;
          while (fits < letters.length - 1 && measure(head + letters[fits]) <= width) {
            head += letters[fits];
            fits += 1;
          }
          lines.push(head);
          letters = letters.slice(fits);
        }
        line = letters.join('');
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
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
  /** Breaks text into the lines it takes at a width and a size of letters. */
  wrap(text: string, width: number, fontSize: number, bold?: boolean): string[];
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

const FONT = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';
/** The text of a sticky note is always dark: the note is a light slip of paper. */
export const NOTE_INK = '#1d1d1f';
export const NOTE_PADDING = 12;
export const NOTE_TEXT_SIZE = 15;

function fillOf(fill: Fill, color: string): string {
  if (fill === 'none') return 'fill="none"';
  return `fill="${color}"${fill === 'tint' ? ` fill-opacity="${TINT}"` : ''}`;
}

function textLines(
  lines: readonly string[],
  x: number,
  y: number,
  fontSize: number,
  color: string,
  weight = 400,
): string {
  const step = Math.round(fontSize * LINE_HEIGHT * 10) / 10;
  const spans = lines
    .map(
      (line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : step}">${xml(line) || ' '}</tspan>`,
    )
    .join('');
  // The first line's letters sit on a line a little below its top.
  const baseline = Math.round((y + fontSize * 1.08) * 10) / 10;
  return `<text x="${x}" y="${baseline}" font-family='${FONT}' font-size="${fontSize}" font-weight="${weight}" fill="${color}" xml:space="preserve">${spans}</text>`;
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
  const { look, images, wrap } = options;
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
      parts.push(
        `<path d="${strokePath(item.points, dx, dy)}" fill="none" stroke="${paint(item.color)}" stroke-width="${item.size}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
      continue;
    }
    if (item.kind === 'line') {
      const stroke = `fill="none" stroke="${paint(item.color)}" stroke-width="${item.size}" stroke-linecap="round" stroke-linejoin="round"`;
      parts.push(
        `<path d="M${item.x1 + dx} ${item.y1 + dy}L${item.x2 + dx} ${item.y2 + dy}" ${stroke}/>`,
      );
      if (item.arrow) parts.push(`<path d="${arrowHead(item, dx, dy)}" ${stroke}/>`);
      continue;
    }
    const x = item.x + dx;
    const y = item.y + dy;
    if (item.kind === 'rect' || item.kind === 'ellipse' || item.kind === 'diamond') {
      const style = `${fillOf(item.fill, paint(item.color))} stroke="${paint(item.color)}" stroke-width="${item.size}" stroke-linejoin="round"`;
      if (item.kind === 'rect') {
        const corner = Math.min(8, item.width / 2, item.height / 2);
        parts.push(
          `<rect x="${x}" y="${y}" width="${item.width}" height="${item.height}" rx="${corner}" ${style}/>`,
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
      continue;
    }
    if (item.kind === 'text') {
      const fontSize = TEXT_SIZES[item.scale];
      parts.push(
        textLines(wrap(item.text, item.width, fontSize), x, y, fontSize, paint(item.color)),
      );
      continue;
    }
    if (item.kind === 'note') {
      parts.push(
        `<rect x="${x}" y="${y}" width="${item.width}" height="${item.height}" rx="4" fill="${paint(item.color)}"/>`,
        textLines(
          wrap(item.text, item.width - NOTE_PADDING * 2, NOTE_TEXT_SIZE),
          x + NOTE_PADDING,
          y + NOTE_PADDING,
          NOTE_TEXT_SIZE,
          NOTE_INK,
        ),
      );
      continue;
    }
    if (item.kind === 'link') {
      const inner = item.width - 28;
      const title = wrap(item.title || item.url, inner, 13, true)[0] ?? '';
      const site = wrap(siteOf(item.url), inner, 12)[0] ?? '';
      parts.push(
        `<rect x="${x}" y="${y}" width="${item.width}" height="${CARD_HEIGHT}" rx="8" fill="${look.card}" stroke="${look.muted}" stroke-opacity="0.35"/>`,
        textLines([title], x + 14, y + 13, 13, look.ink, 600),
        textLines([site], x + 14, y + 35, 12, look.muted),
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
