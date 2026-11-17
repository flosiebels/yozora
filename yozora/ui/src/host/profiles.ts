import type { ShellHandlerRemote, ShellPageCallbackRouter } from 'chromium:shell-interface';
import { profileIdOf, profileKeyOf, showsSpace } from '@model/profiles';
import type { Store } from '@model/state/store';
import type { ProfileId, SpaceId } from '@model/types';
import { WINDOW_ID } from './ids';
import { createSpace, type SpaceDeeds, settleWindow, switchSpace } from './spaces';
import { toast } from './toast';

/** As much of the browser as profiles need. */
export interface ProfileConnection {
  handler: Pick<
    ShellHandlerRemote,
    'getProfiles' | 'createProfile' | 'showSpaceInProfile' | 'takeWantedSpace'
  >;
  page: Pick<ShellPageCallbackRouter, 'onProfilesChanged' | 'onSpaceWanted'>;
}

export interface ProfileDeeds extends SpaceDeeds {
  /** Opens an address in a new tab of the space the window is on. */
  open(url: string): void;
}

/** A profile the browser has, as a menu names it. */
export interface KnownProfile {
  id: ProfileId;
  name: string;
}

/**
 * The browser's profiles, for the spaces.
 *
 * A space belongs to a profile, and a window of the browser belongs to one
 * too, with every page in it. So this window shows the spaces of its own
 * profile, and asks the browser for a window of another profile when a
 * space of that one is gone to: that window comes forward where this one
 * is, on that space, so that it looks as if the one window had changed.
 *
 * The profiles themselves are the browser's: it makes them, names them and
 * takes them away, and says so. What is kept here is which there are.
 */
export class Profiles {
  private known: KnownProfile[] = [];
  /** The window has been put on a space of its own: see `start`. */
  private started = false;
  /**
   * The space that was made for this window at its start, until another
   * window is known to have it: what another window writes before that
   * does not have it, and takes it away here. The others have it once this
   * window has written it (`written`), or one of them writes it.
   */
  private fresh: SpaceId | null = null;

  constructor(
    private readonly store: Store,
    private readonly connection: ProfileConnection,
    private readonly deeds: ProfileDeeds,
  ) {}

  list(): readonly KnownProfile[] {
    return this.known;
  }

  /** The name of a profile, or nothing for one the browser does not have. */
  nameOf(id: ProfileId): string | null {
    return this.known.find((profile) => profile.id === id)?.name ?? null;
  }

  /**
   * For a window's start, once what was kept is in the state and before its
   * tabs are read: learns the profiles, puts the window on a space it can
   * show, and from then on follows the browser.
   *
   * The space the window was opened to show, or is asked for while it
   * starts, is gone to once its tabs have been read (`tabsRead`), not
   * before: the tab the browser brings back in front takes the window to
   * its own space at that reading, and would undo it. An address to open
   * there waits with it, and so is one more tab among them.
   *
   * Resolves with whether the window was opened to show an address: such a
   * window has something to show, though no tab says so yet.
   */
  async start(tabsRead: Promise<unknown> = Promise.resolve()): Promise<boolean> {
    const { handler, page } = this.connection;
    await this.read();
    page.onProfilesChanged.addListener(() => void this.read());
    const want = (spaceId: SpaceId, url: string | null) =>
      void tabsRead.then(() => {
        this.show(spaceId);
        if (url) this.deeds.open(url);
      });
    page.onSpaceWanted.addListener(want);

    const wanted = await handler.takeWantedSpace();
    // A window of a profile no space belongs to, as when the profile was
    // opened from the browser's own menu, gets a space, named for it.
    if (!settleWindow(this.store, this.deeds)) this.fresh = this.makeSpace();
    this.started = true;
    if (wanted.spaceId) want(wanted.spaceId, wanted.url);
    return Boolean(wanted.spaceId && wanted.url);
  }

  /**
   * This window has handed what is kept to the browser, the space that was
   * made for it among the rest: from now on the other windows have that
   * space, and if one of them takes it away, it is gone.
   */
  written(): void {
    if (this.fresh !== null && this.store.state.spaces[this.fresh]) this.fresh = null;
  }

  /**
   * What another window wrote has been taken in: a window with no space
   * left closes. Not before the window has started, which puts it on a
   * space itself; and not for want of the space that was made for it at
   * its start and that the other window had not heard of yet, which is
   * made again.
   */
  settle(): void {
    if (!this.started) return;
    // Still there after another window's writing: that window has it.
    if (this.fresh !== null && this.store.state.spaces[this.fresh]) this.fresh = null;
    if (settleWindow(this.store, this.deeds)) return;
    if (this.fresh !== null) this.fresh = this.makeSpace();
    else this.deeds.closeWindow?.();
  }

  /** Makes a space for this window's profile, named for it, and puts the window on it. */
  private makeSpace(): SpaceId {
    const window = this.store.state.windows[WINDOW_ID];
    const id = createSpace(this.store, (window && this.nameOf(window.profileId)) || undefined);
    this.store.update((draft) => {
      const target = draft.windows[WINDOW_ID];
      if (!target) return;
      target.spaceId = id;
      target.activeTabId = null;
    });
    return id;
  }

  /**
   * Has a window of another profile show one of that profile's spaces, in
   * this one's place. Answers whether one does. If none could be had it
   * says so over the page, and whoever asked keeps what it was about to
   * let go of: its window, an archived tab.
   */
  async elsewhere(
    profileId: ProfileId,
    spaceId: SpaceId,
    url: string | null = null,
  ): Promise<boolean> {
    const { shown } = await this.connection.handler.showSpaceInProfile(
      profileKeyOf(profileId),
      spaceId,
      url,
    );
    if (!shown) {
      toast(
        this.store,
        this.nameOf(profileId) === null
          ? 'The profile of that space is gone. Give it another in the space’s menu.'
          : 'No window could be opened for that space’s profile',
      );
    }
    return shown;
  }

  /** Makes a profile in the browser. Resolves with its id, or `null` if none was made. */
  async create(name: string): Promise<ProfileId | null> {
    const { key } = await this.connection.handler.createProfile(name);
    if (!key) return null;
    await this.read();
    return profileIdOf(key);
  }

  private show(spaceId: SpaceId): void {
    // Only what this window can show: the asker goes by what was kept, which
    // may have changed since.
    if (showsSpace(this.store.state, WINDOW_ID, spaceId)) {
      switchSpace(this.store, this.deeds, spaceId);
    }
  }

  private async read(): Promise<void> {
    const { profiles } = await this.connection.handler.getProfiles();
    this.known = profiles.map(({ key, name }) => ({ id: profileIdOf(key), name }));
    this.store.update((draft) => {
      for (const { id, name } of this.known) {
        const profile = draft.profiles[id];
        // A private window's profile is its own, and is called that.
        if (profile?.ephemeral) continue;
        if (!profile) draft.profiles[id] = { id, name, favorites: [], ephemeral: false };
        else if (profile.name !== name) profile.name = name;
      }
    });
  }
}
