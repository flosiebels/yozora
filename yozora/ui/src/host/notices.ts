import type { NoticeAnswer } from '@model/bridge';
import type { Store } from '@model/state/store';
import type { Notice, TabId } from '@model/types';
import { WINDOW_ID } from './ids';

/** A notice as the browser gives it. */
export interface BrowserNotice {
  id: number;
  message: string;
  acceptLabel: string;
  cancelLabel: string;
  linkLabel: string;
  closeable: boolean;
}

/** What following the browser's notices needs done outside the page. */
export interface NoticeDeeds {
  /** Chromium's id for a tab, or `null` for one that has no tab there now. */
  chromiumId(tabId: TabId): string | null;
  /** Yozora's tab for one of Chromium's. */
  tabIdOf(chromiumId: string): TabId | null;
  /** What the browser has to say about a tab's page. */
  read(chromiumId: string): Promise<BrowserNotice[]>;
  answer(chromiumId: string, id: number, answer: NoticeAnswer): void;
  /** Hears that what the browser has to say about a tab changed. */
  onChanged(listener: (chromiumId: string) => void): void;
}

/**
 * A message may quote a page or an extension, which can call itself
 * anything, at any length. What the browser itself says comes after the
 * name ("…" started debugging this browser), so a message that is too long
 * for its card is cut in the middle and keeps its end: a long name is not
 * to push the warning out of sight. What the browser says by itself is
 * shorter than this and is shown whole, on the three lines a card has; and
 * whatever is cut from the card is still in its tooltip (`full`).
 */
const MAX_MESSAGE = 160;
const MESSAGE_END = 100;
/** The most of a message that is kept for the tooltip. */
const MAX_FULL = 1000;
const MAX_LABEL = 40;

const clip = (text: unknown, most: number): string => {
  const plain = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return plain.length > most ? `${plain.slice(0, most - 1)}…` : plain;
};

/** A message at a length that fits its card: the beginning, "…", and the end. */
const middleCut = (text: unknown): string => {
  const plain = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (plain.length <= MAX_MESSAGE) return plain;
  const start = plain.slice(0, MAX_MESSAGE - MESSAGE_END - 1).trimEnd();
  return `${start}…${plain.slice(-MESSAGE_END).trimStart()}`;
};

/** The browser's notices for a tab, as the interface shows them. */
export function readNotices(tabId: TabId, given: readonly BrowserNotice[]): Notice[] {
  const notices: Notice[] = [];
  const seen = new Set<number>();
  for (const one of given) {
    if (!Number.isInteger(one?.id) || seen.has(one.id)) continue;
    // A bar with nothing to say is shown all the same, for its buttons: the
    // browser does not draw a bar it has handed over, so one left out here
    // would be shown nowhere.
    const message = middleCut(one.message) || 'The browser has something to ask about this page';
    seen.add(one.id);
    notices.push({
      id: String(one.id),
      tabId,
      message,
      full: clip(one.message, MAX_FULL) || message,
      accept: clip(one.acceptLabel, MAX_LABEL),
      cancel: clip(one.cancelLabel, MAX_LABEL),
      link: clip(one.linkLabel, MAX_LABEL),
      closeable: one.closeable === true,
    });
  }
  return notices;
}

/**
 * Keeps the window's notices: what the browser has to say about the page of
 * the tab in front. Chromium would show each as a bar across the top of the
 * page (an "infobar"); in a Yozora window that bar is not shown, and the
 * shell is told what it says and what it offers instead. The notices are the
 * browser's to make and to take away: the shell shows them and passes on
 * which button was pressed.
 *
 * Returns how a notice is answered.
 */
export function followNotices(
  store: Store,
  deeds: NoticeDeeds,
): (id: string, answer: NoticeAnswer) => void {
  const set = (notices: Notice[]) => {
    const now = store.state.windows[WINDOW_ID]?.notices;
    if (!now || JSON.stringify(now) === JSON.stringify(notices)) return;
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.notices = notices;
    });
  };

  // The tab in front, as Chromium knows it. It changes when another tab
  // comes forward, and when the one in front is given a page.
  const front = () => {
    const tabId = store.state.windows[WINDOW_ID]?.activeTabId ?? null;
    return { tabId, chromiumId: tabId ? deeds.chromiumId(tabId) : null };
  };

  // Only the answer to the latest question counts: tabs can change faster
  // than the browser answers.
  let asked = 0;
  const refresh = async () => {
    asked += 1;
    const mine = asked;
    const { tabId, chromiumId } = front();
    if (!tabId || !chromiumId) {
      set([]);
      return;
    }
    // What could not be read leaves what is shown as it is: the browser
    // does not draw the bars it has handed over, so to show none would be
    // to lose them. The next change is asked about again.
    const given = await deeds.read(chromiumId).catch(() => null);
    if (mine !== asked || given === null) return;
    // All of them, however many: one that is left out is shown nowhere.
    set(readNotices(tabId, given));
  };

  let known = '';
  const follow = () => {
    const { tabId, chromiumId } = front();
    const key = `${tabId ?? ''} ${chromiumId ?? ''}`;
    if (key === known) return;
    known = key;
    // What was said about the tab that was in front is not about this one.
    set([]);
    void refresh();
  };
  store.subscribe(follow);
  follow();

  deeds.onChanged((chromiumId) => {
    if (front().chromiumId === chromiumId) void refresh();
  });

  return (id, answer) => {
    const notice = store.state.windows[WINDOW_ID]?.notices.find((one) => one.id === id);
    const chromiumId = notice ? deeds.chromiumId(notice.tabId) : null;
    if (!notice || !chromiumId) return;
    // An answer the notice does not offer is not given for it.
    if (answer === 'accept' && !notice.accept) return;
    if (answer === 'cancel' && !notice.cancel) return;
    if (answer === 'link' && !notice.link) return;
    if (answer === 'dismiss' && !notice.closeable) return;
    deeds.answer(chromiumId, Number(id), answer);
  };
}
