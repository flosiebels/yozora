import { THEME_OPACITY } from './theme';
import type { Space, SpaceTheme } from './types';

/** The most colours a space's theme has. */
export const MAX_THEME_COLORS = 3;

const HEX = /^#[0-9a-f]{6}$/i;
const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A theme as it may be kept: at most three colours, each a `#rrggbb`, and an
 * intensity and a grain within their ranges. Whatever asks for a theme (the
 * editor, a file read back from disk) is held to this. `null` for something
 * that is not a theme at all.
 */
export function sanitizeTheme(theme: unknown): SpaceTheme | null {
  if (typeof theme !== 'object' || theme === null) return null;
  const { colors, opacity, grain } = theme as Partial<SpaceTheme>;
  if (!Array.isArray(colors)) return null;
  return {
    colors: colors
      .filter((color): color is string => typeof color === 'string' && HEX.test(color))
      .slice(0, MAX_THEME_COLORS),
    opacity:
      typeof opacity === 'number' && Number.isFinite(opacity)
        ? within(opacity, 0, 1)
        : THEME_OPACITY.default,
    grain: typeof grain === 'number' && Number.isFinite(grain) ? within(grain, 0, 1) : 0,
  };
}

/** What of a space the user changes by hand. */
export type SpaceChanges = Partial<Pick<Space, 'name' | 'icon' | 'theme'>>;

/**
 * Applies the user's changes to a space, in place: a new name (not an empty
 * one), a new icon, a new theme. Anything that is not such a thing is left
 * out, and the space is as it was in that respect.
 */
export function applySpaceChanges(space: Space, changes: SpaceChanges): void {
  if (typeof changes.name === 'string' && changes.name.trim()) space.name = changes.name.trim();
  if (typeof changes.icon === 'string' && changes.icon) space.icon = changes.icon;
  if (changes.theme) {
    const theme = sanitizeTheme(changes.theme);
    if (theme) space.theme = theme;
  }
}
