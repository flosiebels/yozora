/**
 * The archive: tabs the browser closed by itself because nobody had looked at
 * them for the time set in the settings. A tab you close yourself is not
 * here; that is what ⇧⌘T is for.
 *
 * It holds where each tab was and what it showed, not the page: reopening one
 * loads it afresh, in the space it came from if that still exists.
 */

import { visibleTabIds } from './selectors';
import type { BrowserState, ProfileId, SpaceId, Tab, TabId, WindowId } from './types';

/**
 * The times a tab can be left alone for before it is closed, in hours, as
 * the settings offer them. 0 is never.
 */
export const ARCHIVE_AFTER_HOURS = [0, 12, 24, 168, 720] as const;

/** The time tabs are closed after, as one of those the settings offer; anything else is never. */
export function readArchiveAfter(value: unknown): number {
  return (ARCHIVE_AFTER_HOURS as readonly unknown[]).includes(value) ? (value as number) : 0;
}

/** How one of those times is said: "12 hours", "7 days". */
export function archiveAfterLabel(hours: number): string {
  if (hours <= 0) return 'Never';
  if (hours < 48) return hours === 24 ? '1 day' : `${hours} hours`;
  return `${hours / 24} days`;
}

export interface ArchivedTab {
  id: string;
  profileId: ProfileId;
  /** The space it was closed in; it may have been deleted since. */
  spaceId: SpaceId | null;
  url: string;
  title: string;
  archivedAt: number;
}

/** Older entries than this fall off the end. */
export const MAX_ARCHIVED = 300;

/**
 * The longest address and title an entry has. The archive is kept in one
 * text with the rest of the sidebar, which the browser stores up to a size:
 * so an entry is small. It has no picture of the page's icon either; the
 * browser has one for the address (`iconOf`).
 */
export const MAX_ARCHIVED_URL = 2000;
const MAX_ARCHIVED_TITLE = 200;

/**
 * What is kept of a tab that is about to be closed for the user. Its id is
 * the tab's own: if the browser opens that very tab again (⇧⌘T), the entry
 * is known to be the same tab, and goes.
 */
export function archivedEntry(tab: Tab, now: number): ArchivedTab {
  return {
    id: tab.id,
    profileId: tab.profileId,
    spaceId: tab.spaceId,
    // A failed load keeps the address that was asked for.
    url: tab.error?.url ?? tab.url,
    title: tab.title.slice(0, MAX_ARCHIVED_TITLE),
    archivedAt: now,
  };
}

/**
 * Whether a tab is worth keeping: a web page of an ordinary profile, at an
 * address short enough to keep whole.
 */
export function isArchivable(state: BrowserState, tab: Tab): boolean {
  if (state.profiles[tab.profileId]?.ephemeral !== false) return false;
  const url = tab.error?.url ?? tab.url;
  return /^https?:/.test(url) && url.length <= MAX_ARCHIVED_URL;
}

/** The list with one more at the front, the same page not twice, and not too long. */
export function withArchived(list: readonly ArchivedTab[], entry: ArchivedTab): ArchivedTab[] {
  const others = list.filter(
    (other) => !(other.url === entry.url && other.profileId === entry.profileId),
  );
  return [entry, ...others].slice(0, MAX_ARCHIVED);
}

/**
 * A list with the entries of another put in among it, newest first: for what
 * two windows archived at the same moment. An entry both have is there once,
 * and so is a page both have.
 */
export function mergeArchived(
  list: readonly ArchivedTab[],
  more: readonly ArchivedTab[],
): ArchivedTab[] {
  const ids = new Set(list.map((entry) => entry.id));
  const all = [...more.filter((entry) => !ids.has(entry.id)), ...list].sort(
    (a, b) => b.archivedAt - a.archivedAt,
  );
  const pages = new Set<string>();
  return all
    .filter((entry) => {
      const page = `${entry.profileId}\n${entry.url}`;
      if (pages.has(page)) return false;
      pages.add(page);
      return true;
    })
    .slice(0, MAX_ARCHIVED);
}

/** One profile's archive, newest first. */
export function archivedFor(state: BrowserState, profileId: ProfileId): ArchivedTab[] {
  return state.archived.filter((entry) => entry.profileId === profileId);
}

/** A list read from disk, with anything that is not an entry left out. */
export function readArchived(value: unknown): ArchivedTab[] {
  if (!Array.isArray(value)) return [];
  const text = (field: unknown): field is string => typeof field === 'string';
  return value
    .flatMap((raw: unknown): ArchivedTab[] => {
      const entry = (raw ?? {}) as Record<string, unknown>;
      const { id, profileId, spaceId, url, title, archivedAt } = entry;
      if (!text(id) || !text(profileId) || !text(url) || !text(title)) return [];
      if (typeof archivedAt !== 'number' || !Number.isFinite(archivedAt)) return [];
      if (!/^https?:/.test(url) || url.length > MAX_ARCHIVED_URL) return [];
      return [
        {
          id,
          profileId,
          spaceId: text(spaceId) ? spaceId : null,
          url,
          title: title.slice(0, MAX_ARCHIVED_TITLE),
          archivedAt,
        },
      ];
    })
    .slice(0, MAX_ARCHIVED);
}

/**
 * The tabs of a window that have been left alone for long enough to be
 * closed and kept in the archive, at the time `now`.
 *
 * Only ordinary tabs: a pinned tab or a favorite is kept on purpose. Never
 * the tab on screen, one that is beside it in a split, one that is
 * playing, or one that is in use in a way closing it would end (a call
 * with the microphone open, a recording, a shared screen, a connected
 * device: the browser itself never lets go of such a tab either); and
 * never a page that could not be brought back by its address (see
 * `isArchivable`). With the setting at never, none.
 */
export function dueForArchive(state: BrowserState, windowId: WindowId, now: number): TabId[] {
  const hours = state.settings.tabs.archiveAfterHours;
  if (!(hours > 0)) return [];
  const before = now - hours * 3_600_000;
  const onScreen = new Set(visibleTabIds(state, windowId));
  return Object.values(state.tabs)
    .filter(
      (tab) =>
        tab.placement === 'tab' &&
        tab.lastActiveAt <= before &&
        !onScreen.has(tab.id) &&
        !tab.audible &&
        !tab.inUse &&
        tab.media !== 'playing' &&
        isArchivable(state, tab),
    )
    .map((tab) => tab.id);
}
