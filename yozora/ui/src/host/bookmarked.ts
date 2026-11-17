import type { ShellConnection } from 'chromium:shell';
import type { Store } from '@model/state/store';
import type { TabId } from '@model/types';
import { isWebUrl } from '@model/url';

/**
 * Keeps each tab's `bookmarked` true: whether the page it is on is among the
 * user's bookmarks, which the star in the address field shows.
 *
 * The bookmarks are the browser's. It is asked about a tab's page when the
 * tab goes to another address, and about every tab's when it says the
 * bookmarks have changed.
 */
export function followBookmarks(store: Store, { handler, page }: ShellConnection): void {
  /** The address each tab was last asked about. */
  const asked = new Map<TabId, string>();
  let pending = false;

  const ask = async (tabIds: TabId[]) => {
    const urls = [...new Set(tabIds.map((id) => store.state.tabs[id]?.url ?? '').filter(isWebUrl))];
    const bookmarked = new Set(
      urls.length > 0 ? (await handler.getBookmarked(urls)).bookmarked : [],
    );
    store.update((draft) => {
      for (const id of tabIds) {
        const tab = draft.tabs[id];
        // Only if the tab is still where it was when the browser was asked.
        if (tab && asked.get(id) === tab.url) tab.bookmarked = bookmarked.has(tab.url);
      }
    });
  };

  const follow = () => {
    if (pending) return;
    pending = true;
    // Once for however many tabs changed in one go.
    queueMicrotask(() => {
      pending = false;
      const { tabs } = store.state;
      for (const id of [...asked.keys()]) {
        if (!tabs[id]) asked.delete(id);
      }
      const moved = Object.values(tabs).filter((tab) => asked.get(tab.id) !== tab.url);
      for (const tab of moved) asked.set(tab.id, tab.url);
      if (moved.length > 0) void ask(moved.map((tab) => tab.id));
    });
  };
  store.subscribe(follow);
  follow();

  page.onBookmarksChanged.addListener(() => void ask([...asked.keys()]));
}
