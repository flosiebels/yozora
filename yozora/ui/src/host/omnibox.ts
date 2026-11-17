import type { ActionId } from '@model/actions';
import {
  type AcceptOptions,
  type CommandBarTarget,
  type QueryOptions,
  type Suggestion,
  sitePrefix,
} from '@model/omnibox';
import { arrangeRows } from '@model/omnibox/arrange';
import { actionRows, completeSite, tabRows, topTabRow, typedRow } from '@model/omnibox-rows';
import type { SearchEngine } from '@model/search-engines';
import type { Store } from '@model/state/store';
import {
  buildSearchUrl,
  displayHost,
  displayUrl,
  iconOf,
  isWebUrl,
  parseInput,
  resolveInput,
  titleFromUrl,
} from '@model/url';
import { WINDOW_ID } from './state';

/** Sites offered in a new tab before anything is typed. */
const MAX_TOP_SITES = 5;
/** Searches offered from the search engine's suggestions. */
const MAX_SEARCH_SUGGESTIONS = 5;

/** What picking a row in the command bar comes to, for whoever can do it. */
export interface OmniboxDeeds {
  activate(tabId: string): void;
  /** Takes the tab in front to an address. */
  navigate(url: string): void;
  open(url: string): void;
  /** Shows an open tab beside another, and brings it forward. */
  beside(anchorId: string, tabId: string): void;
  openBeside(anchorId: string, url: string): void;
  run(actionId: ActionId): void;
  close(): void;
}

/** A page the browser knows of: one visited, or one kept as a bookmark. */
export interface KnownPage {
  url: string;
  /** The page's title, or the bookmark's name. May be empty. */
  title: string;
  bookmarked: boolean;
}

/** What the command bar asks of the browser. */
export interface Lookups {
  /** The pages from the user's history and bookmarks that go with the text, best first. */
  matching(text: string): Promise<KnownPage[]>;
  /** The sites used most, most first. */
  most(): Promise<KnownPage[]>;
  /**
   * What the search engine suggests searching for. Whether it is asked at
   * all (it is sent the text) is the browser's to decide, by its settings.
   */
  searches(text: string): Promise<string[]>;
  engine(): SearchEngine;
}

export { iconOf };

/** A bookmark as a row: the name it was given, with the address as the detail. */
function bookmarkRow(page: KnownPage, index: number): Suggestion {
  return {
    id: `bookmark-${index}`,
    kind: 'bookmark',
    title: page.title || titleFromUrl(page.url),
    detail: displayUrl(page.url),
    url: page.url,
    favicon: iconOf(page.url),
    tabId: null,
    completion: null,
  };
}

/** A visited page as a row: its title, with the address as the detail. */
function pageRow(page: KnownPage, index: number): Suggestion {
  return {
    id: `history-${index}`,
    kind: 'history',
    title: page.title || titleFromUrl(page.url),
    detail: displayUrl(page.url),
    url: page.url,
    favicon: iconOf(page.url),
    tabId: null,
    completion: null,
  };
}

/** The front page of the site a page is on. */
const frontOf = (url: string) => `${new URL(url).origin}/`;

/**
 * The site whose address begins with the text, if the user has been to one:
 * what they are most likely in the middle of typing ("gi" → github.com). The
 * row goes to the site's front page, whichever page of it was the match.
 */
function topSiteRow(text: string, pages: KnownPage[]): Suggestion | null {
  const prefix = sitePrefix(text);
  if (!prefix) return null;
  const match = pages.find(
    (page) => isWebUrl(page.url) && displayHost(page.url).startsWith(prefix),
  );
  if (!match) return null;
  const url = frontOf(match.url);
  const address = displayHost(url);
  const title = pages.find((page) => page.url === url)?.title ?? '';
  return {
    id: 'site',
    kind: 'history',
    title: title || address,
    detail: title ? address : null,
    url,
    favicon: iconOf(url),
    tabId: null,
    completion: completeSite(text, url),
  };
}

/**
 * The command bar's suggestions.
 *
 * What was typed, the
 * open tabs and the browser's commands the page knows itself; where the user
 * has been and what they bookmarked is Chromium's to say, and it is asked
 * with every key: it answers from what it has in memory, the way its own
 * address bar does. Which search engine a search goes to is Chromium's
 * setting, and its suggestions come through Chromium too, which asks for
 * them only if the user has them switched on there.
 */
export class OmniboxSuggestions {
  constructor(
    private readonly store: Store,
    private readonly deeds: OmniboxDeeds,
    private readonly lookups: Lookups,
  ) {}

  async query(raw: string, options: QueryOptions = {}): Promise<Suggestion[]> {
    const text = raw.trim();
    if (!text) return this.topSites();
    const typed = typedRow(text, this.lookups.engine());
    if (!typed) return [];

    // A browser that does not answer leaves the rows the page can make.
    const known = await this.lookups.matching(text).catch((): KnownPage[] => []);
    // Read after the wait: the tabs are as they are now.
    const { state } = this.store;
    const tabs = tabRows(state, WINDOW_ID, text);
    // An open tab wins over history, so the page is not opened twice.
    const top =
      options.autocomplete === false ? null : (topTabRow(text, tabs) ?? topSiteRow(text, known));
    const rows = arrangeRows({
      top,
      typed,
      tabs,
      bookmarks: known.filter((page) => page.bookmarked).map(bookmarkRow),
      history: known.filter((page) => !page.bookmarked).map(pageRow),
    });
    // What the browser itself can do, by name, right under the first row: the
    // typed text stays what Enter does, a command is one arrow key away.
    const actions = actionRows(text, state.system.platform === 'darwin');
    return [...rows.slice(0, 1), ...actions, ...rows.slice(1)];
  }

  /** What the search engine suggests searching for. Slower; often nothing. */
  async suggest(raw: string): Promise<Suggestion[]> {
    const parsed = parseInput(raw.trim());
    // An address is not something to search for, and is not sent to anyone.
    if (parsed?.kind !== 'search') return [];
    const searches = await this.lookups.searches(parsed.query).catch((): string[] => []);
    const engine = this.lookups.engine();
    const typed = parsed.query.toLowerCase();
    return [...new Set(searches)]
      .filter((search) => search.toLowerCase() !== typed)
      .slice(0, MAX_SEARCH_SUGGESTIONS)
      .map((search, index) => ({
        id: `suggestion-${index}`,
        kind: 'suggestion' as const,
        title: search,
        detail: null,
        url: buildSearchUrl(engine.searchUrl, search),
        favicon: null,
        tabId: null,
        completion: null,
      }));
  }

  accept(target: CommandBarTarget, options: AcceptOptions = {}): void {
    const { state } = this.store;
    const window = state.windows[WINDOW_ID];
    if (!window) return;
    const mode = window.commandBar?.mode ?? 'new-tab';
    this.deeds.close();

    if ('actionId' in target) {
      this.deeds.run(target.actionId);
      return;
    }
    // Asked for from a split: what is picked goes beside the tab in front.
    const anchorId = mode === 'split' ? window.activeTabId : null;
    if ('tabId' in target) {
      if (anchorId && anchorId !== target.tabId) this.deeds.beside(anchorId, target.tabId);
      else this.deeds.activate(target.tabId);
      return;
    }

    const url = resolveInput(target.input, this.lookups.engine().searchUrl);
    if (!url) return;
    if (anchorId) this.deeds.openBeside(anchorId, url);
    else if (mode === 'edit-url' && !options.newTab && window.activeTabId) this.deeds.navigate(url);
    else this.deeds.open(url);
  }

  /** The sites used most: what the bar offers for opening a page before anything is typed. */
  private async topSites(): Promise<Suggestion[]> {
    const mode = this.store.state.windows[WINDOW_ID]?.commandBar?.mode;
    // An emptied address field is waiting for an address, not for ideas.
    if (!mode || mode === 'edit-url') return [];
    const pages = await this.lookups.most().catch((): KnownPage[] => []);
    // Sites, not pages: of each site the page gone to most, and no other.
    const sites = new Map<string, KnownPage>();
    for (const page of pages) {
      if (!isWebUrl(page.url)) continue;
      const site = displayHost(page.url);
      if (!sites.has(site)) sites.set(site, page);
    }
    return [...sites.values()].slice(0, MAX_TOP_SITES).map(pageRow);
  }
}
