import type { Store } from '@model/state/store';
import { type ExtensionButton, type PanelGone, UBLOCK_ORIGIN_ID } from '@model/types';
import { WINDOW_ID } from './ids';

/** What following the buttons of extensions needs of the browser. */
export interface ExtensionButtonDeeds {
  /** The buttons as they are for the tab in front. */
  read(): Promise<ExtensionButton[]>;
  /** Hears that an extension was added or taken away, or changed its button. */
  onChanged(listener: () => void): void;
  /** Hears which extension's panel is open now; none, with an empty id, and why. */
  onPanelChanged(listener: (id: string, gone: PanelGone) => void): void;
}

/** A button's picture is a PNG the browser drew; nothing else is shown as one. */
const PICTURE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
/** An extension names itself, and can call itself anything. */
const MAX_TITLE = 200;
/** More buttons than the sidebar has room to be useful with. */
const MAX_BUTTONS = 40;

/** An extension's id is thirty-two letters from a to p. */
const ID = /^[a-p]{32}$/;
/** More pinned extensions than anyone has; what was kept can hold anything. */
const MAX_PINNED = 100;

/** The ids of pinned extensions, with everything that is not one left out. */
export function readPinnedExtensions(given: unknown): string[] {
  if (!Array.isArray(given)) return [];
  const ids = given.filter((id): id is string => typeof id === 'string' && ID.test(id));
  return [...new Set(ids)].slice(0, MAX_PINNED);
}

/** The browser's buttons, as the interface shows them. */
export function readExtensionButtons(given: readonly ExtensionButton[]): ExtensionButton[] {
  const buttons: ExtensionButton[] = [];
  const seen = new Set<string>();
  for (const one of given) {
    if (typeof one?.id !== 'string' || !ID.test(one.id) || seen.has(one.id)) continue;
    seen.add(one.id);
    const title = typeof one.title === 'string' ? one.title.replace(/\s+/g, ' ').trim() : '';
    buttons.push({
      id: one.id,
      title: title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title,
      icon: typeof one.icon === 'string' && PICTURE.test(one.icon) ? one.icon : '',
      enabled: one.enabled !== false,
      hasPanel: one.hasPanel === true,
      open: one.open === true,
    });
  }
  // uBlock Origin comes with Yozora: it is first, the others as the browser has them.
  const own = buttons.findIndex((button) => button.id === UBLOCK_ORIGIN_ID);
  if (own > 0) buttons.unshift(...buttons.splice(own, 1));
  return buttons.slice(0, MAX_BUTTONS);
}

/**
 * Keeps the window's row of extension buttons: the buttons Chromium's
 * toolbar would show, which a Yozora window does not have. The browser says
 * what each looks like for the tab in front (an extension can draw its
 * button differently for every tab, and write a count over it), and says
 * when to ask again. A button is the browser's to draw: its picture arrives
 * finished, badge and all.
 *
 * With no tab in front the buttons are the same as with one. The browser
 * always has a tab in front, also when the window shows none (a space with
 * no tab in front leaves the browser's on a tab of another space, out of
 * sight): the buttons are then about that page, and so is a press.
 *
 * Which extension's panel is open the browser says by itself, at once and
 * as often as it changes: the sidebar goes by it (the button is shown held,
 * a sidebar that slides away stays), and it must not wait for the buttons
 * to be drawn again.
 */
export function followExtensionButtons(store: Store, deeds: ExtensionButtonDeeds): void {
  // The extension whose panel is open, as last heard, and how often that
  // was heard.
  let open = '';
  let heard = 0;
  // Only the answer to the latest question counts.
  let asked = 0;
  const refresh = async () => {
    asked += 1;
    const mine = asked;
    const given = await deeds.read().catch(() => [] as ExtensionButton[]);
    // Asked again since: that answer is the one shown.
    if (mine !== asked) return;
    const buttons = readExtensionButtons(given);
    if (heard === 0) {
      // Nothing heard yet: a panel that was open before the shell began to
      // listen is known from the buttons alone.
      open = buttons.find((button) => button.open)?.id ?? '';
    } else {
      // Every panel that opens or goes is told by itself, and with a
      // panel's going why it went. An answer says nothing of why, and may
      // be from before what was heard last or ahead of what is still on
      // its way: what was heard is what holds.
      for (const button of buttons) button.open = button.id === open;
    }
    const now = store.state.windows[WINDOW_ID]?.extensionButtons;
    if (!now || JSON.stringify(now) === JSON.stringify(buttons)) return;
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.extensionButtons = buttons;
    });
  };

  deeds.onPanelChanged((id, gone) => {
    heard += 1;
    open = typeof id === 'string' && ID.test(id) ? id : '';
    const now = store.state.windows[WINDOW_ID]?.extensionButtons;
    // Nothing to change is the usual case for a button that is not there.
    if (!now?.some((button) => button.open !== (button.id === open))) return;
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (!window) return;
      // Why it went is told with its going, in one: what goes by the one
      // goes by the other.
      if (!open)
        window.extensionPanelGone = gone === 'button' || gone === 'window' ? gone : 'other';
      for (const button of window.extensionButtons) button.open = button.id === open;
    });
  });

  // Another tab in front, or the one in front gone somewhere else: the
  // buttons are about that page.
  let known = '';
  store.subscribe((state) => {
    const tab = state.tabs[state.windows[WINDOW_ID]?.activeTabId ?? ''];
    const key = `${tab?.id ?? ''} ${tab?.url ?? ''}`;
    if (key === known) return;
    known = key;
    void refresh();
  });
  deeds.onChanged(() => void refresh());
  void refresh();
}
