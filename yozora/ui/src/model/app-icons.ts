/**
 * The icons the app can be given: the same painted disc in other colours.
 *
 * The names are the browser's (`yozora_app_icon_mac.mm`) and the drawings'
 * (`yozora/icon/draw.py`); one picture of them all, side by side in
 * this order, comes with the browser among the files of its own pages
 * (`yozora/icon/make.sh` makes it). The first is the one the app is built
 * with.
 */
export const APP_ICONS = [
  { name: 'sunset', title: 'Sunset' },
  { name: 'vermilion', title: 'Vermilion' },
  { name: 'ember', title: 'Ember' },
  { name: 'aurora', title: 'Aurora' },
  { name: 'violet', title: 'Violet' },
  { name: 'ink', title: 'Ink' },
] as const;

export type AppIconName = (typeof APP_ICONS)[number]['name'];

export const DEFAULT_APP_ICON: AppIconName = 'sunset';

export function isAppIcon(name: unknown): name is AppIconName {
  return APP_ICONS.some((icon) => icon.name === name);
}

/** The one picture that holds all the icons side by side, for a page of the browser's own. */
export const APP_ICONS_PICTURE = 'icons.png';

/**
 * How far along that picture an icon stands, as CSS wants it for a
 * background as wide as all of them: 0% for the first, 100% for the last.
 */
export function appIconPlace(name: AppIconName): string {
  const at = APP_ICONS.findIndex((icon) => icon.name === name);
  return `${(at / (APP_ICONS.length - 1)) * 100}%`;
}
