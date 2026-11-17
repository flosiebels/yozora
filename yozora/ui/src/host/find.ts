import type { Store } from '@model/state/store';
import type { TabId } from '@model/types';
import { WINDOW_ID } from './state';

/** The browser's finder, for one tab's page. Tabs are named by Yozora's ids here. */
export interface FindDeeds {
  /** Looks for text in a tab's page; asked again for the same text, goes on to the next place. */
  find(tabId: TabId, text: string, forward: boolean): void;
  /** Stops looking and takes the marks away. What was found last may stay selected. */
  stop(tabId: TabId, keepSelection: boolean): void;
  /**
   * The text the whole machine is looking for: what was last searched for
   * in any program, or picked out with Use Selection for Find (⌘E).
   */
  sharedText?(): Promise<string>;
}

/**
 * Find in page. The bar is Yozora's own, in the overlay; what it drives is
 * Chromium's finder for the tab
 * on screen, which marks the page and counts what it finds.
 *
 * On a Mac the text being looked for is everybody's: what was searched for
 * in any program, or picked out with Use Selection for Find, is what the
 * next search anywhere begins with. The browser writes what the bar looks
 * for into that text (not from a private window), so the text is read
 * before the bar looks for anything: looking first would put the bar's old
 * text over what was picked out.
 */
export class TabFinder {
  /** The last thing searched for, offered again the next time the bar opens. */
  private lastQuery = '';
  /**
   * The machine's shared find text as the bar last knew it: read, or
   * written by the bar's own search. What differs from it is news.
   */
  private shared = '';
  /** Counts what the user has typed, to tell whether they typed while something was awaited. */
  private typed = 0;

  constructor(
    private readonly store: Store,
    private readonly deeds: FindDeeds,
  ) {
    // The bar belongs to one tab; when the window moves to another, it goes.
    store.subscribe((state) => {
      const window = state.windows[WINDOW_ID];
      if (window?.find && window.activeTabId !== window.find.tabId) this.close();
    });
  }

  /**
   * Opens the bar, or brings the keyboard back to it if it is open already.
   * `forward` is the way the first look goes: backwards when the bar was
   * opened by the key for the place before.
   */
  open(forward = true): void {
    const window = this.store.state.windows[WINDOW_ID];
    const tabId = window?.activeTabId;
    if (!window || !tabId) return;
    const fresh = window.find?.tabId !== tabId;
    this.store.update((draft) => {
      const target = draft.windows[WINDOW_ID];
      if (!target) return;
      if (target.find?.tabId === tabId) target.find.focusRequest += 1;
      else {
        target.find = {
          tabId,
          query: this.lastQuery,
          matches: 0,
          current: 0,
          focusRequest: 0,
          replaced: 0,
        };
      }
    });
    // What the machine is looking for, if that is news; else, in a bar that
    // has only just opened, what the bar looked for last.
    this.withNews(tabId, (news, typed) => {
      if (news !== null) this.take(news, forward);
      // Typed in meanwhile: that has looked for it already, and looking for
      // the same text again would go on to the next place it stands.
      else if (fresh && this.lastQuery && !typed) this.look(tabId, this.lastQuery, forward);
    });
  }

  /**
   * Reads the machine's shared find text and says whether it is news: text
   * picked out in the page with Use Selection for Find, or searched for in
   * another program, since the bar last knew it. `then` is told the text,
   * or `null` if there is nothing new, or if the bar has been typed in
   * while the text was read: what the user types is not to be replaced.
   * It is told that too (`typed`). It is not called if the bar has gone.
   */
  private withNews(tabId: TabId, then: (news: string | null, typed: boolean) => void): void {
    const read = this.deeds.sharedText;
    if (!read) {
      then(null, false);
      return;
    }
    const typed = this.typed;
    void read()
      .catch(() => '')
      .then((text) => {
        const find = this.store.state.windows[WINDOW_ID]?.find;
        if (find?.tabId !== tabId) return;
        const news = text !== '' && text !== this.shared;
        if (text) this.shared = text;
        const typedMeanwhile = typed !== this.typed;
        then(news && !typedMeanwhile && find.query !== text ? text : null, typedMeanwhile);
      });
  }

  /**
   * Has the bar look for text that came from outside it, and show it in its
   * field. `forward` is the way that was asked for: the key for the place
   * before, pressed after picking a word out, looks backwards for it.
   */
  private take(text: string, forward: boolean): void {
    const find = this.store.state.windows[WINDOW_ID]?.find;
    if (!find) return;
    this.lastQuery = text;
    this.store.update((draft) => {
      const target = draft.windows[WINDOW_ID]?.find;
      if (!target) return;
      target.query = text;
      // The bar keeps its own copy of what is typed, and takes this over.
      target.replaced += 1;
    });
    this.look(find.tabId, text, forward);
  }

  /**
   * Has the browser look for text. That makes it the machine's text too
   * (not from a private window), so what the machine has is read back
   * afterwards: it is then no news the next time.
   */
  private look(tabId: TabId, text: string, forward: boolean): void {
    this.deeds.find(tabId, text, forward);
    const read = this.deeds.sharedText;
    if (!read) return;
    void read()
      .catch(() => '')
      .then((now) => {
        if (now) this.shared = now;
      });
  }

  /** Searches as the user types. Nothing typed clears the marks. */
  search(query: string): void {
    const find = this.store.state.windows[WINDOW_ID]?.find;
    if (!find) return;
    this.typed += 1;
    this.lastQuery = query;
    this.store.update((draft) => {
      const target = draft.windows[WINDOW_ID]?.find;
      if (!target) return;
      target.query = query;
      if (!query) {
        target.matches = 0;
        target.current = 0;
      }
    });
    if (query) this.look(find.tabId, query, true);
    else this.deeds.stop(find.tabId, false);
  }

  /**
   * Goes to the next place found, or the one before. Opens the bar if it is
   * not open. Text that was picked out with Use Selection for Find since
   * the bar last looked is looked for first, as the keys are used on a Mac:
   * pick a word, then go to the next place it stands.
   */
  step(forward: boolean): void {
    const find = this.store.state.windows[WINDOW_ID]?.find;
    if (!find) {
      this.open(forward);
      return;
    }
    const tabId = find.tabId;
    this.withNews(tabId, (news, typed) => {
      if (news !== null) {
        this.take(news, forward);
        return;
      }
      // Typed in meanwhile: see `open`.
      if (typed) return;
      const query = this.store.state.windows[WINDOW_ID]?.find?.query;
      if (query) this.look(tabId, query, forward);
    });
  }

  close(): void {
    const find = this.store.state.windows[WINDOW_ID]?.find;
    if (!find) return;
    // What was found last stays selected, as in other browsers: handy for
    // copying it, or for following a link that was found.
    this.deeds.stop(find.tabId, true);
    this.store.update((draft) => {
      const target = draft.windows[WINDOW_ID];
      if (target) target.find = null;
    });
  }

  /** The browser's word on how a search stands. */
  result(tabId: TabId, matches: number, current: number): void {
    if (this.store.state.windows[WINDOW_ID]?.find?.tabId !== tabId) return;
    this.store.update((draft) => {
      const target = draft.windows[WINDOW_ID]?.find;
      if (!target || target.tabId !== tabId) return;
      target.matches = matches;
      target.current = current;
    });
  }
}
