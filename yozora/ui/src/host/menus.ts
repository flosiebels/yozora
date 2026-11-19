import type { MenuItem, ShellHandlerRemote } from 'chromium:shell-interface';
import type { ActionId } from '@model/actions';
import { hasSidebar } from '@model/selectors';
import type { Store } from '@model/state/store';
import {
  type FolderId,
  type ProfileId,
  type SpaceId,
  type TabId,
  UBLOCK_ORIGIN_ID,
} from '@model/types';
import { shownUrl } from '@model/url';
import { moveInSidebar, removeFolder, toggleFavorite, togglePin } from './arrange';
import { WINDOW_ID } from './ids';
import type { Profiles } from './profiles';
import { editTheme, moveSpaceToProfile, removeSpace, type SpaceDeeds } from './spaces';
import { toast } from './toast';

/**
 * The menus of what is Yozora's alone. They are the system's own menus,
 * shown by the browser where the pointer is; the lines and what each does
 * are decided here.
 */

type Line = { label: string; enabled?: boolean; checked?: boolean; run: () => void } | 'separator';

/** Shows a menu and does what the chosen line says. */
async function show(handler: Pick<ShellHandlerRemote, 'showMenu'>, lines: Line[]): Promise<void> {
  const items: MenuItem[] = lines.map((line, index) =>
    line === 'separator'
      ? { id: '', label: '', enabled: false, checked: false }
      : {
          id: String(index),
          label: line.label,
          enabled: line.enabled ?? true,
          checked: line.checked ?? false,
        },
  );
  const { chosen } = await handler.showMenu(items);
  const line = chosen === null ? undefined : lines[Number(chosen)];
  if (line && line !== 'separator') line.run();
}

export interface MenuDeeds extends SpaceDeeds {
  handler: Pick<ShellHandlerRemote, 'showMenu' | 'confirm'>;
  run(action: ActionId): void;
  /** Lets a tab's page go. */
  unload(tabId: TabId): void;
  reload(tabId: TabId): void;
  duplicate(tabId: TabId): void;
  setMuted(tabId: TabId, muted: boolean): void;
  copyText(text: string): void;
  /** What a rearranging of the sidebar came to: see `moveInSidebar`. */
  moved(result: { front: TabId | null } | null): void;
  split(anchorId: TabId, addId: TabId): void;
  unsplit(tabId: TabId): void;
  /**
   * The site the content blocker is switched for, for a tab's page; empty
   * where it cannot be switched.
   */
  blockingSite(tabId: TabId): Promise<string>;
  /** Has the content blocker filter that site, or leave it alone. */
  setBlocking(tabId: TabId, site: string, blocking: boolean): void;
  /** Shows the browser's own bubble about the site of the tab in front. */
  showSiteInfo(): void;
  /** The browser's profiles, for a space to be given to one. Not in a private window. */
  profiles?: Pick<Profiles, 'list' | 'create'>;
}

/** A site's name can be as long as an address allows; a line of a menu shows this much of it. */
const MAX_SITE = 60;

/**
 * The menu behind the shield in the address field: what Yozora does for the
 * site of the page in front. Blocking is switched for the whole site, under
 * every name it has (`example.com`, `www.example.com`, `shop.example.com`),
 * and the browser says which site that is: the menu names exactly what its
 * line will switch, and the line switches that site and no other, even if
 * the page has gone elsewhere by the time it is chosen. Where blocking
 * cannot be switched the line says how it stands and cannot be chosen: in a
 * private window, which would have to leave the site's name on disk. How
 * the site is connected to and what it has been allowed is the browser's
 * own bubble.
 */
export async function showSiteMenu(store: Store, deeds: MenuDeeds): Promise<void> {
  const { state } = store;
  const window = state.windows[WINDOW_ID];
  const tab = state.tabs[window?.activeTabId ?? ''];
  if (!tab?.url) return;
  // Switched off among the extensions, the blocker has no button.
  const blocker = window?.extensionButtons.some((button) => button.id === UBLOCK_ORIGIN_ID);
  if (!blocker) {
    return show(deeds.handler, [
      {
        label: 'Block Ads and Trackers (uBlock Origin is switched off)',
        enabled: false,
        run: () => {},
      },
      'separator',
      { label: 'Connection and Permissions…', run: () => deeds.showSiteInfo() },
    ]);
  }
  const site = await deeds.blockingSite(tab.id).catch(() => '');
  const shown = site.length > MAX_SITE ? `${site.slice(0, MAX_SITE - 1)}…` : site;
  return show(deeds.handler, [
    site
      ? {
          label: `Block Ads and Trackers on ${shown}`,
          checked: tab.blocking,
          run: () => deeds.setBlocking(tab.id, site, !tab.blocking),
        }
      : {
          label:
            window?.kind === 'private'
              ? 'Block Ads and Trackers (not switched in a private window)'
              : 'Block Ads and Trackers',
          checked: tab.blocking,
          enabled: false,
          run: () => {},
        },
    'separator',
    { label: 'Connection and Permissions…', run: () => deeds.showSiteInfo() },
  ]);
}

/** The menu behind a space's "…" button and right-click. */
export function showSpaceMenu(store: Store, deeds: MenuDeeds, spaceId: SpaceId): Promise<void> {
  const { state } = store;
  const space = state.spaces[spaceId];
  if (!space) return Promise.resolve();
  const count = space.tabs.length;

  const rename = () =>
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.editing = { type: 'space', id: spaceId };
    });
  // Always asked: the space goes from every window, with the tabs other
  // windows have open in it, which this window cannot count. The tabs of a
  // space of another profile are all in that profile's windows.
  const window = state.windows[WINDOW_ID];
  const elsewhere = window?.kind === 'normal' && space.profileId !== window.profileId;
  const remove = async () => {
    const { confirmed } = await deeds.handler.confirm(
      `Delete “${space.name}”?`,
      count > 0
        ? `Its ${count} ${count === 1 ? 'tab' : 'tabs'} will be closed, and any that other windows have open in it. This cannot be undone.`
        : 'Any tabs that other windows have open in it will be closed. This cannot be undone.',
    );
    if (!confirmed) return;
    removeSpace(store, deeds, spaceId);
  };

  // Which profile the space belongs to: a line for each there is, and one
  // for a new one. A menu here has one level.
  const profiles = window?.kind === 'normal' && !space.ephemeral ? deeds.profiles : undefined;
  const give = async (profileId: ProfileId | null) => {
    const open = Object.values(store.state.tabs).filter(
      (tab) => tab.spaceId === spaceId && (tab.placement === 'tab' || tab.status !== 'asleep'),
    ).length;
    // A space of another profile has its tabs in that profile's windows,
    // which this window cannot count: so it is always asked.
    if (elsewhere || open > 0) {
      const { confirmed } = await deeds.handler.confirm(
        `Give “${space.name}” to another profile?`,
        elsewhere
          ? 'The tabs that are open in it will be closed: a page has the logins of the profile it was opened in, and cannot change profiles. What is pinned stays.'
          : `Its ${open} open ${open === 1 ? 'tab' : 'tabs'} will be closed: a page has the logins of the profile it was opened in, and cannot change profiles. What is pinned stays.`,
      );
      if (!confirmed) return;
    }
    const target = profileId ?? (await profiles?.create(space.name)) ?? null;
    if (target === null) {
      toast(store, 'The browser could not make a profile');
      return;
    }
    moveSpaceToProfile(store, deeds, spaceId, target);
  };
  const profileLines: Line[] = profiles
    ? [
        'separator',
        { label: 'Profile', enabled: false, run: () => {} },
        ...profiles.list().map(
          (profile): Line => ({
            label: profile.name,
            checked: profile.id === space.profileId,
            // The ticked one is the profile it has: there is nothing to give.
            run: () => {
              if (profile.id !== space.profileId) void give(profile.id);
            },
          }),
        ),
        { label: `New Profile “${space.name}”`, run: () => void give(null) },
      ]
    : [];

  return show(deeds.handler, [
    { label: 'Rename…', run: rename },
    { label: 'Edit Theme…', run: () => editTheme(store, spaceId) },
    ...profileLines,
    'separator',
    { label: 'New Space', run: () => deeds.run('space.new') },
    'separator',
    {
      label: 'Delete Space',
      enabled: state.spaceOrder.length > 1,
      run: () => void remove(),
    },
  ]);
}

/** The menu behind the sidebar's + button. */
export function showAddMenu(deeds: MenuDeeds): Promise<void> {
  return show(deeds.handler, [
    { label: 'New Tab', run: () => deeds.run('tab.new') },
    { label: 'New Folder', run: () => deeds.run('folder.new') },
    'separator',
    { label: 'New Space', run: () => deeds.run('space.new') },
  ]);
}

/** The right-click menu for a folder of pinned tabs. */
export function showFolderMenu(store: Store, deeds: MenuDeeds, folderId: FolderId): Promise<void> {
  if (!store.state.folders[folderId]) return Promise.resolve();
  const rename = () =>
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.editing = { type: 'folder', id: folderId };
    });
  return show(deeds.handler, [
    { label: 'Rename…', run: rename },
    'separator',
    // The tabs stay; only the grouping goes.
    { label: 'Ungroup', run: () => removeFolder(store, folderId) },
  ]);
}

/**
 * The right-click menu for a tab in the sidebar. Yozora's own, because what
 * can be done with a tab here is Yozora's: pinning it, making it a favorite,
 * sending it to another space.
 *
 * A private window has its tabs in a row across the top and no sidebar, so
 * a tab there is not pinned or made a favorite (there is nowhere for it to
 * be shown), and the tabs after it are to its right.
 */
export function showTabMenu(store: Store, deeds: MenuDeeds, tabId: TabId): Promise<void> {
  const { state } = store;
  const tab = state.tabs[tabId];
  const window = state.windows[WINDOW_ID];
  if (!tab || !window) return Promise.resolve();

  const kept = tab.placement === 'pinned' || tab.placement === 'favorite';
  const list = tab.spaceId ? (state.spaces[tab.spaceId]?.tabs ?? []) : [];
  const index = list.indexOf(tabId);
  const others = list.filter((id) => id !== tabId);
  const below = index >= 0 ? list.slice(index + 1) : [];
  const otherSpaces = state.spaceOrder
    .map((id) => state.spaces[id])
    // Of the tab's own profile: its page cannot go to another.
    .filter(
      (space) =>
        space !== undefined &&
        space.id !== tab.spaceId &&
        !space.ephemeral &&
        space.profileId === tab.profileId,
    );
  const rename = () =>
    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.editing = { type: 'tab', id: tabId };
    });

  const sidebar = hasSidebar(window);
  const lines: Line[] = [];
  if (sidebar && tab.placement !== 'favorite') {
    lines.push({
      label: tab.placement === 'pinned' ? 'Unpin Tab' : 'Pin Tab',
      run: () => togglePin(store, tabId),
    });
  }
  if (sidebar) {
    lines.push({
      label: tab.placement === 'favorite' ? 'Remove from Favorites' : 'Add to Favorites',
      run: () => toggleFavorite(store, tabId),
    });
  }
  if (kept) lines.push({ label: 'Rename…', run: rename });
  // A menu here has one level: each space the tab could go to is a line.
  if (tab.placement !== 'favorite') {
    for (const space of otherSpaces) {
      if (!space) continue;
      lines.push({
        label: `Move to ${space.icon} ${space.name}`,
        run: () =>
          deeds.moved(
            moveInSidebar(
              store,
              tabId,
              tab.placement === 'pinned'
                ? { list: 'pinned', spaceId: space.id }
                : { list: 'tabs', spaceId: space.id, index: 0 },
            ),
          ),
      });
    }
  }
  // Offered on another ordinary tab of this space: put it next to the one on
  // screen. Two pages can be side by side, so not when either already is.
  const front = window.activeTabId ? state.tabs[window.activeTabId] : undefined;
  if (
    tab.placement === 'tab' &&
    !tab.splitId &&
    front &&
    front.id !== tabId &&
    front.placement === 'tab' &&
    !front.splitId &&
    front.spaceId === tab.spaceId
  ) {
    lines.push({ label: 'Open in Split View', run: () => deeds.split(front.id, tabId) });
  }
  if (tab.splitId) {
    lines.push({ label: 'Separate Split View', run: () => deeds.unsplit(tabId) });
  }
  // Nothing above it in a private window with a single tab: no line to begin with.
  if (lines.length > 0) lines.push('separator');
  lines.push(
    { label: 'Reload', run: () => deeds.reload(tabId) },
    { label: 'Duplicate', run: () => deeds.duplicate(tabId) },
    { label: tab.muted ? 'Unmute' : 'Mute', run: () => deeds.setMuted(tabId, !tab.muted) },
  );
  // Frees the page's memory now instead of waiting for it to go idle.
  if (tab.status !== 'asleep' && window.activeTabId !== tabId) {
    lines.push({ label: 'Unload Tab', run: () => deeds.unload(tabId) });
  }
  lines.push(
    'separator',
    { label: 'Copy Link', run: () => deeds.copyText(shownUrl(tab.url)) },
    'separator',
    {
      label: kept ? 'Close and Reset' : 'Close Tab',
      run: () => deeds.close([tabId]),
    },
  );
  if (tab.placement === 'tab') {
    lines.push(
      {
        label: 'Close Other Tabs',
        enabled: others.length > 0,
        run: () => {
          deeds.activate(tabId);
          deeds.close(others);
        },
      },
      {
        label: sidebar ? 'Close Tabs Below' : 'Close Tabs to the Right',
        enabled: below.length > 0,
        run: () => deeds.close(below),
      },
    );
  }
  return show(deeds.handler, lines);
}
