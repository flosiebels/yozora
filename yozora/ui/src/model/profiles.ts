import {
  type BrowserState,
  DEFAULT_PROFILE_ID,
  type ProfileId,
  type Space,
  type SpaceId,
  type WindowId,
} from './types';

/**
 * Profiles: a space can belong to one of the browser's profiles, each a set
 * of logins, history, saved passwords and extensions of its own.
 *
 * A window of the browser belongs to exactly one profile, and so does every
 * tab in it. So a window shows the pages of the spaces of its own profile
 * only. Every window lists all the spaces; going to a space of another
 * profile brings a window of that profile forward in this one's place.
 */

/** The name of the folder of the browser's first profile. */
const FIRST_PROFILE_KEY = 'Default';

/**
 * The interface's id for the profile the browser knows by `key`, the name of
 * its folder. The browser's first profile has the id everything was given
 * before a space could have a profile, so that what was kept then still says
 * what it meant.
 */
export const profileIdOf = (key: string): ProfileId =>
  key === FIRST_PROFILE_KEY ? DEFAULT_PROFILE_ID : key;

/** The browser's key for a profile: see `profileIdOf`. */
export const profileKeyOf = (id: ProfileId): string =>
  id === DEFAULT_PROFILE_ID ? FIRST_PROFILE_KEY : id;

/**
 * Whether a window can show a space itself. A private window has its one
 * space; an ordinary one, the spaces of its profile.
 */
export function showsSpace(state: BrowserState, windowId: WindowId, spaceId: SpaceId): boolean {
  const window = state.windows[windowId];
  const space = state.spaces[spaceId];
  if (!window || !space) return false;
  return window.kind !== 'normal' || space.profileId === window.profileId;
}

/** The spaces a window can show itself, in the order of the switcher. */
export function ownSpaces(state: BrowserState, windowId: WindowId): Space[] {
  return state.spaceOrder
    .filter((id) => showsSpace(state, windowId, id))
    .map((id) => state.spaces[id])
    .filter((space): space is Space => space !== undefined);
}
