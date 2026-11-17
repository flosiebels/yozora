/**
 * The command bar's rows that need nothing but the state to be made: what was
 * typed, the open tabs it matches, the commands it names.
 */

import { ACTIONS, type ActionDefinition, formatAccelerator, matchActions } from './actions';
import { type Suggestion, sitePrefix } from './omnibox';
import type { SearchEngine } from './search-engines';
import { tabsOfSpace } from './selectors';
import type { BrowserState, WindowId } from './types';
import { buildSearchUrl, displayHost, displayUrl, isWebUrl, parseInput } from './url';

/** Open tabs offered for what was typed. */
export const MAX_TAB_MATCHES = 4;
/** Commands offered for what was typed. */
export const MAX_ACTIONS = 2;

/**
 * Going to, or searching for, exactly what was typed. `null` for text that is
 * neither an address nor anything to search for.
 */
export function typedRow(text: string, engine: SearchEngine): Suggestion | null {
  const parsed = parseInput(text);
  if (!parsed) return null;
  return parsed.kind === 'url'
    ? {
        id: 'typed',
        kind: 'url',
        title: displayUrl(parsed.url) || parsed.url,
        detail: 'Open',
        url: parsed.url,
        favicon: null,
        tabId: null,
        completion: null,
      }
    : {
        id: 'typed',
        kind: 'search',
        title: parsed.query,
        detail: `Search with ${engine.name}`,
        url: buildSearchUrl(engine.searchUrl, parsed.query),
        favicon: null,
        tabId: null,
        completion: null,
      };
}

/** What the browser itself can do, by name. */
export function actionRows(text: string, isMac: boolean): Suggestion[] {
  return matchActions(text, MAX_ACTIONS).map((id): Suggestion => {
    const { title, accelerator } = ACTIONS[id] as ActionDefinition;
    return {
      id: `action-${id}`,
      kind: 'action',
      title: title.replace(/…$/, ''),
      detail: accelerator ? formatAccelerator(accelerator, isMac) : null,
      url: '',
      favicon: null,
      tabId: null,
      completion: null,
      actionId: id,
    };
  });
}

/** Open tabs in the window's space whose title or address contains every typed word. */
export function tabRows(state: BrowserState, windowId: WindowId, text: string): Suggestion[] {
  const window = state.windows[windowId];
  const space = window ? state.spaces[window.spaceId] : undefined;
  if (!window || !space) return [];

  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches: { suggestion: Suggestion; score: number }[] = [];

  for (const tabId of tabsOfSpace(state, space)) {
    const tab = state.tabs[tabId];
    if (!tab || tabId === window.activeTabId) continue;
    const title = tab.title.toLowerCase();
    const address = displayUrl(tab.url).toLowerCase();
    if (!words.every((word) => title.includes(word) || address.includes(word))) continue;

    // Matches at the start of the address ("gi" → github.com) rank first.
    const first = words[0] ?? '';
    const score = address.startsWith(first) ? 0 : title.startsWith(first) ? 1 : 2;
    matches.push({
      score,
      suggestion: {
        id: `tab-${tabId}`,
        kind: 'tab',
        title: tab.title,
        detail: 'Switch to Tab',
        url: tab.url,
        favicon: tab.favicon,
        tabId,
        completion: null,
      },
    });
  }

  return matches
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_TAB_MATCHES)
    .map((match) => match.suggestion);
}

/**
 * The typed text with the rest of a site's address filled in, for the field
 * to show: "gi" and github.com make "github.com".
 */
export function completeSite(text: string, url: string): string {
  return text + displayHost(url).slice((sitePrefix(text) ?? '').length);
}

/**
 * The open tab whose address begins with the text, if any, as the row that
 * takes the top of the list and completes the field.
 */
export function topTabRow(text: string, tabs: Suggestion[]): Suggestion | null {
  const prefix = sitePrefix(text);
  if (!prefix) return null;
  const tab = tabs.find((row) => isWebUrl(row.url) && displayHost(row.url).startsWith(prefix));
  return tab ? { ...tab, completion: completeSite(text, tab.url) } : null;
}
