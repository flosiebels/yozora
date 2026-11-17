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
  it('takes downloads as the browser gives them, in plain numbers', () => {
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

  it('keeps a name to a length, and gives one to a file that has none', () => {
    const [long, none] = readDownloads([
      { ...done, name: 'x'.repeat(500) },
      { ...done, id: 'c', name: '' },
    ]);
    expect(long?.filename.length).toBe(120);
    expect(none?.filename).toBe('Download');
  });

  it('leaves out one named twice, and takes a state it does not know for a failure', () => {
    const read = readDownloads([done, { ...done, name: 'again' }, { ...done, id: 'z', state: 9 }]);
    expect(read.map((download) => [download.id, download.status])).toEqual([
      ['a', 'completed'],
      ['z', 'failed'],
    ]);
  });
});

describe('followDownloads', () => {
  it('keeps the list the browser has, newest first, and follows it', async () => {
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

describe('the menu of the downloads button', () => {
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

  it('has the browser look for the files first, and lists what it then says', async () => {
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

  it('writes a name with an "&" in it so that the menu shows it', async () => {
    const { shown } = await setUp(null, [{ ...done, name: 'R&D.pdf' }]);
    expect(shown[0]?.[0]?.label).toBe('R&&D.pdf');
  });

  it('lists the latest by name, and says how far a running one has come', async () => {
    const { shown } = await setUp(null);
    expect(shown[0]?.map((item) => [item.label, item.enabled])).toEqual([
      ['film.mp4 (25%)', false],
      ['report.pdf', true],
      ['', false],
      ['Show Latest in Finder', true],
      ['Show All Downloads', true],
    ]);
  });

  it('opens a file that is all there', async () => {
    const { handler } = await setUp('report.pdf');
    expect(handler.openDownload).toHaveBeenCalledWith('a');
  });

  it('shows the latest finished file in the Finder', async () => {
    const { handler } = await setUp('Show Latest in Finder');
    expect(handler.showDownloadInFolder).toHaveBeenCalledWith('a');
  });

  it("goes to the browser's page of all of them", async () => {
    const { showAll, handler } = await setUp('Show All Downloads');
    expect(showAll).toHaveBeenCalled();
    expect(handler.openDownload).not.toHaveBeenCalled();
  });
});
