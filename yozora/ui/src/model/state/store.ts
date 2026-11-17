import { type Draft, enablePatches, type Patch, produceWithPatches } from 'immer';
import type { BrowserState } from '../types';

enablePatches();

export type StoreListener = (state: BrowserState, previous: BrowserState, patches: Patch[]) => void;

/**
 * Holds the one state tree.
 *
 * `update` applies a mutation immediately — `state` is always current — but
 * listeners are told once per tick, with every patch made in that tick. That
 * batching is what keeps a burst of page events (title, favicon, loading) down
 * to one message to the pages and one layout pass.
 */
export class Store {
  private current: BrowserState;
  private notified: BrowserState;
  private pending: Patch[] = [];
  private scheduled = false;
  private flushes = 0;
  private readonly listeners = new Set<StoreListener>();

  constructor(initial: BrowserState) {
    this.current = initial;
    this.notified = initial;
  }

  get state(): BrowserState {
    return this.current;
  }

  /** Number of batches delivered so far. Lets a late subscriber order itself. */
  get version(): number {
    return this.flushes;
  }

  update(recipe: (draft: Draft<BrowserState>) => void): void {
    const [next, patches] = produceWithPatches(this.current, recipe);
    if (patches.length === 0) return;
    this.current = next;
    this.pending.push(...patches);
    if (!this.scheduled) {
      this.scheduled = true;
      queueMicrotask(() => this.flush());
    }
  }

  /** Listeners run after each batch of updates. Returns the unsubscribe function. */
  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Delivers pending changes now. Normally automatic; exposed for shutdown and tests. */
  flush(): void {
    this.scheduled = false;
    if (this.pending.length === 0) return;
    const patches = this.pending;
    const previous = this.notified;
    this.pending = [];
    this.notified = this.current;
    this.flushes += 1;
    for (const listener of this.listeners) listener(this.current, previous, patches);
  }
}
