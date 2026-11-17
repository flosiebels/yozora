import { archivedEntry, dueForArchive, isArchivable, withArchived } from '@model/archive';
import type { Store } from '@model/state/store';
import type { TabId } from '@model/types';
import { WINDOW_ID } from './ids';

/** What the archive needs done with the browser's tabs. */
export interface ArchiveDeeds {
  close(tabIds: TabId[]): void;
  open(url: string): void;
  goToSpace(spaceId: string): void;
  /**
   * Opens an address in a space this window cannot show, one of another
   * profile, by a window that can, and answers whether one did. `null` if
   * the space is this window's to show, and nothing was done.
   */
  elsewhere?(spaceId: string, url: string): Promise<boolean> | null;
}

/** How often the tabs are looked over for ones that have been left alone. */
const SWEEP_MS = 5 * 60_000;

/**
 * Closes tabs that have been left alone, and keeps them to reopen from.
 *
 * A tab that has not been looked at for the time set in the settings is
 * closed for the user, and what it showed goes on a list, the archive: the
 * address, the title, the space it was in. Nothing of the page is kept;
 * reopening loads it again. The list is part of what Yozora keeps between
 * runs (`kept.ts`), so it is there after a restart, and so is the time each
 * tab was last looked at (`tabs.ts` has the browser keep it with the tab):
 * a tab's time does not begin again with every start.
 *
 * The list is kept once for all the browser's profiles, each entry with the
 * profile its tab was of. What was open in a profile is that profile's own:
 * a window shows the entries of its profile, and empties only those.
 */
export class Archive {
  private timer: ReturnType<typeof setInterval> | undefined;
  /** Tabs put on the archive whose closing the browser has not told of yet. */
  private readonly closing = new Set<TabId>();
  /** Entries another profile's window has been asked to open, and has not answered for. */
  private readonly asking = new Set<string>();

  constructor(
    private readonly store: Store,
    private readonly deeds: ArchiveDeeds,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Looks the tabs over now, and from now on every few minutes. */
  start(): void {
    this.sweep();
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => this.sweep(), SWEEP_MS);
    this.store.subscribe(() => this.reopened());
  }

  /**
   * Takes off the list a tab that is open again: the browser keeps the tabs
   * it closes for a while, these among them, and ⇧⌘T brings back the very
   * tab. It would otherwise be both open and in the archive.
   */
  private reopened(): void {
    const { archived, tabs } = this.store.state;
    for (const id of this.closing) {
      if (!tabs[id]) this.closing.delete(id);
    }
    const back = archived.filter((entry) => tabs[entry.id] && !this.closing.has(entry.id));
    if (back.length === 0) return;
    const ids = new Set(back.map((entry) => entry.id));
    this.store.update((draft) => {
      draft.archived = draft.archived.filter((entry) => !ids.has(entry.id));
    });
  }

  /** Closes the tabs that are due, each onto the archive. */
  sweep(): TabId[] {
    const due = dueForArchive(this.store.state, WINDOW_ID, this.now());
    if (due.length > 0) this.put(due);
    return due;
  }

  /**
   * Closes one tab onto the archive, whether or not it is due: what happens
   * by itself to a tab left alone, asked for by hand. A tab that could not
   * be brought back by its address is left as it is.
   */
  archive(tabId: TabId): void {
    const { state } = this.store;
    const tab = state.tabs[tabId];
    if (tab?.placement === 'tab' && isArchivable(state, tab)) this.put([tabId]);
  }

  private put(tabIds: TabId[]): void {
    const at = this.now();
    this.store.update((draft) => {
      for (const tabId of tabIds) {
        const tab = draft.tabs[tabId];
        if (!tab) continue;
        this.closing.add(tabId);
        draft.archived = withArchived(draft.archived, archivedEntry(tab, at));
      }
    });
    this.deeds.close(tabIds);
  }

  /**
   * Opens an archived tab again and takes it off the list. It opens in the
   * space it was closed in if this window can go there, and where the
   * window is otherwise.
   */
  restore(id: string): void {
    const entry = this.store.state.archived.find((one) => one.id === id);
    if (!entry) return;
    // A new tab goes to the space the window is on: so the window goes to
    // the tab's space first. A private window stays where it is.
    const { state } = this.store;
    const space = entry.spaceId ? state.spaces[entry.spaceId] : undefined;
    if (space && !space.ephemeral && state.windows[WINDOW_ID]?.kind === 'normal') {
      // Pressed again before the answer to the first press: asked for
      // once, or the page would open twice over there.
      if (this.asking.has(id)) return;
      const asked = this.deeds.elsewhere?.(space.id, entry.url);
      if (asked) {
        this.asking.add(id);
        // Off the list only once a window has opened it: with none, the
        // entry is all there is of the tab.
        void asked.then((shown) => {
          this.asking.delete(id);
          if (shown) this.remove(id);
        });
        return;
      }
      this.deeds.goToSpace(space.id);
    }
    this.remove(id);
    this.deeds.open(entry.url);
  }

  remove(id: string): void {
    if (!this.store.state.archived.some((one) => one.id === id)) return;
    this.store.update((draft) => {
      draft.archived = draft.archived.filter((one) => one.id !== id);
    });
  }

  /** Empties the archive of this window's profile. What other profiles closed is theirs. */
  clear(): void {
    const { state } = this.store;
    const own = state.windows[WINDOW_ID]?.profileId;
    if (!state.archived.some((entry) => entry.profileId === own)) return;
    this.store.update((draft) => {
      draft.archived = draft.archived.filter((entry) => entry.profileId !== own);
    });
  }
}
