/**
 * The contract between Yozora's pages and the host that answers them.
 *
 * A page sends *commands* (request → response) and receives *events*. If a
 * command or event is not declared here it does not exist: the pages and the
 * host (`src/host`) are both typed from these two interfaces.
 */

import type { ActionId } from './actions';
import type { Rect } from './layout';
import type { AcceptOptions, CommandBarTarget, QueryOptions, Suggestion } from './omnibox';
import type {
  BrowserState,
  CommandBarMode,
  EditTarget,
  FolderId,
  MoveTarget,
  NodeId,
  ProfileId,
  Settings,
  Space,
  SpaceId,
  TabId,
  WindowId,
} from './types';
import type { OwnPage } from './url';
import type { BoardItem, Saved, Whiteboard } from './whiteboard';

/** What can be done with a notice: see `Notice` in `./types`. */
export type NoticeAnswer = 'accept' | 'cancel' | 'link' | 'dismiss';

/** What the quit dialog was answered with. */
export type QuitAnswer = 'quit' | 'closeTab' | 'cancel';

/** JSON patch as produced by Immer; applied by the pages to mirror the state. */
export interface StatePatch {
  op: 'replace' | 'remove' | 'add';
  path: (string | number)[];
  value?: unknown;
}

export interface StateSnapshot {
  state: BrowserState;
  /** Patches with a version at or below this are already included. */
  version: number;
}

export interface CreateTabOptions {
  /** A URL or search text. */
  input: string;
  /** Defaults to the window's current space. */
  spaceId?: SpaceId;
  /** Open without switching to it. */
  background?: boolean;
}

/** Commands a page may send. The window is implied by the sender. */
export interface Commands {
  /** Full state plus its version, requested once when a page starts. */
  'state.snapshot': () => StateSnapshot;

  /** Runs a named action (see `@model/actions`) in this window. */
  'actions.run': (id: ActionId) => void;

  'window.setSidebarWidth': (width: number) => void;
  'window.setSidebarHidden': (hidden: boolean) => void;
  'window.setSidebarFloating': (floating: boolean) => void;
  'window.openCommandBar': (mode: CommandBarMode) => void;
  'window.closeCommandBar': () => void;
  /**
   * Ends picking a part of the page for a whiteboard. With a rectangle, in the
   * page's own coordinates, that part is taken; with `'all'`, what can be
   * seen of the page; with `null`, nothing.
   */
  'whiteboards.finishCapture': (part: Rect | 'all' | null) => void;
  /** A whiteboard with everything on it, for its page; `null` if there is none by that name. */
  'whiteboards.read': (id: string) => Whiteboard | null;
  /** Makes an empty whiteboard and answers with it; `null` in a private window. */
  'whiteboards.create': (name?: string) => Whiteboard | null;
  /**
   * Keeps what a whiteboard's page has changed: its name, or all that is on the
   * board. What is sent is checked, and what a whiteboard may not hold is left
   * out. The page says with it when the whiteboard was last changed as far
   * as it knows (`known`) and the names of the items it has had on the board
   * (`had`): what was put on the board from elsewhere since is then kept
   * too, and answered with. See `Saved`.
   */
  'whiteboards.save': (
    id: string,
    changes: { name?: string; items?: BoardItem[]; known?: number; had?: string[] },
  ) => Saved;
  /** Takes a whiteboard away, with its pictures. */
  'whiteboards.remove': (id: string) => void;
  /** Opens the theme editor for a space, or closes it with `null`. */
  'window.editTheme': (spaceId: SpaceId | null) => void;
  /** Starts (or, with `null`, ends) renaming something in the sidebar. */
  'window.setEditing': (target: EditTarget | null) => void;
  /** Gives keyboard focus back to the page after using the sidebar. */
  'window.focusPage': () => void;

  'spaces.switch': (spaceId: SpaceId) => void;
  'spaces.update': (
    spaceId: SpaceId,
    changes: Partial<Pick<Space, 'name' | 'icon' | 'theme'>>,
  ) => void;
  /** Opens the native menu for a space (rename, delete, …). */
  'spaces.showMenu': (spaceId: SpaceId) => void;
  /**
   * Gives a space to one of the browser's profiles, or with `null` to a new
   * one named for the space. The pages this window has open for the space
   * are closed, without asking: asking is for whoever offers this. Answers
   * whether it was done.
   */
  'spaces.setProfile': (spaceId: SpaceId, profileId: ProfileId | null) => boolean;
  /** Opens the native "add" menu from the sidebar's + button. */
  'sidebar.showAddMenu': () => void;

  /** Opens the menu of protections and permissions for the current page's site. */
  'site.showMenu': () => void;

  /** Shows the browser's own account of the site in front: its connection, what it may use. */
  'site.showInfo': () => void;
  /**
   * Shows the windows the page in front tried to open and was not let: each
   * can be opened after all, and the site allowed to open them from now on.
   */
  'site.showBlockedPopups': () => void;

  /** Opens the menu of recent downloads from the sidebar's downloads button. */
  'downloads.showMenu': () => void;

  /** Changes settings that Yozora's settings page has a control for. */
  'settings.set': (
    changes: Partial<
      Pick<
        Settings,
        'searchSuggestions' | 'littleWindows' | 'confirmToQuit' | 'automaticUpdates' | 'appIcon'
      >
    > & {
      archiveAfterHours?: number;
      /** Whether the content blocker fetches newer block lists by itself. */
      blockListUpdates?: boolean;
    },
  ) => void;
  /**
   * Has the shell ask the browser again for what it is not told of when it
   * changes: the content blocker's own setting. The settings and the welcome
   * page send it when they open and when they are come back to.
   */
  'settings.refresh': () => void;
  /**
   * What is on the bookmarks bar that is not pinned in the space the window
   * is on: how many bookmarks on the bar itself, and its folders, each with
   * how many are in it. For saying what pinning would pin, before it does.
   */
  'bookmarks.bar': () => { pages: number; folders: { name: string; pages: number }[] };
  /**
   * Pins what is on the bookmarks bar to the space the window is on: see
   * `pinBookmarks`. `folders` are the folders of the bar that are wanted,
   * by their place in what `bookmarks.bar` answered; without it, all are.
   * `loose` is whether the bookmarks on the bar itself are wanted; they are
   * unless it is false. Answers how many tabs were pinned.
   */
  'bookmarks.pinBar': (folders?: number[], loose?: boolean) => number;
  /**
   * Gives a site a space of its own for links from other programs:
   * `github.com`, or with the beginning of a path, `github.com/yozora`. A
   * site that had a space gets this one. Answers false for what is no site.
   */
  'routes.set': (site: string, spaceId: SpaceId) => boolean;
  /** Takes a site's space away again. */
  'routes.remove': (site: string) => void;
  /** Opens an archived tab again, in the space it was closed in, and takes it off the list. */
  'archive.restore': (id: string) => void;
  /** Takes an archived tab off the list for good. */
  'archive.remove': (id: string) => void;
  /** Empties the archive of the window's own profile. */
  'archive.clear': () => void;
  /** Opens one of Yozora's own pages in a tab, or goes to the tab that has it. */
  'pages.open': (page: OwnPage) => void;

  /** Searches the page as the find bar's text changes. */
  'find.search': (query: string) => void;
  /** Moves to the next (or previous) match. */
  'find.step': (forward: boolean) => void;
  'find.close': () => void;

  /** Switches ad and tracker blocking on or off for a tab's site, then reloads it. */
  'shields.setEnabledForTab': (tabId: TabId, enabled: boolean) => void;

  /**
   * Instant, local results for the command bar: the typed address or search,
   * open tabs, and pages from history. With no text, a new tab gets the sites
   * used most.
   */
  'omnibox.query': (text: string, options?: QueryOptions) => Suggestion[];
  /** Query completions from the search engine. Slower; may be empty. */
  'omnibox.suggest': (text: string) => Promise<Suggestion[]>;
  /** Acts on the user's choice and closes the command bar. */
  'omnibox.accept': (target: CommandBarTarget, options?: AcceptOptions) => void;

  'tabs.create': (options: CreateTabOptions) => TabId | null;
  'tabs.activate': (tabId: TabId) => void;
  'tabs.close': (tabId: TabId) => void;
  'tabs.goBack': (tabId: TabId) => void;
  'tabs.goForward': (tabId: TabId) => void;
  'tabs.reload': (tabId: TabId) => void;
  'tabs.stop': (tabId: TabId) => void;
  'tabs.setMuted': (tabId: TabId, muted: boolean) => void;
  /**
   * Closes a tab and keeps it in the archive: what happens by itself to a tab
   * that has gone unvisited for the time set in Settings.
   */
  'tabs.archive': (tabId: TabId) => void;
  /** Pauses what a tab is playing, or resumes it. */
  'tabs.toggleMedia': (tabId: TabId) => void;
  /** Takes a tab out of the sidebar's player. */
  'tabs.dismissMedia': (tabId: TabId) => void;
  /** Unloads a background tab's page to free memory; it stays in the sidebar. */
  'tabs.sleep': (tabId: TabId) => void;
  /** Opens the native right-click menu for a tab at the pointer. */
  'tabs.showContextMenu': (tabId: TabId) => void;
  /** Names a pinned tab or favorite; `null` returns to the page's own title. */
  'tabs.rename': (tabId: TabId, title: string | null) => void;
  /** Takes a pinned tab or favorite back to the page it is pinned to. */
  'tabs.goHome': (tabId: TabId) => void;

  /**
   * Answers something the browser said about the page in front: presses its
   * button that agrees or the one that declines, follows its link, or puts
   * it away.
   */
  'notices.answer': (id: string, answer: NoticeAnswer) => void;

  /**
   * Presses an extension's button: its panel opens, or it acts on the page
   * in front. `button` is where the button is drawn in the window, which is
   * where the panel hangs from; without it, from a corner of the page.
   */
  'extensions.press': (id: string, button?: Rect) => void;
  /** Opens the browser's menu for an extension (its options, removing it) at the pointer. */
  'extensions.showMenu': (id: string) => void;
  /** Keeps an extension's button in the row under the address field, or takes it out. */
  'extensions.setPinned': (id: string, pinned: boolean) => void;

  'peek.close': () => void;

  /** ⌘Q was pressed with "Ask before quitting" on: the window asks what to do. */
  'quit.ask': () => void;
  /** The answer: quit, close only the tab in front, or neither. */
  'quit.answer': (answer: QuitAnswer) => void;
  /** Turns the peeked page into a tab of its own. */
  'peek.expand': () => void;
  /** Turns the peeked page into a tab shown beside the page it came from. */
  'peek.split': () => void;

  /** Shows `addId` beside `anchorId` in a split. */
  'tabs.split': (anchorId: TabId, addId: TabId, side: 'left' | 'right') => void;
  /** Sets the width fractions of the panes of the split a tab is in. */
  'tabs.resizeSplit': (tabId: TabId, sizes: number[]) => void;

  'sidebar.move': (nodeId: NodeId, target: MoveTarget) => void;
  'folders.update': (folderId: FolderId, changes: { name?: string; collapsed?: boolean }) => void;
  'folders.showMenu': (folderId: FolderId) => void;
}

/** Events the host may send to a page. */
export interface Events {
  /** State changed. `version` increases by one per message; apply in order. */
  'state.patch': (version: number, patches: StatePatch[]) => void;
}

export type CommandName = keyof Commands;
export type CommandArgs<K extends CommandName> = Parameters<Commands[K]>;
export type CommandResult<K extends CommandName> = Awaited<ReturnType<Commands[K]>>;
export type EventName = keyof Events;

/**
 * Which of Yozora's pages this is. `scrim` is the dimmed layer
 * with buttons that sits between a page and a peek over it; `tab` is a page
 * of Yozora's own shown in a tab, its settings for one.
 */
export type Surface = 'shell' | 'overlay' | 'scrim' | 'tab';

/** The object each of Yozora's pages has as `window.yozora`. */
export interface YozoraBridge {
  readonly windowId: WindowId;
  readonly surface: Surface;
  readonly platform: 'darwin' | 'win32' | 'linux';
  invoke<K extends CommandName>(name: K, ...args: CommandArgs<K>): Promise<CommandResult<K>>;
  /** Subscribes to an event; returns the unsubscribe function. */
  on<K extends EventName>(name: K, listener: Events[K]): () => void;
}
