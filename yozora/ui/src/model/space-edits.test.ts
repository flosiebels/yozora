import { describe, expect, it } from 'vitest';
import { applySpaceChanges, sanitizeTheme } from './space-edits';
import { DEFAULT_PROFILE_ID, DEFAULT_THEME, type Space } from './types';

const space = (): Space => ({
  id: 's_1',
  name: 'Personal',
  icon: '🌙',
  profileId: DEFAULT_PROFILE_ID,
  theme: DEFAULT_THEME,
  pinned: [],
  tabs: [],
  ephemeral: false,
});

describe('sanitizeTheme', () => {
  it('keeps a theme that is one', () => {
    const theme = { colors: ['#2563eb', '#2dd4bf'], opacity: 0.6, grain: 0.2 };
    expect(sanitizeTheme(theme)).toEqual(theme);
    expect(sanitizeTheme({ colors: [], opacity: 0.5, grain: 0 })).toEqual(DEFAULT_THEME);
  });

  it('holds a theme to three colours that are colours, and its amounts to their ranges', () => {
    expect(
      sanitizeTheme({
        colors: ['#111111', 'red', '#222222', 7, '#333333', '#444444'],
        opacity: 4,
        grain: -1,
      }),
    ).toEqual({ colors: ['#111111', '#222222', '#333333'], opacity: 1, grain: 0 });
    expect(sanitizeTheme({ colors: ['#abcdef'] })).toEqual({
      colors: ['#abcdef'],
      opacity: 0.5,
      grain: 0,
    });
  });

  it('is not fooled by what is not a theme', () => {
    expect(sanitizeTheme(null)).toBeNull();
    expect(sanitizeTheme('dusk')).toBeNull();
    expect(sanitizeTheme({ opacity: 1 })).toBeNull();
  });
});

describe('applySpaceChanges', () => {
  it('renames, gives another icon and another theme', () => {
    const changed = space();
    applySpaceChanges(changed, {
      name: '  Work ',
      icon: '🪐',
      theme: { colors: ['#3f9b6c'], opacity: 0.5, grain: 0 },
    });
    expect(changed).toMatchObject({
      name: 'Work',
      icon: '🪐',
      theme: { colors: ['#3f9b6c'], opacity: 0.5, grain: 0 },
    });
  });

  it('leaves alone what was not given, or was given empty', () => {
    const changed = space();
    applySpaceChanges(changed, { name: '   ', icon: '' });
    expect(changed).toEqual(space());
    applySpaceChanges(changed, { theme: 'nonsense' as never });
    expect(changed.theme).toEqual(DEFAULT_THEME);
  });
});
