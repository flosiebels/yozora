import type { Store } from '@model/state/store';
import type { Settings } from '@model/types';

/** The settings Yozora's settings page switches, each of them one of the browser's own. */
export type SwitchedSetting = keyof Pick<
  Settings,
  'searchSuggestions' | 'confirmToQuit' | 'automaticUpdates'
>;
const SWITCHED: readonly SwitchedSetting[] = [
  'searchSuggestions',
  'confirmToQuit',
  'automaticUpdates',
];

/** What the settings need of the browser. */
export interface SettingDeeds {
  get(setting: SwitchedSetting): Promise<boolean>;
  set(setting: SwitchedSetting, on: boolean): void;
  /** Hears that a setting was switched, here or in the browser's own settings. */
  onChanged(listener: (setting: SwitchedSetting, on: boolean) => void): void;
  /** Whether this browser is the one the system opens links with. */
  isDefaultBrowser(): Promise<boolean>;
  /** Hears that the window has become the one in use again. */
  onWindowActive?(listener: () => void): void;
}

/**
 * Keeps the state's settings true to the browser's.
 *
 * The settings Yozora's own page has a switch for are the browser's own
 * settings: its own settings page shows them too, and a change made there
 * shows here. So they are read from the browser, followed, and written to
 * it, and never kept by the shell. Whether the browser is the default one is
 * the system's to say, and is asked again whenever the window is come back
 * to: it is changed in the system's settings, not here.
 *
 * Returns what switches settings.
 */
export function followSettings(
  store: Store,
  deeds: SettingDeeds,
): (changes: Partial<Record<SwitchedSetting, boolean>>) => void {
  const take = (setting: SwitchedSetting, on: boolean) => {
    if (store.state.settings[setting] === on) return;
    store.update((draft) => {
      draft.settings[setting] = on;
    });
  };
  for (const setting of SWITCHED) {
    void deeds
      .get(setting)
      .then((on) => take(setting, on))
      .catch(() => {});
  }
  deeds.onChanged((setting, on) => {
    if (SWITCHED.includes(setting)) take(setting, on === true);
  });

  const askDefault = () =>
    void deeds
      .isDefaultBrowser()
      .then((isDefault) => {
        if (store.state.system.defaultBrowser === isDefault) return;
        store.update((draft) => {
          draft.system.defaultBrowser = isDefault;
        });
      })
      .catch(() => {});
  askDefault();
  globalThis.addEventListener('focus', askDefault);
  // The window come back to with one of its tabs' pages in use, not the
  // shell: so it is after the system has asked whether to make this the
  // default browser, from the settings page.
  deeds.onWindowActive?.(askDefault);

  return (changes) => {
    for (const setting of SWITCHED) {
      const on = changes?.[setting];
      // The browser says when it is switched; the state follows that.
      if (typeof on === 'boolean') deeds.set(setting, on);
    }
  };
}
