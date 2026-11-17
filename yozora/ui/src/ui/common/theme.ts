import { activeSpace } from '@model/selectors';
import { type GradientSpec, type ResolvedTheme, renderGradient, resolveTheme } from '@model/theme';
import { DEFAULT_THEME } from '@model/types';
import { useLayoutEffect, useMemo } from 'react';
import { bridge } from './bridge';
import { useBrowser } from './state';

/** The current space's theme, resolved to concrete colours for this window. */
export function useResolvedTheme(): ResolvedTheme {
  const theme = useBrowser((state) => activeSpace(state, bridge.windowId)?.theme ?? DEFAULT_THEME);
  const systemDark = useBrowser((state) => state.system.dark);
  const accent = useBrowser((state) => state.system.accentColor);

  return useMemo(
    () => resolveTheme(theme, { systemDark, translucent: bridge.platform === 'darwin', accent }),
    [theme, systemDark, accent],
  );
}

/**
 * Publishes the theme as CSS variables on the document. Everything else in the
 * UI derives its colours from these three in `tokens.css`.
 */
export function useThemeVariables(theme: ResolvedTheme): void {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    style.colorScheme = theme.scheme;
    style.setProperty('--yz-text', theme.text);
    style.setProperty('--yz-primary', theme.primary);
  }, [theme]);
}

// The gradient has no fine detail, so a tiny image stretched over the window
// is indistinguishable from a full-size one and costs nothing to produce.
const GRADIENT_WIDTH = 96;
const GRADIENT_HEIGHT = 60;
const gradientCache = new Map<string, string>();

/** A data URL of the gradient, for use as a CSS background image. */
export function gradientImage(spec: GradientSpec): string {
  const key = JSON.stringify(spec);
  const cached = gradientCache.get(key);
  if (cached) return cached;

  const url = toDataUrl(
    GRADIENT_WIDTH,
    GRADIENT_HEIGHT,
    renderGradient(spec, GRADIENT_WIDTH, GRADIENT_HEIGHT),
  );
  if (gradientCache.size > 24) gradientCache.clear();
  gradientCache.set(key, url);
  return url;
}

const GRAIN_SIZE = 155;
let grainCache: string | null = null;

/** A tileable film-grain texture. The same every time, so it never shimmers. */
export function grainImage(): string {
  if (grainCache) return grainCache;
  const pixels = new Uint8ClampedArray(GRAIN_SIZE * GRAIN_SIZE * 4);
  // A small deterministic generator (mulberry32) in place of Math.random.
  let seed = 0x9e3779b9;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const value = random() < 0.5 ? 0 : 255;
    pixels[offset] = value;
    pixels[offset + 1] = value;
    pixels[offset + 2] = value;
    pixels[offset + 3] = random() * 46;
  }
  grainCache = toDataUrl(GRAIN_SIZE, GRAIN_SIZE, pixels);
  return grainCache;
}

function toDataUrl(width: number, height: number, pixels: Uint8ClampedArray): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const image = context.createImageData(width, height);
  image.data.set(pixels);
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
