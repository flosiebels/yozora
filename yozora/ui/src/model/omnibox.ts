import type { ActionId } from './actions';
import type { TabId } from './types';

/**
 * - `url`:        go to the address that was typed
 * - `search`:     search for what was typed
 * - `tab`:        switch to a tab that is already open
 * - `action`:     something the browser can do ("Find…", "New Window")
 * - `bookmark`:   a page the user bookmarked
 * - `history`:    a page visited before
 * - `suggestion`: a query completion from the search engine
 */
export type SuggestionKind =
  | 'url'
  | 'search'
  | 'action'
  | 'tab'
  | 'bookmark'
  | 'history'
  | 'suggestion';

/** One row in the command bar's result list. */
export interface Suggestion {
  /** Stable within one result list; used as the React key. */
  id: string;
  kind: SuggestionKind;
  title: string;
  /** Secondary text: usually the address, or what the row will do. */
  detail: string | null;
  /** Where accepting this row goes. */
  url: string;
  favicon: string | null;
  /** Set for `tab` rows. */
  tabId: TabId | null;
  /** Set for `action` rows: what accepting the row does. */
  actionId?: ActionId;
  /**
   * Set on a first row that stands for the site being typed: what the field
   * should read with the rest of that site's address filled in.
   */
  completion: string | null;
}

export interface QueryOptions {
  /**
   * Whether a site whose address starts with the typed text may take the first
   * row and complete the field. Off while the user is deleting, so a
   * completion they just removed does not come straight back.
   */
  autocomplete?: boolean;
}

/** What the user chose in the command bar. */
export type CommandBarTarget = { tabId: TabId } | { input: string } | { actionId: ActionId };

export interface AcceptOptions {
  /** Open in a new tab even when editing the current tab's address. */
  newTab?: boolean;
}

/**
 * The part of typed text that could be the beginning of a site's address, as
 * `displayHost` writes one (`github.com`, `localhost:3000`): lower case, with
 * no scheme and no `www.`. `null` once the text can no longer be just a site —
 * it has a path, a space, or nothing after the scheme.
 */
export function sitePrefix(text: string): string | null {
  const site = text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '');
  return /^[a-z0-9.:[\]-]+$/.test(site) ? site : null;
}
