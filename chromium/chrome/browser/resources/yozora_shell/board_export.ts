// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import type {BoardItem} from './whiteboard.js';
import type {SvgLook} from './whiteboard_svg.js';
import {boardSvg, wrapLines} from './whiteboard_svg.js';

/**
 * A board, or a part of it, as a file or on the clipboard.
 *
 * The picture is worked out by `boardSvg`. What that needs of a page is done
 * here: reading the board's pictures, which are files the browser serves,
 * and measuring text, which only something that can draw letters can do.
 */

const FONT = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';

let ruler: CanvasRenderingContext2D | null = null;

/** Breaks text into the lines it takes at a width, as the board breaks it: see `wrapLines`. */
export function wrapText(text: string, width: number, fontSize: number, bold = false): string[] {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return text.split('\n');
  ruler.font = `${bold ? 600 : 400} ${fontSize}px ${FONT}`;
  return wrapLines(text, width, (part) => ruler?.measureText(part).width ?? 0);
}

/** A picture the browser serves, as a `data:` address that a file can hold. */
async function pictureData(address: string, longest = Infinity): Promise<string | null> {
  const image = new Image();
  image.src = address;
  try {
    await image.decode();
  } catch {
    return null;
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

/**
 * The colours the board has on this page, for a picture of it to have them
 * too. Read from things as they are drawn, so that they are plain colours
 * whatever the theme makes them from.
 */
export function lookOf(board: HTMLElement): SvgLook {
  const drawn = (className: string, property: 'backgroundColor' | 'color') => {
    const probe = document.createElement('div');
    probe.className = className;
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    board.append(probe);
    const value = getComputedStyle(probe)[property];
    probe.remove();
    return value;
  };
  // As a canvas says a colour: `#rrggbb`, or `rgba(…)` for one that is seen
  // through, which every program that reads a picture understands.
  const pencil = document.createElement('canvas').getContext('2d');
  const plain = (value: string) => {
    if (!pencil) return value;
    pencil.fillStyle = '#000000';
    pencil.fillStyle = value;
    return pencil.fillStyle;
  };
  const style = getComputedStyle(board);
  return {
    ink: plain(style.color),
    page: plain(style.backgroundColor),
    card: plain(drawn('wb-card', 'backgroundColor')),
    muted: plain(drawn('wb-card-site', 'color')),
  };
}

export interface Picture {
  svg: string;
  width: number;
  height: number;
}

/**
 * The picture of some items of a board; `null` when there is nothing to draw.
 * `longest` limits the longer side of embedded captures, in pixels: thumbnails
 * do not need them in full size.
 */
export async function pictureOf(
  boardId: string,
  items: readonly BoardItem[],
  look: SvgLook,
  longest?: number,
): Promise<Picture | null> {
  const images: Record<string, string> = {};
  for (const item of items) {
    if (item.kind !== 'capture' || images[item.image]) continue;
    const data = await pictureData(`whiteboard-image/${boardId}/${item.image}`, longest);
    if (data) images[item.image] = data;
  }
  return boardSvg(items, { look, images, wrap: wrapText });
}

/** The picture drawn as a PNG, twice as fine as the board so that it is sharp. */
export async function pngOf(picture: Picture): Promise<Blob | null> {
  const image = new Image();
  try {
    // Putting the picture into an address fails for text that is not whole,
    // and that is a picture that could not be made like any other.
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture.svg)}`;
    await image.decode();
  } catch {
    return null;
  }
  // No larger than a canvas can be: a very large board comes out less fine.
  const scale = Math.min(2, 8000 / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}

/** A name a file can have, from a board's name. */
export function fileName(name: string, ending: string): string {
  const plain = name
    .replace(/[/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${plain || 'Whiteboard'}.${ending}`;
}

/** Hands a file to the browser to save, as a link with a download does. */
export function save(blob: Blob, name: string): void {
  const address = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 30_000);
}
