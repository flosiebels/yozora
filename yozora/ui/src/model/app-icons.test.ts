import { describe, expect, it } from 'vitest';
import { APP_ICONS, appIconPlace, DEFAULT_APP_ICON, isAppIcon } from './app-icons';

describe('the icons the app can be given', () => {
  it('has the one the app is built with first', () => {
    expect(APP_ICONS[0].name).toBe(DEFAULT_APP_ICON);
  });

  it('knows its own names and no others', () => {
    expect(isAppIcon('aurora')).toBe(true);
    expect(isAppIcon('moon')).toBe(false);
    expect(isAppIcon('')).toBe(false);
    expect(isAppIcon(undefined)).toBe(false);
    expect(isAppIcon('../aurora')).toBe(false);
  });

  it('says where each stands in the picture of them all', () => {
    expect(appIconPlace('sunset')).toBe('0%');
    expect(appIconPlace('vermilion')).toBe('20%');
    expect(appIconPlace('ink')).toBe('100%');
    expect(new Set(APP_ICONS.map((icon) => icon.name)).size).toBe(APP_ICONS.length);
  });
});
