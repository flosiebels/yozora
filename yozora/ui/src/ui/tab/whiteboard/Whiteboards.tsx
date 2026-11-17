import type { BoardItem, Whiteboard } from '@model/whiteboard';
import { Plus, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { request, send } from '../../common/bridge';
import { useBrowser } from '../../common/state';
import { Board } from './Board';
import './whiteboard.css';

/** How long a board has to be still before what is on it is kept. */
const SAVE_AFTER_MS = 400;

/** Which board the page shows is in its address, after the `#`, so that it is the same after a restart. */
const shownInAddress = () => decodeURIComponent(location.hash.slice(1));

/**
 * The whiteboards: each a board of its own, on a tab along the top.
 *
 * The page holds the board it shows and sends all of it to the shell a
 * moment after it changes; the shell checks it and has the browser keep it.
 * Cards and pictures arrive from the window (Add Page to Whiteboard, Capture
 * Part of Page), which this page learns of from the list in the state: when
 * the board it shows was changed by someone else, it reads it again.
 *
 * A change of the page's own that is not kept yet is never read over: it is
 * sent first, with what the page knows of the board, and the shell answers
 * with the board as it then is, what came from elsewhere and the page's
 * change both on it.
 */
export function Whiteboards() {
  const list = useBrowser((state) => state.whiteboards);
  const isPrivate = useBrowser((state) =>
    Object.values(state.windows).some((window) => window.kind === 'private'),
  );
  const [shown, setShown] = useState(shownInAddress);
  /** The board that is shown, and how many times it was read: a board read again is drawn afresh. */
  const [loaded, setLoaded] = useState<{ board: Whiteboard; read: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /**
   * What this page knows of the board it shows: the latest change it knows it
   * to have (its own, or one it has read), and the names of the items it has
   * had on it, by which the shell tells what was put on the board from
   * elsewhere from what the page took off it. Another one for each reading.
   */
  const known = useRef<{ id: string; at: number; had: Set<string> }>({
    id: '',
    at: 0,
    had: new Set(),
  });
  /** What is being kept right now; a change heard of meanwhile may be this page's own. */
  const keeping = useRef<Promise<unknown>>(Promise.resolve());
  /** How many changes were sent to be kept: the answer to the last is the one that counts. */
  const sent = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const waiting = useRef<(() => void) | null>(null);

  const current = list.find((one) => one.id === shown) ?? list[0];
  const currentId = current?.id ?? '';
  const changedAt = current?.updatedAt ?? 0;
  const loadedId = loaded?.board.id ?? '';

  useEffect(() => {
    if (currentId && currentId !== shownInAddress())
      history.replaceState(null, '', `#${currentId}`);
  }, [currentId]);

  /** Sends a change of a board to be kept, and takes what the shell answers. */
  const save = useCallback((id: string, changes: { name?: string; items?: BoardItem[] }) => {
    const about = known.current;
    if (about.id !== id) {
      // Not the board that is shown: there is nothing here to keep true to it.
      keeping.current = request('whiteboards.save', id, changes);
      return;
    }
    sent.current += 1;
    const mine = sent.current;
    keeping.current = request('whiteboards.save', id, {
      ...changes,
      known: about.at,
      had: [...about.had],
    }).then((saved) => {
      // Read again, or another board shown, since it was sent: what is known
      // now was not learned from this.
      if (known.current !== about || saved.updatedAt === 0) return;
      const last = mine === sent.current && waiting.current === null;
      const { items } = saved;
      if (!items) {
        about.at = Math.max(about.at, saved.updatedAt);
        // The board holds just what was sent: what was taken off before is forgotten.
        if (last && changes.items) about.had = new Set(changes.items.map((item) => item.id));
        return;
      }
      // The board holds more than this page has: something was put on it
      // from elsewhere. A later change of the page's own is answered so too,
      // and with that change on it, so it is that answer that is taken.
      if (!last) return;
      about.at = saved.updatedAt;
      about.had = new Set(items.map((item) => item.id));
      setLoaded((was) =>
        was?.board.id === id
          ? { board: { ...was.board, items, updatedAt: saved.updatedAt }, read: was.read + 1 }
          : was,
      );
    });
  }, []);
  /** Keeps what the board holds, a moment after it was last changed. */
  const keep = useCallback(
    (id: string, items: BoardItem[]) => {
      clearTimeout(timer.current);
      if (known.current.id === id) for (const item of items) known.current.had.add(item.id);
      const write = () => {
        waiting.current = null;
        save(id, { items });
      };
      waiting.current = write;
      timer.current = setTimeout(write, SAVE_AFTER_MS);
    },
    [save],
  );
  /** What is waiting to be kept is kept now: before another board is shown, and when the page goes. */
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    waiting.current?.();
  }, []);
  useEffect(() => {
    // A field still being typed in is only kept when it loses focus, and
    // closing the page takes none away: it is taken here, before the save.
    const leave = () => {
      (document.activeElement as HTMLElement | null)?.blur();
      flush();
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      flush();
    };
  }, [flush]);

  // The board that is shown: read when another is chosen, and again when it
  // was changed from elsewhere.
  useEffect(() => {
    if (!currentId) {
      setLoaded(null);
      return;
    }
    let stale = false;
    const behind = () => loadedId !== currentId || changedAt > known.current.at;
    void (async () => {
      for (;;) {
        await keeping.current;
        if (stale || !behind()) return;
        // What this page has changed and not sent yet goes first: reading
        // the board now would lose it. The answer to it brings what was
        // changed elsewhere, and then there is nothing left to read.
        if (waiting.current) {
          flush();
          continue;
        }
        const board = await request('whiteboards.read', currentId);
        if (stale || !board) return;
        // Changed here while it was being read: that goes first after all.
        if (waiting.current) continue;
        known.current = {
          id: board.id,
          at: board.updatedAt,
          had: new Set(board.items.map((item) => item.id)),
        };
        setLoaded((was) => ({ board, read: (was?.read ?? 0) + 1 }));
        return;
      }
    })();
    return () => {
      stale = true;
    };
  }, [currentId, changedAt, loadedId, flush]);

  const choose = (id: string) => {
    flush();
    setShown(id);
  };
  const create = async () => {
    flush();
    const made = await request('whiteboards.create');
    if (made) setShown(made.id);
  };
  const rename = (id: string, name: string) => {
    setRenaming(null);
    const before = list.find((one) => one.id === id)?.name;
    if (!name.trim() || name.trim() === before) return;
    save(id, { name });
  };
  const remove = (id: string) => {
    const board = list.find((one) => one.id === id);
    if (!board) return;
    if (board.count > 0 && !confirm(`Delete “${board.name}” and everything on it?`)) return;
    if (id === currentId) {
      clearTimeout(timer.current);
      waiting.current = null;
    }
    send('whiteboards.remove', id);
  };

  if (isPrivate) {
    return (
      <div className="own-page-column">
        <h1>Whiteboards</h1>
        <p className="own-page-foot">A private window keeps nothing, and so has no whiteboards.</p>
      </div>
    );
  }

  return (
    <div className="wb-page">
      <div className="wb-tabs" role="tablist" aria-label="Whiteboards">
        {list.map((one) =>
          renaming === one.id ? (
            <input
              key={one.id}
              className="wb-tab-name"
              aria-label="Name of the whiteboard"
              defaultValue={one.name}
              maxLength={80}
              // biome-ignore lint/a11y/noAutofocus: the name was just asked to be changed.
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onBlur={(event) => rename(one.id, event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') setRenaming(null);
              }}
            />
          ) : (
            <div key={one.id} className="wb-tab" data-current={one.id === currentId || undefined}>
              <button
                type="button"
                role="tab"
                className="wb-tab-button"
                aria-selected={one.id === currentId}
                title="Double-click to rename"
                onClick={() => choose(one.id)}
                onDoubleClick={() => setRenaming(one.id)}
              >
                {one.name}
              </button>
              <button
                type="button"
                className="wb-tab-close"
                title="Delete this whiteboard"
                aria-label={`Delete ${one.name}`}
                onClick={() => remove(one.id)}
              >
                <X />
              </button>
            </div>
          ),
        )}
        <button
          type="button"
          className="wb-tab-new"
          title="New whiteboard"
          aria-label="New whiteboard"
          onClick={create}
        >
          <Plus />
        </button>
      </div>
      {current?.unsaved && (
        <p className="wb-unsaved" role="alert">
          This whiteboard could not be saved: it has grown too large, or the disk is full. Its
          latest changes are lost when this window is closed. Taking things off it may help.
        </p>
      )}
      {loaded && loaded.board.id === currentId ? (
        <Board
          key={`${loaded.board.id}:${loaded.read}`}
          board={loaded.board}
          onChange={(items) => keep(loaded.board.id, items)}
        />
      ) : (
        list.length === 0 && (
          <div className="wb-empty">
            <p>
              A whiteboard is a board to draw and think on: shapes and arrows, notes, sketches,
              pages you want to keep in view, and pictures of parts of pages.
            </p>
            <button type="button" className="own-page-button" onClick={create}>
              New Whiteboard
            </button>
          </div>
        )
      )}
    </div>
  );
}
