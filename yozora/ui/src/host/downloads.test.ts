import type { MenuItem } from 'chromium:shell-interface';
import { Store } from '@model/state/store';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserDownload } from './downloads';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState } = await import('./state');
const { followDownloads, readDownloads, showDownloadsMenu } = await import('./downloads');

const done: BrowserDownload = {
  id: 'a',
  name: 'report.pdf',
  state: 1,
  receivedBytes: 2048n,
  totalBytes: 2048n,
  canOpen: true,
};
const running: BrowserDownload = {
  id: 'b',
  name: 'film.mp4',
  state: 0,
  receivedBytes: 250n,
  totalBytes: 1000n,
  canOpen: false,
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('readDownloads', () => {
  it('reads downloads from the browser as plain numbers', () => {
    expect(readDownloads([done, running])).toEqual([
      {
        id: 'a',
        filename: 'report.pdf',
        status: 'completed',
        receivedBytes: 2048,
        totalBytes: 2048,
        canOpen: true,
      },
      {
        id: 'b',
        filename: 'film.mp4',
        status: 'progressing',
        receivedBytes: 250,
        totalBytes: 1000,
        canOpen: false,
      },
    ]);
  });

  it('shortens long names and names files that have none', () => {
    const [long, none] = readDownloads([
      { ...done, name: 'x'.repeat(500) },
      { ...done, id: 'c', name: '' },
    ]);
    expect(long?.filename.length).toBe(120);
    expect(none?.filename).toBe('Download');
  });

  it('drops duplicates and treats an unknown state as failed', () => {
    const read = readDownloads([done, { ...done, name: 'again' }, { ...done, id: 'z', state: 9 }]);
    expect(read.map((download) => [download.id, download.status])).toEqual([
      ['a', 'completed'],
      ['z', 'failed'],
    ]);
  });
});

describe('followDownloads', () => {
  it("keeps the browser's list newest first and keeps it up to date", async () => {
    const store = new Store(createStartingState());
    const list = [running, done];
    let changed: () => void = () => {};
    followDownloads(store, {
      read: async () => list,
      onChanged: (listener) => {
        changed = listener;
      },
    });
    await settle();
    expect(store.state.downloadOrder).toEqual(['b', 'a']);
    expect(store.state.downloads.b?.status).toBe('progressing');

    list[0] = { ...running, state: 1, receivedBytes: 1000n, canOpen: true };
    changed();
    await settle();
    expect(store.state.downloads.b).toMatchObject({ status: 'completed', canOpen: true });

    // One taken off the browser's list is gone here too.
    list.pop();
    changed();
    await settle();
    expect(store.state.downloadOrder).toEqual(['b']);
    expect(store.state.downloads.a).toBeUndefined();
  });
});

describe('downloads button menu', () => {
  const setUp = async (pick: string | null, now: BrowserDownload[] = [running, done]) => {
    const store = new Store(createStartingState());
    followDownloads(store, { read: async () => [running, done], onChanged: () => {} });
    await settle();
    const shown: MenuItem[][] = [];
    const steps: string[] = [];
    const handler = {
      showMenu: (items: MenuItem[]) => {
        shown.push(items);
        return Promise.resolve({ chosen: items.find((item) => item.label === pick)?.id ?? null });
      },
      openDownload: vi.fn(),
      showDownloadInFolder: vi.fn(),
      lookForMissingDownloads: vi.fn(() => void steps.push('look')),
    };
    const showAll = vi.fn();
    await showDownloadsMenu(
      store,
      handler,
      showAll,
      async () => {
        steps.push('read');
        return now;
      },
      async () => void steps.push('wait'),
    );
    return { shown, handler, showAll, steps };
  };

  it('asks the browser to check the files first, then lists what it reports', async () => {
    // Deleted in the Finder since: the state does not know, the browser does
    // once it has looked.
    const { shown, steps } = await setUp(null, [running, { ...done, canOpen: false }]);
    expect(steps).toEqual(['look', 'wait', 'read']);
    expect(shown[0]?.map((item) => [item.label, item.enabled])).toEqual([
      ['film.mp4 (25%)', false],
      ['report.pdf (moved or deleted)', false],
      ['', false],
      ['Show All Downloads', true],
    ]);
  });

  it('escapes "&" in names so the menu shows it', async () => {
    const { shown } = await setUp(null, [{ ...done, name: 'R&D.pdf' }]);
    expect(shown[0]?.[0]?.label).toBe('R&&D.pdf');
  });

  it('lists the latest downloads by name with the progress of running ones', async () => {
    const { shown } = await setUp(null);
    expect(shown[0]?.map((item) => [item.label, item.enabled])).toEqual([
      ['film.mp4 (25%)', false],
      ['report.pdf', true],
      ['', false],
      ['Show Latest in Finder', true],
      ['Show All Downloads', true],
    ]);
  });

  it('opens a completed file', async () => {
    const { handler } = await setUp('report.pdf');
    expect(handler.openDownload).toHaveBeenCalledWith('a');
  });

  it('shows the latest completed file in Finder', async () => {
    const { handler } = await setUp('Show Latest in Finder');
    expect(handler.showDownloadInFolder).toHaveBeenCalledWith('a');
  });

  it("opens the browser's downloads page", async () => {
    const { showAll, handler } = await setUp('Show All Downloads');
    expect(showAll).toHaveBeenCalled();
    expect(handler.openDownload).not.toHaveBeenCalled();
  });
});
