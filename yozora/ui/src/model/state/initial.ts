import { newId } from '../ids';
import {
  type BrowserState,
  DEFAULT_PROFILE_ID,
  DEFAULT_THEME,
  type Settings,
  type Space,
  type SystemInfo,
} from '../types';

export function createSpace(overrides: Partial<Space> = {}): Space {
  return {
    id: newId('s'),
    name: 'Personal',
    icon: '🌙',
    profileId: DEFAULT_PROFILE_ID,
    theme: DEFAULT_THEME,
    pinned: [],
    tabs: [],
    ephemeral: false,
    ...overrides,
  };
}

/**
 * A fresh browser: one profile, one space, nothing open. The space has no
 * colour of its own, like every new space: the window is dark or light as
 * the system is, and a colour is something the user picks.
 */
export function createEmptyState(system: SystemInfo, settings: Settings): BrowserState {
  const space = createSpace();
  return {
    system,
    settings,
    profiles: {
      [DEFAULT_PROFILE_ID]: {
        id: DEFAULT_PROFILE_ID,
        name: 'Personal',
        favorites: [],
        ephemeral: false,
      },
    },
    spaces: { [space.id]: space },
    spaceOrder: [space.id],
    folders: {},
    tabs: {},
    splits: {},
    windows: {},
    downloads: {},
    downloadOrder: [],
    archived: [],
    whiteboards: [],
  };
}
