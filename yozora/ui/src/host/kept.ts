import { type ArchivedTab, mergeArchived, readArchiveAfter, readArchived } from '@model/archive';
import { type LinkRoute, readRoutes } from '@model/routes';
import { tabsUnder } from '@model/selectors';
import { sanitizeTheme } from '@model/space-edits';
import type { Store } from '@model/state/store';
import { pickSuccessor } from '@model/tabs/successor';
import { deleteTab, leaveSplit } from '@model/tabs/tree';
import {
  type BrowserState,
  DEFAULT_PROFILE_ID,
  type Folder,
  isFolderId,
  MAX_FAVORITES,
  type Profile,
  type ProfileId,
  type Space,
  type SpaceId,
  type TabHome,
  type TabId,
} from '@model/types';
import { titleFromUrl } from '@model/url';
import { readPinnedExtensions } from './extension-buttons';
import { WINDOW_ID } from './ids';
import { createTabRecord } from './state';

/**
 * What Yozora keeps between runs, and what its windows share.
 *
 * The browser keeps its own things itself: the pages that are open, the
 * history, the passwords. What is Yozora's alone is kept by the shell, as a
 * piece of text the browser stores with its own settings and hands back
 * (`ShellHandler.getStoredState` / `setStoredState`): the spaces and what
 * each looks like, the pinned tabs and folders of each, the favorites, and
 * what a pinned tab or favorite is pinned to.
 *
 * That text is one for all windows. Every window shows the same spaces,
 * pinned tabs, folders and favorites: when one window writes, the browser
 * tells the others, and each takes what was written for its own
 * (`adoptKept`). Ordinary tabs are each window's own, as in any browser.
 * Where an ordinary tab is in the sidebar is therefore not in this text: it
 * is kept with the tab itself (see `tabs.ts`), and comes back with it.
 *
 * A pinned tab or a favorite is a place in the sidebar, not a page: each
 * window that goes to one gives it a page of its own. With them are kept
 * the settings that are Yozora's own, and the archive of tabs that were
 * closed for the user.
 */

/** A space, as much of it as is kept. */
interface KeptSpace {
  id: SpaceId;
  name: string;
  icon: string;
  theme: Space['theme'];
  /** The profile it belongs to. Left out for the browser's first profile. */
  profile?: string;
  /** Pinned tabs and folders, top to bottom. */
  pinned?: string[];
  /**
   * Ordinary tabs, top to bottom. Written by a Yozora that had one window's
   * tabs here; read for a window's start, so that what such a Yozora kept
   * comes back in its order, and not written any more.
   */
  tabs?: string[];
}

/** What is kept of a pinned tab or favorite: that it is one, and the page it is pinned to. */
interface KeptTab {
  placement: 'pinned' | 'favorite';
  home: TabHome;
}

interface Kept {
  /** 1 had the spaces' names and looks only. */
  version: 1 | 2;
  /** In the order they are shown. */
  spaces: KeptSpace[];
  folders?: Folder[];
  /** The favorites of the browser's first profile. */
  favorites?: string[];
  /** The favorites of every other profile that has a space, by profile. */
  favoritesOf?: Record<string, string[]>;
  tabs?: Record<string, KeptTab>;
  /**
   * The settings that are Yozora's own. The browser's own are kept by the
   * browser. Where links from other programs open is left out while it is
   * as it begins: not in little windows, and no site with a space of its own.
   */
  settings?: {
    archiveAfterHours?: number;
    littleWindows?: boolean;
    /** The extensions pinned under the address field. Left out while there are none. */
    pinnedExtensions?: string[];
    linkRoutes?: LinkRoute[];
    /** The welcome page has been shown. Left out until it has. */
    welcomed?: boolean;
  };
  /** The tabs closed for the user, newest first. */
  archived?: ArchivedTab[];
}

/** The longest name a space or folder is given back with; a file can hold anything. */
const MAX_NAME = 80;

/** The state as it is written. The same state always gives the same text. */
export function serializeKept(state: BrowserState): string {
  const spaces: KeptSpace[] = [];
  const folders: Folder[] = [];
  const tabs: Record<string, KeptTab> = {};
  const keep = (tabId: TabId) => {
    const tab = state.tabs[tabId];
    if (!tab?.home || (tab.placement !== 'pinned' && tab.placement !== 'favorite')) return;
    tabs[tabId] = { placement: tab.placement, home: tab.home };
  };

  for (const id of state.spaceOrder) {
    const space = state.spaces[id];
    // A private window's space is not kept, like everything else of it.
    if (!space || space.ephemeral) continue;
    spaces.push({
      id: space.id,
      name: space.name,
      icon: space.icon,
      theme: space.theme,
      ...(space.profileId === DEFAULT_PROFILE_ID ? {} : { profile: space.profileId }),
      pinned: space.pinned,
    });
    for (const tabId of tabsUnder(state, space.pinned)) keep(tabId);
  }
  const kept = new Set(spaces.map((space) => space.id));
  for (const folder of Object.values(state.folders)) {
    if (kept.has(folder.spaceId)) folders.push(folder);
  }
  folders.sort((a, b) => a.id.localeCompare(b.id));
  const favorites = state.profiles[DEFAULT_PROFILE_ID]?.favorites ?? [];
  for (const tabId of favorites) keep(tabId);
  // The favorites of the other profiles, as far as a space belongs to them:
  // those of a profile without a space could not be seen by anyone.
  const favoritesOf: Record<string, string[]> = {};
  const others = [...new Set(spaces.flatMap((space) => space.profile ?? []))].sort();
  for (const id of others) {
    const list = state.profiles[id]?.favorites ?? [];
    if (list.length === 0) continue;
    favoritesOf[id] = list;
    for (const tabId of list) keep(tabId);
  }

  return JSON.stringify({
    version: 2,
    spaces,
    folders,
    favorites,
    ...(Object.keys(favoritesOf).length > 0 ? { favoritesOf } : {}),
    tabs,
    settings: {
      archiveAfterHours: state.settings.tabs.archiveAfterHours,
      ...(state.settings.littleWindows ? { littleWindows: true } : {}),
      ...(state.settings.pinnedExtensions.length > 0
        ? { pinnedExtensions: state.settings.pinnedExtensions }
        : {}),
      ...(state.settings.welcomed ? { welcomed: true } : {}),
      // Only to spaces that are kept: a route to another leads nowhere.
      ...(state.settings.linkRoutes.some((route) => kept.has(route.spaceId))
        ? { linkRoutes: state.settings.linkRoutes.filter((route) => kept.has(route.spaceId)) }
        : {}),
    },
    archived: state.archived,
  } satisfies Kept);
}

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((one): one is string => typeof one === 'string' && !!one)
    : [];

function readHome(value: unknown): TabHome | null {
  if (typeof value !== 'object' || value === null) return null;
  const { url, title, pageTitle, favicon } = value as Partial<TabHome>;
  if (typeof url !== 'string' || !url) return null;
  return {
    url,
    title: typeof title === 'string' && title.trim() ? title.trim().slice(0, MAX_NAME) : null,
    pageTitle: typeof pageTitle === 'string' ? pageTitle : '',
    favicon: typeof favicon === 'string' && favicon ? favicon : null,
  };
}

/** A profile's id, if that is what this is: the name of a folder, and not a long one. */
const readProfile = (value: unknown): ProfileId | null =>
  typeof value === 'string' && value.length > 0 && value.length <= 100 && !/[/\\]/.test(value)
    ? value
    : null;

/** What was kept, with everything that is not what it should be left out. */
function readKept(text: string):
  | (Required<Omit<Kept, 'version' | 'settings' | 'favorites' | 'favoritesOf'>> & {
      /** `null` when what was kept says nothing of it: the setting is then left as it is. */
      archiveAfterHours: number | null;
      /** Links from other programs open in little windows. */
      littleWindows: boolean;
      /** The extensions pinned under the address field. */
      pinnedExtensions: string[];
      /** The welcome page has been shown, in some window. */
      welcomed: boolean;
      /** The sites whose links open in a space of their own. */
      linkRoutes: LinkRoute[];
      /** The favorites of each profile that has any. */
      favorites: Record<ProfileId, string[]>;
      spaces: (KeptSpace & { profile: ProfileId })[];
    })
  | null {
  let kept: unknown;
  try {
    kept = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof kept !== 'object' || kept === null) return null;
  const { version, spaces, folders, favorites, favoritesOf, tabs, settings, archived } =
    kept as Partial<Kept>;
  // Written by a later Yozora, in a way this one may not understand.
  if ((version !== 1 && version !== 2) || !Array.isArray(spaces)) return null;

  // The pinned tabs and favorites, with what each is pinned to.
  const meta: Record<string, KeptTab> = {};
  for (const [id, one] of Object.entries(typeof tabs === 'object' && tabs ? tabs : {})) {
    const home = readHome((one as Partial<KeptTab>)?.home);
    const placement = (one as Partial<KeptTab>)?.placement;
    if (home && (placement === 'pinned' || placement === 'favorite'))
      meta[id] = { placement, home };
  }

  const spaceIds = new Set<string>();
  const readSpaces: (KeptSpace & { profile: ProfileId })[] = [];
  for (const one of spaces as unknown[]) {
    if (typeof one !== 'object' || one === null) continue;
    const { id, name, icon, theme, profile, pinned, tabs: list } = one as Partial<KeptSpace>;
    if (typeof id !== 'string' || !id || spaceIds.has(id)) continue;
    const look = sanitizeTheme(theme);
    if (typeof name !== 'string' || !name.trim() || typeof icon !== 'string' || !look) continue;
    spaceIds.add(id);
    readSpaces.push({
      id,
      name: name.trim().slice(0, MAX_NAME),
      icon,
      theme: look,
      profile: readProfile(profile) ?? DEFAULT_PROFILE_ID,
      pinned: strings(pinned),
      tabs: strings(list),
    });
  }

  const readFolders: Folder[] = [];
  const folderIds = new Set<string>();
  for (const one of Array.isArray(folders) ? (folders as unknown[]) : []) {
    if (typeof one !== 'object' || one === null) continue;
    const { id, spaceId, name, children, collapsed } = one as Partial<Folder>;
    if (typeof id !== 'string' || !isFolderId(id) || folderIds.has(id)) continue;
    if (typeof spaceId !== 'string' || !spaceIds.has(spaceId)) continue;
    folderIds.add(id);
    readFolders.push({
      id,
      spaceId,
      name: typeof name === 'string' && name.trim() ? name.trim().slice(0, MAX_NAME) : 'Folder',
      children: strings(children),
      collapsed: collapsed === true,
    });
  }

  // Every tab and folder is in one place only: the first that names it.
  const placed = new Set<string>();
  const once = (list: string[], allowed: (id: string) => boolean) =>
    list.filter((id) => {
      if (placed.has(id) || !allowed(id)) return false;
      placed.add(id);
      return true;
    });
  const favoritesIn = (list: unknown) =>
    once(strings(list), (id) => meta[id]?.placement === 'favorite').slice(0, MAX_FAVORITES);
  const readFavorites: Record<ProfileId, string[]> = {
    [DEFAULT_PROFILE_ID]: favoritesIn(favorites),
  };
  const profiles = new Set(readSpaces.map((space) => space.profile));
  for (const [id, list] of Object.entries(
    typeof favoritesOf === 'object' && favoritesOf ? favoritesOf : {},
  )) {
    if (id !== DEFAULT_PROFILE_ID && readProfile(id) && profiles.has(id)) {
      readFavorites[id] = favoritesIn(list);
    }
  }
  const pinnedNode = (id: string) =>
    isFolderId(id) ? folderIds.has(id) : meta[id]?.placement === 'pinned';
  for (const space of readSpaces) {
    space.pinned = once(space.pinned ?? [], (id) => pinnedNode(id));
  }
  for (const folder of readFolders) {
    folder.children = once(folder.children, (id) => pinnedNode(id));
  }
  for (const space of readSpaces) {
    space.tabs = once(space.tabs ?? [], (id) => !isFolderId(id));
  }
  // A folder that no list names would be lost from view: it goes.
  const listed = readFolders.filter((folder) => placed.has(folder.id));

  const after = typeof settings === 'object' && settings ? settings.archiveAfterHours : undefined;
  return {
    spaces: readSpaces,
    folders: listed,
    favorites: readFavorites,
    tabs: meta,
    archiveAfterHours: after === undefined ? null : readArchiveAfter(after),
    littleWindows: typeof settings === 'object' && settings?.littleWindows === true,
    pinnedExtensions: readPinnedExtensions(
      typeof settings === 'object' ? settings?.pinnedExtensions : null,
    ),
    welcomed: typeof settings === 'object' && settings?.welcomed === true,
    linkRoutes: readRoutes(typeof settings === 'object' ? settings?.linkRoutes : null, spaceIds),
    archived: readArchived(archived),
  };
}

/** How a window begins, as far as what was kept decides it. */
export interface Start {
  /** The space this window was last on, if it remembers one. */
  spaceId: SpaceId | null;
}

/**
 * Makes the state agree with what was kept. Text that cannot be read
 * changes nothing.
 *
 * At the `start` of a window, before it has read its tabs, what was kept is
 * all there is: the spaces in their order (the one the state began with is
 * only a stand-in for a first run, and goes unless it is among them), each
 * with its lists; the folders; the favorites. Every tab the lists name gets
 * a record, without a page: the tabs Chromium brings back are fitted to them
 * (`ChromiumTabs`), and those it does not are dealt with there. The window
 * is put on the space it remembers being on, or the first.
 *
 * Later (another window wrote) everything the windows share
 * is taken, and this window's ordinary tabs are left as they are: see
 * `adoptKept`, which this hands over to. Returns the tabs whose pages are to
 * be closed because their place in the sidebar is gone.
 */
export function restoreKept(store: Store, text: string, start: Start | null = null): TabId[] {
  const kept = readKept(text);
  if (!kept || kept.spaces.length === 0) return [];
  if (!start) return adoptKept(store, kept);
  const now = Date.now();

  store.update((draft) => {
    // Yozora's own settings and the archive are the same for every window.
    if (kept.archiveAfterHours !== null) {
      draft.settings.tabs.archiveAfterHours = kept.archiveAfterHours;
    }
    if (JSON.stringify(draft.archived) !== JSON.stringify(kept.archived)) {
      draft.archived = kept.archived;
    }
    if (draft.settings.littleWindows !== kept.littleWindows) {
      draft.settings.littleWindows = kept.littleWindows;
    }
    if (JSON.stringify(draft.settings.pinnedExtensions) !== JSON.stringify(kept.pinnedExtensions)) {
      draft.settings.pinnedExtensions = kept.pinnedExtensions;
    }
    if (kept.welcomed && !draft.settings.welcomed) draft.settings.welcomed = true;
    if (JSON.stringify(draft.settings.linkRoutes) !== JSON.stringify(kept.linkRoutes)) {
      draft.settings.linkRoutes = kept.linkRoutes;
    }
    for (const { id, name, icon, theme, profile } of kept.spaces) {
      knowProfile(draft, profile);
      const space = draft.spaces[id];
      if (space) {
        if (space.ephemeral) continue;
        space.name = name;
        space.icon = icon;
        space.theme = theme;
        space.profileId = profile;
      } else {
        draft.spaces[id] = {
          id,
          name,
          icon,
          theme,
          profileId: profile,
          pinned: [],
          tabs: [],
          ephemeral: false,
        };
      }
    }
    const ordered = kept.spaces.map((space) => space.id).filter((id) => draft.spaces[id]);
    const rest = draft.spaceOrder.filter((id) => !ordered.includes(id));
    for (const id of rest) {
      if ((draft.spaces[id]?.tabs.length ?? 0) === 0) delete draft.spaces[id];
    }
    draft.spaceOrder = [...ordered, ...rest.filter((id) => draft.spaces[id])];

    // The sidebar as it was arranged. A tab gets a record without a page.
    const record = (
      id: TabId,
      spaceId: SpaceId | null,
      placement: 'tab' | 'pinned' | 'favorite',
      profileId: ProfileId,
    ) => {
      const home = kept.tabs[id]?.home ?? null;
      draft.tabs[id] = {
        ...createTabRecord(id, now),
        profileId,
        spaceId,
        placement,
        status: 'asleep',
        home: placement === 'tab' ? null : home,
        url: home?.url ?? '',
        title: home ? home.pageTitle || titleFromUrl(home.url) : '',
        favicon: home?.favicon ?? null,
      };
    };
    for (const folder of kept.folders) draft.folders[folder.id] = { ...folder };
    const pin = (nodes: string[], spaceId: SpaceId, profileId: ProfileId) => {
      for (const id of nodes) {
        const folder = draft.folders[id];
        if (folder) pin(folder.children, spaceId, profileId);
        else record(id, spaceId, 'pinned', profileId);
      }
    };
    const window = draft.windows[WINDOW_ID];
    for (const space of kept.spaces) {
      const target = draft.spaces[space.id];
      if (!target || target.ephemeral) continue;
      target.pinned = [...(space.pinned ?? [])];
      pin(target.pinned, space.id, space.profile);
      // The ordinary tabs an earlier Yozora kept here were this window's,
      // and are tabs of its profile.
      target.tabs = space.profile === window?.profileId ? [...(space.tabs ?? [])] : [];
      for (const id of target.tabs) record(id, space.id, 'tab', space.profile);
    }
    for (const [id, list] of Object.entries(kept.favorites)) {
      const profile = knowProfile(draft, id);
      profile.favorites = [...list];
      for (const tabId of list) record(tabId, null, 'favorite', id);
    }

    if (!window) return;
    // On the space it remembers, if that is one it can show; else on the
    // first that is. A window with none is seen to by whoever started it.
    const shows = (id: SpaceId | null | undefined): id is SpaceId =>
      !!id && draft.spaces[id]?.profileId === window.profileId;
    window.spaceId =
      (shows(start.spaceId) ? start.spaceId : draft.spaceOrder.find(shows)) ??
      draft.spaceOrder[0] ??
      window.spaceId;
  });
  return [];
}

/** The record of a profile that what was kept names, made if there is none. */
function knowProfile(draft: BrowserState, id: ProfileId): Profile {
  draft.profiles[id] ??= { id, name: '', favorites: [], ephemeral: false };
  return draft.profiles[id];
}

/**
 * Takes for this window's own what another window wrote: everything the
 * windows share. The spaces with their names, looks and order; each space's
 * pinned tabs and folders; the favorites; what each of those is pinned to.
 * This window's ordinary tabs stay as they are.
 *
 * What follows for this window from a change made in another:
 *
 * - A space that was deleted is gone here too, with its tabs.
 * - A tab that was pinned or made a favorite elsewhere appears here, without
 *   a page until it is gone to.
 * - A pinned tab or favorite that is one no longer (unpinned, or removed) is
 *   an ordinary tab here if this window has a page for it, so that no page
 *   the user has open is closed under them; without a page it goes.
 *
 * Returns the tabs whose pages are to be closed: those of deleted spaces,
 * and what was pinned and is not any more. Their records are gone when this
 * returns, so they are named by the id each had.
 */
export function adoptKept(store: Store, kept: NonNullable<ReturnType<typeof readKept>>): TabId[] {
  const now = Date.now();
  const closed: TabId[] = [];

  store.update((draft) => {
    if (kept.archiveAfterHours !== null) {
      draft.settings.tabs.archiveAfterHours = kept.archiveAfterHours;
    }
    if (JSON.stringify(draft.archived) !== JSON.stringify(kept.archived)) {
      draft.archived = kept.archived;
    }
    if (draft.settings.littleWindows !== kept.littleWindows) {
      draft.settings.littleWindows = kept.littleWindows;
    }
    if (JSON.stringify(draft.settings.pinnedExtensions) !== JSON.stringify(kept.pinnedExtensions)) {
      draft.settings.pinnedExtensions = kept.pinnedExtensions;
    }
    if (kept.welcomed && !draft.settings.welcomed) draft.settings.welcomed = true;
    if (JSON.stringify(draft.settings.linkRoutes) !== JSON.stringify(kept.linkRoutes)) {
      draft.settings.linkRoutes = kept.linkRoutes;
    }
    const window = draft.windows[WINDOW_ID];
    const keptIds = new Set(kept.spaces.map((space) => space.id));

    // Spaces that are gone, with everything in them.
    for (const space of Object.values(draft.spaces)) {
      if (space.ephemeral || keptIds.has(space.id)) continue;
      for (const tab of Object.values(draft.tabs)) {
        if (tab.spaceId === space.id) closed.push(tab.id);
      }
      for (const folder of Object.values(draft.folders)) {
        if (folder.spaceId === space.id) delete draft.folders[folder.id];
      }
      delete draft.spaces[space.id];
      if (window) delete window.lastActiveBySpace[space.id];
    }

    // The spaces as they are now, in their order.
    for (const { id, name, icon, theme, profile } of kept.spaces) {
      knowProfile(draft, profile);
      const space = draft.spaces[id];
      if (space) {
        if (space.ephemeral) continue;
        if (space.name !== name) space.name = name;
        if (space.icon !== icon) space.icon = icon;
        if (JSON.stringify(space.theme) !== JSON.stringify(theme)) space.theme = theme;
        if (space.profileId !== profile) space.profileId = profile;
      } else {
        draft.spaces[id] = {
          id,
          name,
          icon,
          theme,
          profileId: profile,
          pinned: [],
          tabs: [],
          ephemeral: false,
        };
      }
    }
    const order = [
      ...kept.spaces.map((space) => space.id).filter((id) => draft.spaces[id]),
      ...draft.spaceOrder.filter((id) => draft.spaces[id]?.ephemeral),
    ];
    if (JSON.stringify(order) !== JSON.stringify(draft.spaceOrder)) draft.spaceOrder = order;

    // Folders: those of the shared spaces are exactly those that were kept.
    for (const folder of Object.values(draft.folders)) {
      if (!draft.spaces[folder.spaceId]?.ephemeral) delete draft.folders[folder.id];
    }
    for (const folder of kept.folders) draft.folders[folder.id] = { ...folder };

    // Pinned tabs and favorites: each is where the kept sidebar has it.
    const placed = new Set<TabId>();
    const place = (
      id: TabId,
      spaceId: SpaceId | null,
      placement: 'pinned' | 'favorite',
      profileId: ProfileId,
    ) => {
      const home = kept.tabs[id]?.home;
      if (!home) return;
      placed.add(id);
      const record = draft.tabs[id];
      if (!record) {
        draft.tabs[id] = {
          ...createTabRecord(id, now),
          profileId,
          spaceId,
          placement,
          status: 'asleep',
          home,
          url: home.url,
          title: home.pageTitle || titleFromUrl(home.url),
          favicon: home.favicon,
        };
        return;
      }
      // It was an ordinary tab of this window, or pinned somewhere else.
      if (record.placement === 'tab') {
        for (const space of Object.values(draft.spaces)) {
          const at = space.tabs.indexOf(id);
          if (at >= 0) space.tabs.splice(at, 1);
        }
        leaveSplit(draft, id);
      }
      record.placement = placement;
      record.spaceId = spaceId;
      if (record.profileId !== profileId) record.profileId = profileId;
      if (JSON.stringify(record.home) !== JSON.stringify(home)) record.home = home;
    };
    const pin = (nodes: readonly string[], spaceId: SpaceId, profileId: ProfileId) => {
      for (const id of nodes) {
        const folder = draft.folders[id];
        if (folder) pin(folder.children, spaceId, profileId);
        else place(id, spaceId, 'pinned', profileId);
      }
    };
    for (const space of kept.spaces) {
      const target = draft.spaces[space.id];
      if (!target || target.ephemeral) continue;
      const pinned = [...(space.pinned ?? [])];
      if (JSON.stringify(target.pinned) !== JSON.stringify(pinned)) target.pinned = pinned;
      pin(pinned, space.id, space.profile);
    }
    for (const profile of Object.values(draft.profiles)) {
      if (profile.ephemeral) continue;
      const favorites = kept.favorites[profile.id] ?? [];
      if (JSON.stringify(profile.favorites) !== JSON.stringify(favorites)) {
        profile.favorites = [...favorites];
      }
      for (const id of favorites) place(id, null, 'favorite', profile.id);
    }

    // Those that are pinned tabs or favorites no longer.
    for (const tab of Object.values(draft.tabs)) {
      if (tab.placement !== 'pinned' && tab.placement !== 'favorite') continue;
      if (placed.has(tab.id) || draft.profiles[tab.profileId]?.ephemeral) continue;
      // Already going, with the space it was in.
      if (closed.includes(tab.id)) continue;
      // A pinned tab belongs to its space, and goes when that space is gone.
      // A favorite has no space: it becomes a tab of the space the window
      // is on.
      const space =
        tab.placement === 'pinned'
          ? draft.spaces[tab.spaceId ?? '']
          : (draft.spaces[window?.spaceId ?? ''] ?? draft.spaces[draft.spaceOrder[0] ?? '']);
      if (tab.status === 'asleep' || !space || space.ephemeral) {
        // If the browser still has a tab for it, without a page, that goes too.
        closed.push(tab.id);
        continue;
      }
      // It has a page here: an ordinary tab, at the top of its space.
      tab.placement = 'tab';
      tab.home = null;
      tab.spaceId = space.id;
      space.tabs.unshift(tab.id);
    }

    for (const id of closed) deleteTab(draft, id);

    // A space that was given to another profile: the pages this window has
    // for it belong to this window's profile, and are closed. Its ordinary
    // tabs go; what is pinned there stays, without a page.
    if (window?.kind === 'normal') {
      for (const tab of Object.values(draft.tabs)) {
        const space = draft.spaces[tab.spaceId ?? ''];
        if (!space || space.ephemeral || space.profileId === window.profileId) continue;
        if (tab.placement === 'tab') {
          closed.push(tab.id);
          deleteTab(draft, tab.id);
        } else if (tab.status !== 'asleep') {
          closed.push(tab.id);
          tab.status = 'asleep';
        }
      }
      if (window.activeTabId && closed.includes(window.activeTabId)) window.activeTabId = null;
    }

    // The tab in front, if it is not a tab of this window's space any more
    // (it was pinned or moved into another space elsewhere): the tab that
    // stands next to where it was comes to the front, as when a tab is moved
    // within one window.
    const front = window?.activeTabId ? draft.tabs[window.activeTabId] : undefined;
    if (window && front && front.placement !== 'favorite' && front.spaceId !== window.spaceId) {
      window.activeTabId = draft.spaces[window.spaceId]
        ? pickSuccessor(draft, WINDOW_ID, front.id)
        : null;
    }

    // A window that was on a space that is gone, or is another profile's
    // now, goes to the first it can show. If there is none it stays, for
    // whoever is told of this to close it.
    const shows = (id: SpaceId) =>
      window?.kind !== 'normal' || draft.spaces[id]?.profileId === window.profileId;
    if (window && !(draft.spaces[window.spaceId] && shows(window.spaceId))) {
      window.spaceId =
        draft.spaceOrder.find(shows) ??
        (draft.spaces[window.spaceId] ? window.spaceId : (draft.spaceOrder[0] ?? window.spaceId));
      const remembered = window.lastActiveBySpace[window.spaceId];
      window.activeTabId = remembered && draft.tabs[remembered] ? remembered : null;
      window.themeEditor = null;
      window.editing = null;
    }
  });
  return closed;
}

/** The browser's side of keeping: reading, writing, and hearing of another window's writing. */
export interface Keeper {
  read(): Promise<string>;
  write(text: string): void;
  onChanged(listener: (text: string) => void): void;
  /**
   * Closes the pages of tabs whose place in the sidebar is gone (their space
   * was deleted in another window), by the ids they had here.
   */
  drop?(tabIds: TabId[]): void;
  /** Brings a tab to the front: the window was moved to another space. */
  activate?(tabId: TabId): void;
  /** What another window wrote has been taken in: the window may have no space left to show. */
  settled?(): void;
}

/** How long a space's look must have been still before it is written. */
const SETTLE_MS = 300;

/** The looks of spaces that are not as the text `own` has them: those changed here and not yet written. */
function looksSince(own: string, state: BrowserState): Record<SpaceId, Space['theme']> | null {
  let written: Partial<Kept>;
  try {
    written = JSON.parse(own) as Partial<Kept>;
  } catch {
    return null;
  }
  const looks: Record<SpaceId, Space['theme']> = {};
  for (const kept of written.spaces ?? []) {
    const theme = state.spaces[kept.id]?.theme;
    if (theme && JSON.stringify(theme) !== JSON.stringify(kept.theme)) looks[kept.id] = theme;
  }
  return Object.keys(looks).length > 0 ? looks : null;
}

/** What is kept, as text, without the looks of the spaces: see `keepState`. */
function withoutLooks(text: string): string {
  try {
    const kept = JSON.parse(text) as Partial<Kept>;
    return JSON.stringify({
      ...kept,
      spaces: (kept.spaces ?? []).map((space) => ({ ...space, theme: null })),
    });
  } catch {
    return text;
  }
}

/**
 * Brings back what was kept, and from then on keeps what changes: written
 * once the state has been still for a moment, so that dragging through
 * colours is one writing and not a hundred. Resolves when what was kept is
 * in the state. `start` is how this window begins: see `restoreKept`.
 *
 * Nothing is written before `ready` has resolved: until the window's tabs
 * have been read, the state's account of the sidebar is what was kept and no
 * more, and writing it back could only lose something.
 */
export async function keepState(
  store: Store,
  keeper: Keeper,
  start: Start,
  ready: Promise<unknown> = Promise.resolve(),
): Promise<void> {
  // This window's own account, as it last stood. A window writes when that
  // changes, and only then: what another window wrote is taken in without
  // being written back, or two windows would write at each other for ever.
  let own = '';
  /** The text with a look that is waiting to be written, while one is: see `write`. */
  let due = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The archive as `own` has it: what is not in it has not been written yet. */
  let written = new Set<string>();
  const take = (text: string, starting: Start | null = null) => {
    const was = store.state.windows[WINDOW_ID]?.spaceId;
    const front = store.state.windows[WINDOW_ID]?.activeTabId;
    // What this window has put on the archive and not written yet (it waits
    // a moment before it writes) is not in what the other window wrote, and
    // would be lost under it: two windows that close tabs at the same
    // moment, as at a start after days away, each have some.
    const unsaved = starting ? [] : store.state.archived.filter((entry) => !written.has(entry.id));
    // The same for a space's look that is waiting to be written (it is
    // being dragged through): it is put back over what the other wrote,
    // and written when it has been still.
    const looks = starting || !due ? null : looksSince(own, store.state);
    // The pages have to be named before their records go: `drop` knows a
    // tab's page by the tab's id only while the browser still has it.
    const closed = restoreKept(store, text, starting);
    if (closed.length > 0) keeper.drop?.(closed);
    own = serializeKept(store.state);
    written = new Set(store.state.archived.map((entry) => entry.id));
    const window = store.state.windows[WINDOW_ID];
    // The page shown is the page in front: when that is another tab now,
    // because the window went to another space or its tab left for one.
    if (
      window?.activeTabId &&
      (window.spaceId !== was || (!starting && window.activeTabId !== front))
    ) {
      keeper.activate?.(window.activeTabId);
    }
    if (!starting) keeper.settled?.();
    if (unsaved.length === 0 && !looks) return;
    // Put back, they make the state differ from `own`, and so are written.
    store.update((draft) => {
      if (unsaved.length > 0) draft.archived = mergeArchived(draft.archived, unsaved);
      for (const [id, theme] of Object.entries(looks ?? {})) {
        const space = draft.spaces[id];
        if (space && !space.ephemeral) space.theme = theme;
      }
    });
  };
  const kept = await keeper.read();
  take(kept, start);
  keeper.onChanged((text) => take(text));

  // A change to the sidebar is written at once: pinning, a folder, a new
  // space, a name. Until it is written, what another window writes would be
  // taken for the whole of the sidebar and undo it here, so the time in
  // between is kept as short as it can be. Only a space's look waits until
  // it has been still for a moment, because it is dragged through; and it
  // waits from when the look last changed, whatever else the window's pages
  // are doing meanwhile.
  const put = (text: string) => {
    clearTimeout(timer);
    due = '';
    own = text;
    written = new Set(store.state.archived.map((entry) => entry.id));
    keeper.write(text);
  };
  const write = () => {
    const now = serializeKept(store.state);
    if (now === own) {
      clearTimeout(timer);
      due = '';
      return;
    }
    if (withoutLooks(now) !== withoutLooks(own)) {
      put(now);
      return;
    }
    if (now === due) return;
    due = now;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const latest = serializeKept(store.state);
      if (latest !== own) put(latest);
    }, SETTLE_MS);
  };
  void ready.then(() => {
    // With the tabs read, the account is whole. If that is not what the
    // browser holds (a tab did not come back, the text was an older kind),
    // it is written.
    if (serializeKept(store.state) !== kept) own = kept;
    store.subscribe(write);
    write();
  });
}
