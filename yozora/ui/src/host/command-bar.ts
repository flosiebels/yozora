import { activeTab } from '@model/selectors';
import type { Store } from '@model/state/store';
import type { CommandBarMode } from '@model/types';
import { displayUrl } from '@model/url';
import { WINDOW_ID } from './ids';

/**
 * Opens the command bar, or closes it when it is asked for in the mode it is
 * already open in: the key that opens it also puts it away.
 */
export function openCommandBar(store: Store, mode: CommandBarMode): void {
  const { state } = store;
  if (state.windows[WINDOW_ID]?.commandBar?.mode === mode) {
    closeCommandBar(store);
    return;
  }
  const current = activeTab(state, WINDOW_ID);
  // Editing needs a tab to edit, and a split one to put a page beside;
  // without one it is simply a new tab.
  const effective = mode !== 'new-tab' && !current ? 'new-tab' : mode;
  const initialText = effective === 'edit-url' && current ? displayUrl(current.url) : '';
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (!window) return;
    window.commandBar = { mode: effective, initialText };
    window.themeEditor = null;
  });
}

export function closeCommandBar(store: Store): void {
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (window) window.commandBar = null;
  });
}
