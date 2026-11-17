import type { Rect } from '@model/layout';
import type { Store } from '@model/state/store';
import type { Tab } from '@model/types';
import {
  BOARD,
  type BoardItem,
  boardName,
  boardUrl,
  type CaptureItem,
  type LinkItem,
  MAX_ITEMS,
  nextFreeSpot,
  readItems,
  readWhiteboard,
  type Saved,
  summaryOf,
  type Whiteboard,
  type WhiteboardSummary,
  withAddedSince,
} from '@model/whiteboard';
import { WINDOW_ID } from './ids';
import { toast } from './toast';

/** What whiteboards need of the browser, which keeps them as files and takes the pictures. */
export interface WhiteboardDeeds {
  read(): Promise<string[]>;
  write(id: string, text: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  /**
   * Takes a picture of a part of a tab's page, or of all that is seen, and
   * keeps it as a picture of a whiteboard. Resolves with the size it was taken
   * at; 0 by 0 if none was taken.
   */
  capture(
    tabId: string,
    part: Rect | null,
    whiteboardId: string,
    image: string,
  ): Promise<{ width: number; height: number }>;
  /** Tells the other windows that the whiteboards have changed, and hears it from them. */
  tell?(): void;
  onTold?(listener: () => void): void;
  /** A new name for a whiteboard, an item or a picture. Random unless a test says otherwise. */
  newId?(): string;
  now?(): number;
}

/**
 * How putting something on a whiteboard went: the whiteboard it was for, and
 * whether that one is `full`, which takes nothing more.
 */
export interface Put {
  name: string;
  full: boolean;
}

const randomId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

/** The widest a picture or a card is put on the board; a picture keeps its shape. */
const WIDEST = 640;

/**
 * Whiteboards: boards to collect things on, kept between runs.
 *
 * The browser keeps each whiteboard as a file in the profile's folder and knows
 * nothing of what is in one. This reads them at a window's start, has the
 * state list them, and writes one whenever it changes: from the whiteboard's own
 * page, which sends what the board holds, and from the window, which adds
 * the page in front as a card, or a picture of a part of it.
 *
 * What comes from a page or from a file goes through `readItems` and
 * `readWhiteboard`, which keep what a whiteboard may hold and nothing else.
 */
export class Whiteboards {
  private readonly whiteboards = new Map<string, Whiteboard>();
  /**
   * The whiteboards this window has changed whose file is not known to have
   * the change: it is being written, or it could not be. Each with the count
   * of its latest write.
   */
  private readonly unwritten = new Map<string, number>();
  /** Those of them whose write failed, which was said once. */
  private readonly failed = new Set<string>();
  /** The whiteboards this window is having taken away right now. */
  private readonly removing = new Set<string>();
  private writes = 0;
  private readonly newId: () => string;
  private readonly now: () => number;

  constructor(
    private readonly store: Store,
    private readonly deeds: WhiteboardDeeds,
  ) {
    this.newId = deeds.newId ?? randomId;
    this.now = deeds.now ?? (() => Date.now());
  }

  /** Reads what is kept, and from then on hears of what other windows change. */
  async start(): Promise<void> {
    await this.load();
    this.deeds.onTold?.(() => void this.load());
  }

  private async load(): Promise<void> {
    const texts = await this.deeds.read().catch(() => []);
    const read = new Map<string, Whiteboard>();
    for (const text of texts) {
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        continue;
      }
      const whiteboard = readWhiteboard(value);
      if (whiteboard) read.set(whiteboard.id, whiteboard);
    }
    // The files were read a moment ago, and this window may have changed a
    // whiteboard since: what is newer here than in its file stays as it is
    // here, and so does one whose file is not written yet, or could not be.
    for (const [id, mine] of this.whiteboards) {
      const theirs = read.get(id);
      if (theirs ? mine.updatedAt > theirs.updatedAt : this.unwritten.has(id)) read.set(id, mine);
    }
    // One this window is taking away may still have had its file.
    for (const id of this.removing) read.delete(id);
    this.whiteboards.clear();
    for (const [id, whiteboard] of read) this.whiteboards.set(id, whiteboard);
    this.publish();
  }

  /** The list in the state: last changed first. */
  private publish(): void {
    const list: WhiteboardSummary[] = [...this.whiteboards.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
      .map((board) =>
        this.failed.has(board.id) ? { ...summaryOf(board), unsaved: true } : summaryOf(board),
      );
    if (JSON.stringify(this.store.state.whiteboards) === JSON.stringify(list)) return;
    this.store.update((draft) => {
      draft.whiteboards = list;
    });
  }

  /** Whether this window keeps whiteboards: a private one does not. */
  private kept(): boolean {
    return this.store.state.windows[WINDOW_ID]?.kind !== 'private';
  }

  private keep(whiteboard: Whiteboard): void {
    const { id } = whiteboard;
    this.whiteboards.set(id, whiteboard);
    this.publish();
    this.writes += 1;
    const write = this.writes;
    this.unwritten.set(id, write);
    void this.deeds
      .write(id, JSON.stringify(whiteboard))
      .catch(() => false)
      .then((done) => {
        if (done) {
          // Unless it was changed again since: that write says for itself.
          if (this.unwritten.get(id) === write) this.unwritten.delete(id);
          this.deeds.tell?.();
        }
        this.wrote(id, done);
      });
  }

  /**
   * A whiteboard's file was written, or could not be: the browser writes no
   * file larger than it has set, and none to a full disk. That is said once,
   * and again only after a write has gone well in between; the whiteboard's
   * page says it for as long as it is so.
   */
  private wrote(id: string, done: boolean): void {
    if (done) {
      if (this.failed.delete(id)) this.publish();
      return;
    }
    const whiteboard = this.whiteboards.get(id);
    // Taken away meanwhile, or said already.
    if (!whiteboard || this.failed.has(id)) return;
    this.failed.add(id);
    toast(
      this.store,
      `“${whiteboard.name}” could not be saved: it is too large, or the disk is full`,
    );
    this.publish();
  }

  get(id: string): Whiteboard | null {
    return this.whiteboards.get(id) ?? null;
  }

  /** Makes an empty whiteboard. `null` in a private window. */
  create(name?: string): Whiteboard | null {
    if (!this.kept()) return null;
    const at = this.now();
    const whiteboard: Whiteboard = {
      id: this.newId(),
      profileId: this.store.state.windows[WINDOW_ID]?.profileId ?? 'default',
      name: boardName(name),
      items: [],
      createdAt: at,
      updatedAt: at,
    };
    this.keep(whiteboard);
    return whiteboard;
  }

  /**
   * Takes what a whiteboard's page sends for it: another name, or what the
   * board now holds. Answers with the time it is then said to have been
   * changed, by which its page knows its own change from another's; 0 if
   * there is no such whiteboard.
   *
   * The page says with it when the whiteboard was last changed as far as it
   * knows (`known`), and the names of the items it has had on the board
   * (`had`). If the whiteboard was changed since, from this window or from
   * another, what was put on it meanwhile is kept with what the page sends
   * (see `withAddedSince`), and the page is answered with all of it. A page
   * that sends only a name is answered with what the board holds.
   */
  save(
    id: string,
    changes: { name?: unknown; items?: unknown; known?: unknown; had?: unknown },
  ): Saved {
    const whiteboard = this.whiteboards.get(id);
    if (!whiteboard || !this.kept()) return { updatedAt: 0, items: null };
    const updatedAt = Math.max(this.now(), whiteboard.updatedAt + 1);
    const sent = changes.items === undefined ? null : readItems(changes.items);
    const behind = typeof changes.known === 'number' && whiteboard.updatedAt > changes.known;
    const had = Array.isArray(changes.had)
      ? new Set(changes.had.filter((one): one is string => typeof one === 'string'))
      : null;
    const more = behind && sent && had ? withAddedSince(sent, whiteboard.items, had) : null;
    this.keep({
      ...whiteboard,
      ...(changes.name === undefined ? {} : { name: boardName(changes.name, whiteboard.name) }),
      ...(sent ? { items: more ?? sent } : {}),
      updatedAt,
    });
    return { updatedAt, items: behind && !sent ? whiteboard.items : more };
  }

  /** Takes a whiteboard away, with its pictures. */
  remove(id: string): void {
    if (!this.whiteboards.delete(id)) return;
    this.unwritten.delete(id);
    this.failed.delete(id);
    this.publish();
    this.removing.add(id);
    void this.deeds
      .remove(id)
      .then(() => this.deeds.tell?.())
      .catch(() => {})
      .finally(() => this.removing.delete(id));
  }

  /** The whiteboard that was changed last, which is where things from a page go; a first one is made. */
  private latest(): Whiteboard | null {
    const [first] = this.store.state.whiteboards;
    return (first && this.whiteboards.get(first.id)) || this.create();
  }

  /** Puts one more thing on a whiteboard. Answers false for one that is full. */
  private add(whiteboard: Whiteboard, item: BoardItem): boolean {
    if (whiteboard.items.length >= MAX_ITEMS) return false;
    this.keep({
      ...whiteboard,
      items: [...whiteboard.items, item],
      // Never a time before the one it had: a page knows a change by it.
      updatedAt: Math.max(this.now(), whiteboard.updatedAt + 1),
    });
    return true;
  }

  /**
   * Puts a tab's page on the whiteboard changed last, as a card. Returns the
   * whiteboard it was for, or `null` if the page is not one a card can lead
   * to.
   */
  addPage(tab: Tab): Put | null {
    const url = boardUrl(tab.url);
    const whiteboard = url ? this.latest() : null;
    if (!url || !whiteboard) return null;
    const card: LinkItem = {
      id: this.newId(),
      kind: 'link',
      ...nextFreeSpot(whiteboard.items),
      width: 280,
      url,
      title: tab.title.slice(0, 300),
    };
    return { name: whiteboard.name, full: !this.add(whiteboard, card) };
  }

  /**
   * Takes a picture of a part of a tab's page (`null`: all that is seen)
   * and puts it on the whiteboard changed last. Resolves with the whiteboard
   * it was for, or `null` if no picture was taken. No picture is taken for a
   * whiteboard that is full: its file would be kept, and belong to nothing.
   */
  async capture(tab: Tab, chromiumId: string, part: Rect | null): Promise<Put | null> {
    const url = boardUrl(tab.url);
    const whiteboard = url ? this.latest() : null;
    if (!url || !whiteboard) return null;
    if (whiteboard.items.length >= MAX_ITEMS) return { name: whiteboard.name, full: true };
    const image = `${this.newId()}.png`;
    const taken = await this.deeds
      .capture(chromiumId, part, whiteboard.id, image)
      .catch(() => ({ width: 0, height: 0 }));
    if (!(taken.width > 0 && taken.height > 0)) return null;
    // As it was taken, or smaller in the same shape if it is very wide.
    const scale = Math.min(1, WIDEST / taken.width);
    // The whiteboard as it is now: it may have changed while the picture was
    // taken, or been deleted, and then the picture is not put anywhere.
    const now = this.whiteboards.get(whiteboard.id);
    if (!now) return null;
    const picture: CaptureItem = {
      id: this.newId(),
      kind: 'capture',
      ...nextFreeSpot(now.items),
      width: Math.min(Math.round(taken.width * scale), BOARD.width),
      height: Math.min(Math.round(taken.height * scale), BOARD.height),
      image,
      url,
      title: tab.title.slice(0, 300),
    };
    return { name: now.name, full: !this.add(now, picture) };
  }
}
