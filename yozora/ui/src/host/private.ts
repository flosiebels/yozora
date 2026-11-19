import type { Store } from '@model/state/store';
import { SPACE_ID, WINDOW_ID } from './ids';

/**
 * Makes the window a private one, as the browser says it is.
 *
 * A private window has one space of its own and nothing else: not the spaces,
 * pinned tabs and favorites that are kept, which it neither shows nor writes.
 * The space cannot be renamed, themed or left, and is deliberately dark and
 * uncoloured, so that a private window is unmistakable. What makes the window
 * private in fact (that what is done in it is not kept) is the browser's doing.
 *
 * With one space and nothing kept there is little for a sidebar to hold, so
 * a private window has none. It looks like a little window, with the same
 * bar across its top, and has a row for its tabs above that bar
 * (`ui/shell/PrivateBar.tsx`); a new tab goes to the end of the row.
 */
export function becomePrivate(store: Store): void {
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    const space = draft.spaces[SPACE_ID];
    if (!window || !space) return;
    window.kind = 'private';
    space.name = 'Private';
    space.icon = '🕶️';
    space.ephemeral = true;
    space.theme = { colors: ['#17151c'], opacity: 0.8, grain: 0 };
    const profile = draft.profiles[space.profileId];
    if (profile) {
      profile.name = 'Private';
      profile.ephemeral = true;
    }
  });
}
