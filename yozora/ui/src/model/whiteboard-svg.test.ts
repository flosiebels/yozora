import { describe, expect, it } from 'vitest';
import type { BoardItem } from './whiteboard';
import {
  arrowHead,
  boardSvg,
  diamondPoints,
  lettersOf,
  strokePath,
  wrapLines,
} from './whiteboard-svg';

const look = { ink: '#111111', page: '#ffffff', card: '#fafafa', muted: '#888888' };
/** Lines of at most twenty letters, as a stand-in for measuring them. */
const wrap = (text: string) => text.split('\n').flatMap((line) => line.match(/.{1,20}/g) ?? ['']);
const picture = (items: BoardItem[], images: Record<string, string> = {}) =>
  boardSvg(items, { look, images, wrap });

describe('the shapes that take reckoning', () => {
  it('draws a line by hand through its points, and a single point as a dot', () => {
    expect(strokePath([1, 2, 3, 4, 5, 6])).toBe('M1 2L3 4L5 6');
    expect(strokePath([1, 2, 3, 4], 10, 20)).toBe('M11 22L13 24');
    expect(strokePath([7, 8])).toBe('M7 8L7 8');
  });

  it('puts the corners of a diamond in the middle of each side', () => {
    expect(diamondPoints({ x: 0, y: 0, width: 100, height: 60 })).toBe('50,0 100,30 50,60 0,30');
  });

  it('gives an arrow a head at its end, and none to a line with no length', () => {
    const head = arrowHead({ x1: 0, y1: 0, x2: 100, y2: 0, size: 4 });
    // Two strokes that meet at the point of the arrow.
    expect(head).toMatch(/^M\S+ \S+L100 0L\S+ \S+$/);
    expect(arrowHead({ x1: 5, y1: 5, x2: 5, y2: 5, size: 4 })).toBe('');
    // Never longer than the line it is on.
    const short = arrowHead({ x1: 0, y1: 0, x2: 10, y2: 0, size: 8 });
    expect(Number(short.slice(1).split(' ')[0])).toBeGreaterThan(3);
  });
});

describe('a board as a picture', () => {
  it('is nothing when there is nothing to draw', () => {
    expect(picture([])).toBeNull();
  });

  it('is just large enough for what is on it, with a margin, on the ground of the board', () => {
    const made = picture([
      {
        id: 'r',
        kind: 'rect',
        x: 1000,
        y: 2000,
        width: 200,
        height: 100,
        color: 'ink',
        size: 4,
        fill: 'none',
      },
    ]);
    expect(made).toMatchObject({ width: 264, height: 164 });
    expect(made?.svg).toContain('<rect width="264" height="164" fill="#ffffff"/>');
    // Moved to the corner of the picture, in the board's ink.
    expect(made?.svg).toContain('<rect x="32" y="32" width="200" height="100"');
    expect(made?.svg).toContain('stroke="#111111"');
  });

  it('draws every kind of thing', () => {
    const made = picture(
      [
        { id: 's', kind: 'stroke', points: [0, 0, 10, 10], color: '#ff6b6b', size: 4 },
        {
          id: 'e',
          kind: 'ellipse',
          x: 0,
          y: 0,
          width: 80,
          height: 40,
          color: '#5aa9ff',
          size: 2,
          fill: 'tint',
        },
        {
          id: 'd',
          kind: 'diamond',
          x: 0,
          y: 0,
          width: 80,
          height: 40,
          color: 'ink',
          size: 2,
          fill: 'solid',
        },
        { id: 'a', kind: 'line', x1: 0, y1: 0, x2: 50, y2: 50, color: 'ink', size: 4, arrow: true },
        {
          id: 't',
          kind: 'text',
          x: 0,
          y: 60,
          width: 200,
          height: 50,
          text: 'two\nlines',
          color: 'ink',
          scale: 'l',
        },
        {
          id: 'n',
          kind: 'note',
          x: 100,
          y: 0,
          width: 200,
          height: 160,
          text: 'a note',
          color: '#f5d547',
        },
        {
          id: 'k',
          kind: 'link',
          x: 0,
          y: 200,
          width: 280,
          url: 'https://www.example.com/',
          title: 'Example',
        },
        {
          id: 'c',
          kind: 'capture',
          x: 0,
          y: 300,
          width: 40,
          height: 30,
          image: 'c.png',
          url: 'https://a.example/',
          title: '',
        },
      ],
      { 'c.png': 'data:image/png;base64,AAAA' },
    )?.svg;
    expect(made).toContain('<ellipse');
    expect(made).toContain('fill-opacity="0.18"');
    expect(made).toContain('<polygon');
    expect(made?.match(/<tspan/g)).toHaveLength(5);
    expect(made).toContain('>two</tspan>');
    expect(made).toContain('fill="#f5d547"');
    expect(made).toContain('>Example</tspan>');
    expect(made).toContain('>example.com</tspan>');
    expect(made).toContain('href="data:image/png;base64,AAAA"');
  });

  it('writes text as text, whatever is in it', () => {
    const made = picture([
      {
        id: 't',
        kind: 'text',
        x: 0,
        y: 0,
        width: 200,
        height: 20,
        text: '<script>"&',
        color: 'ink',
        scale: 'm',
      },
    ])?.svg;
    expect(made).toContain('&lt;script&gt;&quot;&amp;');
    expect(made).not.toContain('<script>');
  });

  it('leaves out of text what a file of XML cannot hold, and keeps the rest', () => {
    const made = picture([
      {
        id: 't',
        kind: 'text',
        x: 0,
        y: 0,
        width: 200,
        height: 20,
        // A null, a bell, a form feed, an escape, half a pair, and the two that are no characters.
        text: 'a\u0000b\u0007c\u000Cd\u001Be\uD83Df\uDE00g\uFFFEh\uFFFF',
        color: 'ink',
        scale: 'm',
      },
      {
        id: 'n',
        kind: 'note',
        x: 0,
        y: 100,
        width: 200,
        height: 160,
        text: 'tab\there 😀 é',
        color: '#f5d547',
      },
    ])?.svg;
    expect(made).toContain('>abcdefgh</tspan>');
    // A tab, a whole pair and a letter with an accent are text like any other.
    expect(made).toContain('>tab\there 😀 é</tspan>');
    // Nothing is left in the file that would keep a program from reading it.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters looked for.
    expect(made).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u);
  });

  it('marks the place of a picture that could not be read', () => {
    const made = picture([
      {
        id: 'c',
        kind: 'capture',
        x: 0,
        y: 0,
        width: 40,
        height: 30,
        image: 'gone.png',
        url: 'https://a.example/',
        title: '',
      },
    ])?.svg;
    expect(made).not.toContain('<image');
    expect(made).toContain('stroke-dasharray');
  });

  it('leaves the ground out when asked to', () => {
    const made = boardSvg(
      [{ id: 's', kind: 'stroke', points: [0, 0, 10, 10], color: 'ink', size: 4 }],
      { look, images: {}, wrap, background: false },
    )?.svg;
    expect(made).not.toContain('fill="#ffffff"');
  });
});

describe('text broken into lines', () => {
  /** Every unit of a text ten wide: what a line holds is then easy to count. */
  const measure = (part: string) => part.length * 10;

  it('is broken at spaces, and a line that ends in one loses it', () => {
    expect(wrapLines('one two three', 80, measure)).toEqual(['one two', 'three']);
    expect(wrapLines('one\ntwo', 200, measure)).toEqual(['one', 'two']);
  });

  it('breaks a word wider than the line where the line ends', () => {
    expect(wrapLines('abcdefghij', 40, measure)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('never breaks in the middle of a letter that is several numbers', () => {
    // Each face is two units, so a line of fifty holds two of them and half
    // of a third: the half goes to the next line with the rest of it.
    const lines = wrapLines('😀😀😀😀😀', 50, measure);
    expect(lines).toEqual(['😀😀', '😀😀', '😀']);
    expect(lines.join('')).toBe('😀😀😀😀😀');
    for (const line of lines) expect(() => encodeURIComponent(line)).not.toThrow();
    // One that is wider than the line by itself is a line by itself.
    expect(wrapLines('😀😀', 10, measure)).toEqual(['😀', '😀']);
  });

  it('takes a letter as it is read: a family, a flag, a letter with its accent', () => {
    expect(lettersOf('a👨‍👩‍👧🇩🇪e\u0301')).toEqual(['a', '👨‍👩‍👧', '🇩🇪', 'e\u0301']);
    expect(lettersOf('')).toEqual([]);
  });
});
