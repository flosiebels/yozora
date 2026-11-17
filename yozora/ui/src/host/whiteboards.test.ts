import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, WINDOW_ID } = await import('./state');
const { Whiteboards } = await import('./whiteboards');
const { MAX_ITEMS } = await import('@model/whiteboard');

/** The browser's keeping of whiteboards: files by name, and what was asked of it. */
function browser(files: Record<string, string> = {}) {
  let next = 0;
  let now = 1000;
  let told: () => void = () => {};
  const deeds = {
    files,
    captured: [] as unknown[][],
    size: { width: 400, height: 300 },
    tells: 0,
    read: async () => Object.values(files),
    write: vi.fn(async (id: string, text: string) => {
      files[id] = text;
      return true;
    }),
    remove: vi.fn(async (id: string) => {
      delete files[id];
      return true;
    }),
    capture: vi.fn(async (...asked: unknown[]) => {
      deeds.captured.push(asked);
      return deeds.size;
    }),
    tell: () => {
      deeds.tells += 1;
    },
    onTold: (listener: () => void) => {
      told = listener;
    },
    /** Another window says the whiteboards have changed. */
    elsewhere: () => told(),
    newId: () => {
      next += 1;
      return `n${next}`;
    },
    now: () => {
      now += 10;
      return now;
    },
  };
  return deeds;
}

const tab = (url: string, title = 'A page') => ({ ...createTabRecord('t_a', 0), url, title });
const note = (id: string) => ({
  id,
  kind: 'note' as const,
  x: 10,
  y: 20,
  width: 200,
  height: 160,
  text: '',
  color: '#f5d547',
});
const settle = () => new Promise((done) => setTimeout(done, 0));

describe('whiteboards', () => {
  let store: Store;
  beforeEach(() => {
    store = new Store(createStartingState());
  });

  it('reads what is kept, lists it last changed first, and leaves out what is no whiteboard', async () => {
    const kept = browser({
      a: JSON.stringify({ id: 'a', profileId: 'default', name: 'Trip', items: [], updatedAt: 5 }),
      b: JSON.stringify({ id: 'b', profileId: 'default', name: 'Work', items: [], updatedAt: 9 }),
      c: 'not json',
      d: JSON.stringify({ id: '../up', profileId: 'default', name: 'Bad' }),
    });
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    expect(store.state.whiteboards).toEqual([
      { id: 'b', name: 'Work', updatedAt: 9, count: 0 },
      { id: 'a', name: 'Trip', updatedAt: 5, count: 0 },
    ]);
    expect(whiteboards.get('a')?.name).toBe('Trip');
    expect(whiteboards.get('c')).toBeNull();
  });

  it('makes a whiteboard, keeps it, and tells the other windows', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    const made = whiteboards.create('  Reading   list ');
    expect(made).toMatchObject({ id: 'n1', name: 'Reading list', items: [] });
    await settle();
    expect(JSON.parse(kept.files.n1 ?? '{}')).toMatchObject({ id: 'n1', name: 'Reading list' });
    expect(kept.tells).toBe(1);
    expect(store.state.whiteboards.map((one) => one.name)).toEqual(['Reading list']);
  });

  it('keeps what its page sends, with what a whiteboard may not hold left out', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    const made = whiteboards.create();
    const items = [
      {
        id: 'i1',
        kind: 'text',
        x: 10,
        y: 20,
        width: 200,
        height: 25,
        text: 'hello',
        color: 'ink',
        scale: 'm',
      },
      { id: 'i2', kind: 'link', x: 0, y: 0, width: 280, url: 'javascript:alert(1)', title: 'x' },
      { id: '../x', kind: 'text', x: 0, y: 0, width: 200, text: 'no', color: 'ink' },
      {
        id: 'i3',
        kind: 'capture',
        x: 0,
        y: 0,
        width: 50,
        height: 50,
        image: '../../etc/passwd',
        url: 'https://a.example/',
        title: '',
      },
    ];
    // It answers with the time of the change, which is what the list then says.
    const { updatedAt: at, items: more } = whiteboards.save(made?.id ?? '', {
      name: 'Notes',
      items: items as never,
    });
    expect(at).toBeGreaterThan(0);
    expect(more).toBeNull();
    await settle();
    const file = JSON.parse(kept.files.n1 ?? '{}');
    expect(file.name).toBe('Notes');
    expect(file.items).toEqual([items[0]]);
    expect(store.state.whiteboards[0]).toMatchObject({ name: 'Notes', count: 1 });
    expect(store.state.whiteboards[0]?.updatedAt).toBe(at);
    expect(whiteboards.save('nowhere', { items: [] })).toEqual({ updatedAt: 0, items: null });
  });

  it('takes a whiteboard away, with its file', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    const made = whiteboards.create();
    await settle();
    whiteboards.remove(made?.id ?? '');
    await settle();
    expect(kept.remove).toHaveBeenCalledWith('n1');
    expect(store.state.whiteboards).toEqual([]);
    expect(whiteboards.get('n1')).toBeNull();
  });

  it('puts a page on the whiteboard changed last, as a card, below what is there', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    // With no whiteboard yet, one is made for it.
    const put = { name: 'Untitled Whiteboard', full: false };
    expect(whiteboards.addPage(tab('https://a.example/one', 'One'))).toEqual(put);
    expect(whiteboards.addPage(tab('https://a.example/two', 'Two'))).toEqual(put);
    const [first, second] = whiteboards.get('n1')?.items ?? [];
    expect(first).toMatchObject({ kind: 'link', url: 'https://a.example/one', title: 'One' });
    expect(second).toMatchObject({ kind: 'link', url: 'https://a.example/two' });
    expect((second as { y: number }).y).toBeGreaterThan((first as { y: number }).y);
    // Not a page of the browser's own, which a card could not lead back to.
    expect(whiteboards.addPage(tab('chrome://settings/'))).toBeNull();
    expect(whiteboards.get('n1')?.items).toHaveLength(2);
  });

  it('takes a picture of a part of a page and puts it on the whiteboard, at the size it was taken', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    whiteboards.create('Board');
    const part = { x: 10, y: 20, width: 400, height: 300 };
    expect(await whiteboards.capture(tab('https://a.example/', 'A'), 'c7', part)).toEqual({
      name: 'Board',
      full: false,
    });
    expect(kept.captured).toEqual([['c7', part, 'n1', 'n2.png']]);
    expect(whiteboards.get('n1')?.items.at(-1)).toMatchObject({
      kind: 'capture',
      image: 'n2.png',
      width: 400,
      height: 300,
      url: 'https://a.example/',
    });
  });

  it('puts a very wide picture on the board smaller, in the same shape', async () => {
    const kept = browser();
    kept.size = { width: 1280, height: 800 };
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    await whiteboards.capture(tab('https://a.example/'), 'c7', null);
    expect(whiteboards.get('n1')?.items.at(-1)).toMatchObject({ width: 640, height: 400 });
  });

  it('adds nothing when no picture could be taken', async () => {
    const kept = browser();
    kept.size = { width: 0, height: 0 };
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    whiteboards.create();
    expect(await whiteboards.capture(tab('https://a.example/'), 'c7', null)).toBeNull();
    expect(whiteboards.get('n1')?.items).toEqual([]);
  });

  it('does not bring back a whiteboard deleted while a picture of a page was taken', async () => {
    const kept = browser();
    let taken: (size: { width: number; height: number }) => void = () => {};
    kept.capture.mockImplementationOnce(() => new Promise((resolve) => (taken = resolve)));
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    whiteboards.create('Board');
    const asked = whiteboards.capture(tab('https://a.example/'), 'c7', null);
    await Promise.resolve();
    whiteboards.remove('n1');
    taken({ width: 400, height: 300 });
    expect(await asked).toBeNull();
    expect(whiteboards.get('n1')).toBeNull();
  });

  it('reads the whiteboards again when another window says they have changed', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    kept.files.z = JSON.stringify({
      id: 'z',
      profileId: 'default',
      name: 'Elsewhere',
      items: [],
      updatedAt: 1,
    });
    kept.elsewhere();
    await settle();
    expect(store.state.whiteboards.map((one) => one.name)).toEqual(['Elsewhere']);
  });

  it('takes no picture for a whiteboard that is full, and puts no card on it', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    const made = whiteboards.create('Full');
    whiteboards.save(made?.id ?? '', {
      items: Array.from({ length: MAX_ITEMS }, (_, index) => note(`i${index}`)),
    });
    const full = { name: 'Full', full: true };
    expect(await whiteboards.capture(tab('https://a.example/'), 'c7', null)).toEqual(full);
    // The browser was not asked: a picture taken would be a file of nothing.
    expect(kept.capture).not.toHaveBeenCalled();
    expect(whiteboards.addPage(tab('https://a.example/'))).toEqual(full);
    expect(whiteboards.get('n1')?.items).toHaveLength(MAX_ITEMS);
  });

  it('keeps what was put on a whiteboard while its page had a change of its own waiting', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    const made = whiteboards.create('Board');
    const id = made?.id ?? '';
    const first = whiteboards.save(id, { items: [note('a'), note('b')], known: 0, had: [] });
    // The page knows the board as it then was. A card is put on it from the
    // window, and the page, not knowing of it, sends a change of its own: b
    // taken off, c put on.
    whiteboards.addPage(tab('https://a.example/', 'A'));
    const card = whiteboards.get(id)?.items.at(-1);
    expect(card).toMatchObject({ kind: 'link' });
    const saved = whiteboards.save(id, {
      items: [note('a'), note('c')],
      known: first.updatedAt,
      had: ['a', 'b', 'c'],
    });
    // Both are on the board, and the page is answered with all of it.
    expect(whiteboards.get(id)?.items.map((item) => item.id)).toEqual(['a', 'c', card?.id]);
    expect(saved.items).toEqual(whiteboards.get(id)?.items);
    expect(saved.updatedAt).toBe(whiteboards.get(id)?.updatedAt);
    // A page that knows the board as it is takes things off it as before.
    const after = whiteboards.save(id, {
      items: [note('a')],
      known: saved.updatedAt,
      had: ['a', 'c', card?.id ?? ''],
    });
    expect(after.items).toBeNull();
    expect(whiteboards.get(id)?.items.map((item) => item.id)).toEqual(['a']);
  });

  it('answers a page that sends only a name with what was put on the board meanwhile', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    const made = whiteboards.create('Board');
    const id = made?.id ?? '';
    const first = whiteboards.save(id, { items: [note('a')], known: 0, had: [] });
    expect(whiteboards.save(id, { name: 'Named', known: first.updatedAt }).items).toBeNull();
    whiteboards.addPage(tab('https://a.example/', 'A'));
    const saved = whiteboards.save(id, { name: 'Again', known: first.updatedAt });
    expect(saved.items).toHaveLength(2);
    expect(whiteboards.get(id)).toMatchObject({ name: 'Again' });
    expect(whiteboards.get(id)?.items).toHaveLength(2);
  });

  it('never says a whiteboard was changed before the time it had', async () => {
    const kept = browser();
    // A clock that is behind the one the whiteboard was last changed by.
    kept.now = () => 500;
    kept.files.a = JSON.stringify({
      id: 'a',
      profileId: 'default',
      name: 'Trip',
      items: [],
      updatedAt: 9000,
    });
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    whiteboards.addPage(tab('https://a.example/'));
    expect(whiteboards.get('a')?.updatedAt).toBe(9001);
    await whiteboards.capture(tab('https://a.example/'), 'c7', null);
    expect(whiteboards.get('a')?.updatedAt).toBe(9002);
    expect(whiteboards.save('a', { name: 'Journey' }).updatedAt).toBe(9003);
  });

  it('says once that a whiteboard could not be written, and again only after it could', async () => {
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    const made = whiteboards.create('Board');
    const id = made?.id ?? '';
    await settle();
    const said = () => store.state.windows[WINDOW_ID]?.toasts.map((one) => one.message) ?? [];
    const clear = () =>
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.toasts = [];
      });
    expect(said()).toEqual([]);
    expect(store.state.whiteboards[0]?.unsaved).toBeUndefined();

    // The browser writes no file larger than it has set, and says so by not doing it.
    kept.write.mockImplementation(async () => false);
    whiteboards.save(id, { items: [note('a')] });
    await settle();
    expect(said()).toEqual(['“Board” could not be saved: it is too large, or the disk is full']);
    expect(store.state.whiteboards[0]).toMatchObject({ unsaved: true, count: 1 });
    // The other windows are not told of a change that is in no file.
    expect(kept.tells).toBe(1);
    clear();
    whiteboards.save(id, { items: [note('a'), note('b')] });
    await settle();
    expect(said()).toEqual([]);
    // What could not be written is still what this window has.
    expect(whiteboards.get(id)?.items).toHaveLength(2);

    // A write that throws is one that was not done.
    kept.write.mockImplementation(async () => {
      throw new Error('gone');
    });
    whiteboards.save(id, { items: [] });
    await settle();
    expect(said()).toEqual([]);

    kept.write.mockImplementation(async () => true);
    whiteboards.save(id, { items: [note('a')] });
    await settle();
    expect(store.state.whiteboards[0]?.unsaved).toBeUndefined();
    kept.write.mockImplementation(async () => false);
    whiteboards.save(id, { items: [] });
    await settle();
    expect(said()).toHaveLength(1);
  });

  it('keeps its own newer change when the files are read while it is being written', async () => {
    const board = (updatedAt: number, name: string) =>
      JSON.stringify({ id: 'a', profileId: 'default', name, items: [], updatedAt });
    const kept = browser({ a: board(5, 'Trip') });
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    // The files as another window's word of a change finds them: read before
    // this window's change is written, answered after.
    let answer: (texts: string[]) => void = () => {};
    kept.read = () => new Promise<string[]>((done) => (answer = done));
    kept.elsewhere();
    const { updatedAt } = whiteboards.save('a', { name: 'Journey' });
    answer([board(5, 'Trip')]);
    await settle();
    expect(whiteboards.get('a')).toMatchObject({ name: 'Journey', updatedAt });
    expect(store.state.whiteboards[0]).toMatchObject({ name: 'Journey' });

    // What is newer in the files than here is taken.
    kept.read = async () => [board(updatedAt + 50, 'Elsewhere')];
    kept.elsewhere();
    await settle();
    expect(whiteboards.get('a')).toMatchObject({ name: 'Elsewhere' });
  });

  it('keeps a whiteboard it has just made, and not one it is taking away, when the files are read meanwhile', async () => {
    const old = JSON.stringify({ id: 'z', profileId: 'default', name: 'Old', items: [] });
    const kept = browser({ z: old });
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    // Neither the new file nor the taking away has reached the files that are read.
    let answer: (texts: string[]) => void = () => {};
    kept.read = () => new Promise<string[]>((done) => (answer = done));
    let written: (done: boolean) => void = () => {};
    kept.write.mockImplementation(() => new Promise<boolean>((done) => (written = done)));
    let removed: (done: boolean) => void = () => {};
    kept.remove.mockImplementation(() => new Promise<boolean>((done) => (removed = done)));
    kept.elsewhere();
    const made = whiteboards.create('New');
    whiteboards.remove('z');
    answer([old]);
    await settle();
    expect(store.state.whiteboards.map((one) => one.name)).toEqual(['New']);
    expect(whiteboards.get(made?.id ?? '')).not.toBeNull();
    written(true);
    removed(true);
    await settle();
    // Once both are done, the files are what there is: one taken away elsewhere goes.
    kept.read = async () => [];
    kept.elsewhere();
    await settle();
    expect(store.state.whiteboards).toEqual([]);
  });

  it('keeps nothing in a private window', async () => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.kind = 'private';
    });
    const kept = browser();
    const whiteboards = new Whiteboards(store, kept);
    await whiteboards.start();
    expect(whiteboards.create()).toBeNull();
    expect(whiteboards.addPage(tab('https://a.example/'))).toBeNull();
    await settle();
    expect(kept.write).not.toHaveBeenCalled();
  });
});
