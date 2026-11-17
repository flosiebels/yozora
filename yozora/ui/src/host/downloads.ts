import type { ShellHandlerRemote } from 'chromium:shell-interface';
import type { Store } from '@model/state/store';
import type { Download, DownloadStatus } from '@model/types';

/** A download as the browser gives it. */
export interface BrowserDownload {
  id: string;
  name: string;
  /** `Download_State`: in progress, complete, cancelled, failed, in that order. */
  state: number;
  receivedBytes: bigint | number;
  totalBytes: bigint | number;
  canOpen: boolean;
}

/** What following the downloads needs of the browser. */
export interface DownloadDeeds {
  read(): Promise<BrowserDownload[]>;
  /** Hears that a download began, came further, ended or was taken off the list. */
  onChanged(listener: () => void): void;
}

const STATUS: DownloadStatus[] = ['progressing', 'completed', 'cancelled', 'failed'];
/** A file can be called anything by the site it comes from. */
const MAX_NAME = 120;

const bytes = (value: bigint | number): number => {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? count : 0;
};

/** The browser's downloads, as the interface keeps them. */
export function readDownloads(given: readonly BrowserDownload[]): Download[] {
  const downloads: Download[] = [];
  const seen = new Set<string>();
  for (const one of given) {
    if (typeof one?.id !== 'string' || !one.id || seen.has(one.id)) continue;
    seen.add(one.id);
    const name = typeof one.name === 'string' ? one.name.replace(/\s+/g, ' ').trim() : '';
    downloads.push({
      id: one.id,
      filename: name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name || 'Download',
      status: STATUS[one.state] ?? 'failed',
      receivedBytes: bytes(one.receivedBytes),
      totalBytes: bytes(one.totalBytes),
      canOpen: one.canOpen === true,
    });
  }
  return downloads;
}

/**
 * Keeps the state's list of downloads: the files the browser has fetched most
 * lately. The browser fetches and keeps them, and shows each in a bubble over
 * the page as it arrives; that bubble goes away and has no button in a Yozora
 * window to bring it back. The sidebar's button is that way back, and it
 * draws from this.
 */
export function followDownloads(store: Store, deeds: DownloadDeeds): void {
  let asked = 0;
  const refresh = async () => {
    asked += 1;
    const mine = asked;
    const downloads = readDownloads(await deeds.read().catch(() => [] as BrowserDownload[]));
    if (mine !== asked) return;
    const order = downloads.map((download) => download.id);
    const { state } = store;
    if (
      JSON.stringify(order) === JSON.stringify(state.downloadOrder) &&
      JSON.stringify(downloads) === JSON.stringify(order.map((id) => state.downloads[id]))
    ) {
      return;
    }
    store.update((draft) => {
      draft.downloads = Object.fromEntries(downloads.map((download) => [download.id, download]));
      draft.downloadOrder = order;
    });
  };
  deeds.onChanged(() => void refresh());
  void refresh();
}

/** How far a running download has come, for a line of a menu. */
function progressOf(download: Download): string {
  if (download.totalBytes <= 0) return 'downloading';
  return `${Math.min(99, Math.floor((download.receivedBytes / download.totalBytes) * 100))}%`;
}

/** The most downloads the sidebar's menu lists; the browser's own page has them all. */
const MENU_ROWS = 8;
/**
 * How long the browser is given to look whether the files are still where
 * they were put, before the menu is made: it looks on the disk, off to one
 * side, and says what it found as a change to a download.
 */
const LOOK_MS = 200;

/**
 * The menu behind the sidebar's downloads button: the latest downloads by
 * name, each opening its file, and the way to the browser's page of all of
 * them. A file that is still arriving, or did not arrive, says so and cannot
 * be opened; neither can one that has been moved or deleted since.
 *
 * Whether a file is still there is asked when the menu is: moving a file in
 * the Finder is no change to a download, so nothing else would say. The
 * list is then read from the browser, not taken from the state, which may
 * not have caught up.
 */
export async function showDownloadsMenu(
  store: Store,
  handler: Pick<
    ShellHandlerRemote,
    'showMenu' | 'openDownload' | 'showDownloadInFolder' | 'lookForMissingDownloads'
  >,
  showAll: () => void,
  read: () => Promise<readonly BrowserDownload[]>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<void> {
  handler.lookForMissingDownloads();
  await wait(LOOK_MS);
  const { state } = store;
  const known = state.downloadOrder
    .map((id) => state.downloads[id])
    .filter((download): download is Download => download !== undefined);
  const downloads = (
    await read()
      .then(readDownloads)
      .catch(() => known)
  ).slice(0, MENU_ROWS);
  const note = (download: Download) =>
    download.status === 'progressing'
      ? ` (${progressOf(download)})`
      : download.status === 'failed'
        ? ' (failed)'
        : download.status === 'cancelled'
          ? ' (cancelled)'
          : download.canOpen
            ? ''
            : ' (moved or deleted)';
  const latest = downloads.find((download) => download.canOpen);
  const items = [
    ...downloads.map((download) => ({
      id: `open ${download.id}`,
      // A name may have an "&" in it, which a menu takes for the mark of a
      // key and leaves out: written twice, it is shown once.
      label: `${download.filename.replaceAll('&', '&&')}${note(download)}`,
      enabled: download.canOpen,
      checked: false,
    })),
    ...(downloads.length > 0 ? [{ id: '', label: '', enabled: false, checked: false }] : []),
    ...(latest
      ? [{ id: `show ${latest.id}`, label: 'Show Latest in Finder', enabled: true, checked: false }]
      : []),
    { id: 'all', label: 'Show All Downloads', enabled: true, checked: false },
  ];
  const { chosen } = await handler.showMenu(items);
  if (!chosen) return;
  if (chosen === 'all') showAll();
  else if (chosen.startsWith('open ')) handler.openDownload(chosen.slice('open '.length));
  else if (chosen.startsWith('show ')) handler.showDownloadInFolder(chosen.slice('show '.length));
}
