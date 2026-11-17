import type { Store } from '@model/state/store';
import { NO_INDICATORS, type TabId, type TabIndicators } from '@model/types';
import { WINDOW_ID } from './ids';

/** The indicators as the browser gives them. */
export interface BrowserIndicators {
  popupsBlocked: boolean;
  camera: boolean;
  microphone: boolean;
  zoomPercent: number;
  zoomed: boolean;
}

/** What following the indicators needs of the browser. */
export interface IndicatorDeeds {
  /** Chromium's id for a tab, or `null` for one that has no tab there now. */
  chromiumId(tabId: TabId): string | null;
  read(chromiumId: string): Promise<BrowserIndicators>;
  /** Hears that what is shown about a page of this window may have changed. */
  onChanged(listener: () => void): void;
}

/** The indicators as the interface shows them. */
export function readIndicators(given: BrowserIndicators | undefined): TabIndicators {
  const zoom = Math.round(Number(given?.zoomPercent));
  return {
    popupsBlocked: given?.popupsBlocked === true,
    camera: given?.camera === true,
    microphone: given?.microphone === true,
    // Chromium zooms between a quarter and five times the size.
    zoom: Number.isFinite(zoom) && zoom >= 25 && zoom <= 500 ? zoom : 100,
    zoomed: given?.zoomed === true,
  };
}

/**
 * Keeps what an address bar shows about the page in front: that pop-ups
 * were blocked on it, that it is using the camera or the microphone, that
 * it is shown larger or smaller. Chromium shows these in its address bar,
 * which a Yozora window does not have; the browser says what they are for
 * a tab, and says when to ask again.
 */
export function followIndicators(store: Store, deeds: IndicatorDeeds): void {
  const set = (indicators: TabIndicators) => {
    const now = store.state.windows[WINDOW_ID]?.indicators;
    if (!now || JSON.stringify(now) === JSON.stringify(indicators)) return;
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.indicators = indicators;
    });
  };

  // Only the answer to the latest question counts.
  let asked = 0;
  const refresh = async () => {
    asked += 1;
    const mine = asked;
    const tabId = store.state.windows[WINDOW_ID]?.activeTabId ?? null;
    const chromiumId = tabId ? deeds.chromiumId(tabId) : null;
    if (!chromiumId) {
      set(NO_INDICATORS);
      return;
    }
    const given = await deeds.read(chromiumId).catch(() => undefined);
    if (mine === asked) set(readIndicators(given));
  };

  // Another tab in front, or the one in front given a page, gone elsewhere,
  // or done loading: a page is shown at the size chosen for its site only
  // once it is there, and the browser does not say when that is.
  let known = '';
  store.subscribe((state) => {
    const tab = state.tabs[state.windows[WINDOW_ID]?.activeTabId ?? ''];
    const key = `${tab?.id ?? ''} ${tab ? (deeds.chromiumId(tab.id) ?? '') : ''} ${tab?.url ?? ''} ${tab?.status ?? ''}`;
    if (key === known) return;
    known = key;
    void refresh();
  });
  deeds.onChanged(() => void refresh());
  void refresh();
}
