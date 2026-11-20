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
  it('keeps a valid theme', () => {
    const theme = { colors: ['#2563eb', '#2dd4bf'], opacity: 0.6, grain: 0.2 };
    expect(sanitizeTheme(theme)).toEqual(theme);
    expect(sanitizeTheme({ colors: [], opacity: 0.5, grain: 0 })).toEqual(DEFAULT_THEME);
  });

  it('limits a theme to three valid colours and clamps its values', () => {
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

  it('rejects anything that is not a theme', () => {
    expect(sanitizeTheme(null)).toBeNull();
    expect(sanitizeTheme('dusk')).toBeNull();
    expect(sanitizeTheme({ opacity: 1 })).toBeNull();
  });
});

describe('applySpaceChanges', () => {
  it('renames and changes the icon and theme', () => {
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

  it('leaves fields alone that are missing or empty', () => {
    const changed = space();
    applySpaceChanges(changed, { name: '   ', icon: '' });
    expect(changed).toEqual(space());
    applySpaceChanges(changed, { theme: 'nonsense' as never });
    expect(changed.theme).toEqual(DEFAULT_THEME);
  });
});
