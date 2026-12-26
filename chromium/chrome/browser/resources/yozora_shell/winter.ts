// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The Winter theme's window: a sky with snow falling in it.
 *
 * The sky is painted once. The snow is drawn for every frame, only where it can
 * be seen, and not at all while the window is hidden. It stays clear of words,
 * and stands still for people who ask for less motion.
 */

import type {Rgb} from './color.js';

export type Side = 'light' | 'dark';

/** The size the snow is made for. Larger windows have more of it. */
const WIDTH = 1280;
const HEIGHT = 800;

/** From the top of the sky down to the glow above the horizon. */
export const SKIES: Record<Side, readonly [Rgb, Rgb, Rgb, Rgb]> = {
  light: [[144, 178, 210], [166, 194, 220], [189, 206, 225], [228, 201, 197]],
  dark: [[10, 18, 33], [19, 33, 60], [42, 44, 78], [98, 66, 96]],
};
const SNOW = {
  light: {color: '255,255,255', strength: 1.35},
  dark: {color: '238,244,252', strength: 1},
};
/** By day a fine blue edge keeps the thin arms of the snowflakes visible. */
const EDGE = 'rgba(66,100,142,.2)';

const FLAKES = 240;
const CRYSTALS = 12;
const STARS = 64;
/** However large the window is, no more than this many times as much snow. */
const MOST = 3;
const WIND = 0.35;
/** The least time between two frames, for displays that are faster than 60 Hz. */
const FRAME = 1000 / 70;
/** How long what the snow keeps clear of may move before it is looked at again. */
const LOOK_AGAIN = 500;

/** Where the side branches sit on a snowflake's arm, and how long they are. The
 * first two are for small ones, which would clog up with more. */
const BRANCHES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0.42, 0.36], [0.7, 0.22]],
  [[0.5, 0.42]],
  [[0.3, 0.22], [0.53, 0.32], [0.77, 0.18]],
  [[0.36, 0.24], [0.62, 0.32]],
];

interface Flake {
  x: number;
  y: number;
  /** From 0, far away, to 1. */
  z: number;
  size: number;
  alpha: number;
  fall: number;
  flutter: number;
  pace: number;
  turn: number;
  spin: number;
  shape: number;
}

/** Words that the snow stays clear of, and how far around them it is thinner. */
interface Quiet {
  left: number;
  top: number;
  right: number;
  bottom: number;
  aside: number;
  below: number;
}

const random = Math.random;

/** From 0 to 1 while a value goes from one limit to the other, without a kink. */
export function smooth(from: number, to: number, value: number): number {
  const v = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return v * v * (3 - 2 * v);
}

/** The colour of a sky, `x` and `y` being from 0 to 1 across and down it. */
export function skyAt(side: Side, x: number, y: number): Rgb {
  const [top, high, low, glow] = SKIES[side];
  const a = smooth(-0.1, 0.62, y);
  const b = smooth(0.3, 0.98, y);
  // Strongest right of the middle, and weaker towards the tabs.
  const c = smooth(0.46, 1.1, y) * (0.35 + 0.65 * Math.exp(-(((x - 0.67) / 0.41) ** 2)));
  const channel = (k: 0 | 1 | 2) => {
    const upper = top[k] + (high[k] - top[k]) * a;
    const lower = upper + (low[k] - upper) * b;
    return lower + (glow[k] - lower) * c;
  };
  return [channel(0), channel(1), channel(2)];
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

const skies = new Map<Side, HTMLCanvasElement>();

function paintSky(side: Side): HTMLCanvasElement {
  const known = skies.get(side);
  if (known) return known;
  const [element, context] = canvas(WIDTH, HEIGHT);
  const image = context.createImageData(WIDTH, HEIGHT);
  // Half a shade of noise on every pixel. Without it, so slow a gradient has
  // visible stripes. The colour changes too little to be worked out for each.
  const step = 4;
  const columns = Math.ceil(WIDTH / step);
  let at = 0;
  for (let y = 0; y < HEIGHT; ++y) {
    const row = Array.from({length: columns}, (_, x) => skyAt(side, x * step / WIDTH, y / HEIGHT));
    for (let x = 0; x < WIDTH; ++x) {
      const [red, green, blue] = row[Math.floor(x / step)]!;
      image.data[at++] = red + random() - 0.5;
      image.data[at++] = green + random() - 0.5;
      image.data[at++] = blue + random() - 0.5;
      image.data[at++] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  skies.set(side, element);
  return element;
}

/** A small flake: fluff, without an edge. */
function clump(color: string): HTMLCanvasElement {
  const middle = 20;
  const [element, context] = canvas(middle * 2, middle * 2);
  const dot = (x: number, y: number, radius: number, alpha: number) => {
    const fill = context.createRadialGradient(x, y, 0, x, y, radius);
    fill.addColorStop(0, `rgba(${color},${alpha})`);
    fill.addColorStop(0.3, `rgba(${color},${alpha * 0.86})`);
    fill.addColorStop(1, `rgba(${color},0)`);
    context.fillStyle = fill;
    context.fillRect(0, 0, middle * 2, middle * 2);
  };
  for (let i = 0; i < 9; ++i) {
    const angle = random() * 2 * Math.PI;
    const away = middle * 0.4 * Math.sqrt(random());
    dot(middle + Math.cos(angle) * away, middle + Math.sin(angle) * away,
        middle * (0.3 + random() * 0.2), 0.3);
  }
  dot(middle, middle, middle * 0.62, 0.8);
  return element;
}

/** How large a crystal is drawn before it is made smaller, from its middle. */
const ARM = 11;

function crystal(branches: typeof BRANCHES[number], side: Side, scale: number): HTMLCanvasElement {
  const arm = Math.ceil(ARM * scale);
  const [element, context] = canvas(arm * 2 + 8, arm * 2 + 8);
  context.translate(arm + 4, arm + 4);
  context.lineCap = 'round';
  const lines = new Path2D();
  for (let i = 0; i < 6; ++i) {
    const angle = i * Math.PI / 3;
    const at = (along: number, across: number): [number, number] => [
      (Math.sin(angle) * along + Math.cos(angle) * across) * arm,
      (Math.sin(angle) * across - Math.cos(angle) * along) * arm,
    ];
    lines.moveTo(0, 0);
    lines.lineTo(...at(1, 0));
    for (const [where, long] of branches) {
      lines.moveTo(...at(where + long * 0.5, long * 0.87));
      lines.lineTo(...at(where, 0));
      lines.lineTo(...at(where + long * 0.5, -long * 0.87));
    }
  }
  if (side === 'light') {
    context.strokeStyle = EDGE;
    context.lineWidth = arm * 0.22;
    context.stroke(lines);
  }
  context.strokeStyle = `rgb(${SNOW[side].color})`;
  context.lineWidth = arm * 0.105;
  context.stroke(lines);
  return element;
}

/** Snow in a layer behind the window's controls, until the layer is taken away. */
export class Winter {
  private readonly layer: HTMLElement;
  private readonly side: Side;
  private readonly snow: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly observer = new ResizeObserver(() => this.refresh());
  private readonly clumps: HTMLCanvasElement[];
  private crystalImages: HTMLCanvasElement[] = [];
  private flakes: Flake[] = [];
  private crystals: Flake[] = [];
  private readonly stars = Array.from({length: STARS}, () => (
      {x: random(), y: random() ** 1.4 * 0.55, size: 0.35 + random() * 0.4, turn: random() * 6.3}));
  private quiet: Quiet[] = [];
  private next = random();
  private width = 0;
  private height = 0;
  /** Where across the window the snow shows: all of it, or the sidebar. */
  private from = 0;
  private reach = 0;
  private scale = 0;
  private frame = 0;
  private last = 0;
  private looked = 0;

  constructor(layer: HTMLElement, side: Side) {
    this.layer = layer;
    this.side = side;
    const [sky, context] = canvas(WIDTH, HEIGHT);
    context.drawImage(paintSky(side), 0, 0);
    sky.style.width = sky.style.height = '100%';
    [this.snow, this.context] = canvas(1, 1);
    this.clumps = Array.from({length: 4}, () => clump(SNOW[side].color));
    layer.append(sky, this.snow);
    this.observer.observe(layer);
    this.still.addEventListener('change', this.refresh);
    this.refresh();
  }

  /** To be called when what is in front of the snow may have changed. */
  readonly refresh = () => {
    this.looked = 0;
    if (!this.frame) this.frame = requestAnimationFrame(this.step);
  };

  private readonly step = (now: number) => {
    this.frame = 0;
    // The layer goes away with the sidebar it is in, or for another theme.
    if (!this.layer.isConnected) {
      this.observer.disconnect();
      this.still.removeEventListener('change', this.refresh);
      return;
    }
    const still = this.still.matches;
    if (!still) this.frame = requestAnimationFrame(this.step);
    if (!still && this.looked && now - this.last < FRAME) return;
    if (!this.looked || now - this.looked > LOOK_AGAIN) {
      this.look();
      this.looked = now;
    }
    const passed = still ? 0 : Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.reach) this.draw(still ? 0 : now / 1000, passed);
  };

  /** Finds out how large the window is, and where in it there are words. */
  private look() {
    const box = this.layer.getBoundingClientRect();
    const around = this.layer.parentElement!.parentElement!;
    const sidebar = around.querySelector('.sidebar');
    const empty = around.querySelector('.content-empty');
    const tabs = sidebar?.getBoundingClientRect();
    const start = tabs ? tabs.left - box.left : 0;
    const edge = tabs ? tabs.right - box.left : 0;
    const floating = around.classList.contains('floating-sidebar');

    this.quiet = [];
    const keepClear = (element: Element | null, aside: number, below: number, from?: number) => {
      const area = element?.getBoundingClientRect();
      if (!area?.height) return;
      this.quiet.push({left: area.left - box.left, right: area.right - box.left,
        top: from ?? area.top - box.top, bottom: area.bottom - box.top, aside, below});
    };
    if (sidebar) {
      // Everything down to the last tab in sight.
      const list = sidebar.querySelector('.space-pane[data-active] .tab-list');
      const end = Math.min(list?.lastElementChild?.getBoundingClientRect().bottom ?? 0,
          list?.getBoundingClientRect().bottom ?? 0);
      this.quiet.push({left: start, top: 0, right: edge - 16, bottom: end - box.top, aside: 38, below: 100});
      for (const name of ['.update-card', '.media-bar', '.build-note']) {
        keepClear(sidebar.querySelector(name), 20, 20);
      }
    }
    keepClear(around.querySelector('.little-bar, .bars'), 1, 30, 0);
    keepClear(empty?.firstElementChild ?? null, 60, 28);

    const all = floating || !!empty;
    this.resize(box.width, box.height, all ? 0 : Math.max(0, start - 14),
        Math.min(box.width, all ? box.width : edge && edge + 14));
  }

  private resize(width: number, height: number, from: number, reach: number) {
    const scale = Math.min(2, Math.max(1, devicePixelRatio));
    if (scale !== this.scale) {
      this.crystalImages = BRANCHES.map(branches => crystal(branches, this.side, scale));
    }
    if (width && height && (width !== this.width || height !== this.height)) {
      for (const flake of [...this.flakes, ...this.crystals]) {
        flake.x *= width / this.width;
        flake.y *= height / this.height;
      }
      this.width = width;
      this.height = height;
      this.fill();
    }
    if (from === this.from && reach === this.reach && scale === this.scale &&
        this.snow.height === Math.round(height * scale)) {
      return;
    }
    this.from = from;
    this.reach = reach;
    this.scale = scale;
    this.snow.width = Math.round((reach - from) * scale);
    this.snow.height = Math.round(height * scale);
    this.snow.style.left = from + 'px';
    this.snow.style.width = reach - from + 'px';
    this.snow.style.height = height + 'px';
  }

  /** Has as much snow as goes with the size of the window. */
  private fill() {
    const more = Math.min(MOST, this.width * this.height / (WIDTH * HEIGHT));
    this.flakes.length = Math.min(this.flakes.length, Math.round(FLAKES * more));
    while (this.flakes.length < Math.round(FLAKES * more)) {
      // Many small ones far away and few near, which are larger and faster.
      const z = random() ** 1.8;
      this.flakes.push({x: random() * this.width, y: random() * this.height, z,
        size: 0.8 + z * z * 3.4, alpha: 0.34 + z * 0.5, fall: 14 + z * 38, flutter: 4 + z * 7,
        pace: 0.6 + random() * 0.8, turn: random() * 6.3, spin: 0, shape: Math.floor(random() * 4)});
    }
    const count = Math.max(1, Math.round(CRYSTALS * more));
    if (this.crystals.length === count) return;
    // Spread evenly. A few large ones side by side would look like a mistake.
    const from = [random(), random()] as const;
    this.crystals = Array.from({length: count}, (_, i) => {
      const z = random();
      return {x: (from[0] + i * 0.7548777) % 1 * this.width, y: (from[1] + i * 0.5698403) % 1 * this.height,
        z, size: 5 + z * 5, alpha: 0.92, fall: 22 + z * 16, flutter: 12 + random() * 8,
        pace: 0.5 + random() * 0.5, turn: random() * 6.3,
        spin: (random() < 0.5 ? -1 : 1) * (0.12 + random() * 0.25), shape: (z < 0.5 ? 0 : 2) + i % 2};
    });
  }

  /** How much of a flake shows at a point. The nearest keep out of words altogether. */
  private room(x: number, y: number, hold: number): number {
    let shown = 1;
    for (const {left, top, right, bottom, aside, below} of this.quiet) {
      const across = Math.max(left - x, x - right, 0) / aside;
      const down = Math.max(top - y, y - bottom, 0) / below;
      if (across < 1 && down < 1) shown *= 1 - hold * (1 - smooth(0, 1, Math.hypot(across, down)));
    }
    return shown;
  }

  private move(flake: Flake, time: number, passed: number) {
    // Gusts cross the window, so the snow leans here before it leans there.
    const air = WIND * (24 + 22 * Math.sin(time * 0.23 + flake.x * 0.0016 + flake.y * 0.0009) +
        12 * Math.sin(time * 0.61 - flake.x * 0.0031 + flake.y * 0.0022));
    flake.x += (air * (0.4 + 0.6 * flake.z) + flake.flutter * Math.cos(time * flake.pace + flake.turn)) * passed;
    flake.y += flake.fall * (1 + 0.16 * Math.sin(time * flake.pace * 1.7 + flake.turn)) * passed;
    const margin = flake.size * 2 + 2;
    if (flake.y > this.height + margin) {
      flake.y = -margin;
      this.next = (this.next + 0.618034) % 1;
      flake.x = this.next * this.width;
    }
    if (flake.x > this.width + margin) flake.x -= this.width + margin * 2;
    else if (flake.x < -margin) flake.x += this.width + margin * 2;
  }

  private draw(time: number, passed: number) {
    const {context, scale, from, reach} = this;
    context.setTransform(scale, 0, 0, scale, -from * scale, 0);
    context.clearRect(from, 0, reach - from, this.height);
    if (this.side === 'dark') {
      context.fillStyle = '#c9d8f0';
      for (const star of this.stars) {
        context.globalAlpha = (0.34 + 0.12 * Math.sin(time * 0.5 + star.turn)) * (1 - star.y / 0.6);
        context.beginPath();
        context.arc(star.x * this.width, star.y * this.height, star.size, 0, 2 * Math.PI);
        context.fill();
      }
    }
    for (const flake of this.flakes) {
      this.move(flake, time, passed);
      const radius = flake.size * 1.9;
      if (flake.x - radius > reach || flake.x + radius < from) continue;
      const alpha = Math.min(1, flake.alpha * SNOW[this.side].strength) *
          this.room(flake.x, flake.y, 0.7 + 0.3 * flake.z);
      if (alpha < 0.01) continue;
      context.globalAlpha = alpha;
      context.drawImage(this.clumps[flake.shape]!, flake.x - radius, flake.y - radius, radius * 2, radius * 2);
    }
    for (const flake of this.crystals) {
      this.move(flake, time, passed);
      if (flake.x - flake.size * 2 > reach || flake.x + flake.size * 2 < from) continue;
      const alpha = flake.alpha * this.room(flake.x, flake.y, 1);
      if (alpha < 0.01) continue;
      // They turn slowly and tip as they fall, never so far that they look thin.
      const tip = 0.88 + 0.12 * Math.cos(time * flake.pace * 0.8 + flake.turn);
      const image = this.crystalImages[flake.shape]!;
      const radius = image.width / 2 / scale * flake.size / ARM;
      context.globalAlpha = alpha * (0.4 + 0.6 * tip);
      context.setTransform(scale, 0, 0, scale, (flake.x - from) * scale, flake.y * scale);
      context.rotate(flake.turn);
      context.scale(1, tip);
      context.rotate(time * flake.spin + flake.turn);
      context.drawImage(image, -radius, -radius, radius * 2, radius * 2);
      context.setTransform(scale, 0, 0, scale, -from * scale, 0);
    }
    context.globalAlpha = 1;
  }
}
