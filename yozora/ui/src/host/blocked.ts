import type { ShellConnection } from 'chromium:shell';
import type { Store } from '@model/state/store';
import type { TabId } from '@model/types';

/**
 * Keeps how the content blocker stands with each tab's page, which the
 * shield in the address field shows: how much it has blocked there, and
 * whether it is at work there at all. Both are the blocker's to say; the
 * browser passes on what it shows on its own button.
 */
export function followBlocked(
  store: Store,
  { page }: Pick<ShellConnection, 'page'>,
  tabIdOf: (chromiumTabId: string) => TabId | null,
): void {
  page.onBlockedCountChanged.addListener((chromiumTabId, count, blocking) => {
    const tabId = tabIdOf(chromiumTabId);
    const now = tabId ? store.state.tabs[tabId] : undefined;
    if (!tabId || !now) return;
    const blocked = Math.max(0, Math.trunc(count));
    if (now.blockedCount === blocked && now.blocking === blocking) return;
    store.update((draft) => {
      const tab = draft.tabs[tabId];
      if (!tab) return;
      tab.blockedCount = blocked;
      tab.blocking = blocking;
    });
  });
}
