import type { EventName, YozoraBridge } from '@model/bridge';

/**
 * The bridge, carried between the pages of a window.
 *
 * A Yozora window has several pages of Yozora's own: the shell, under the
 * web page; the overlay, over it; the scrim; and, in a tab, a page such as
 * the settings. The shell holds the state and answers the bridge
 * (`install.ts`). The others need the same bridge and have nothing to answer
 * it with, so they ask the shell: all are pages of one origin, and talk
 * over a channel named for their window. Each page that asks has a name of
 * its own on the channel, so that an answer is taken by the page that
 * asked and by no other.
 */

type Message =
  /** The overlay is there and wants to know if the shell is. */
  | { kind: 'hello' }
  /** The shell is answering. */
  | { kind: 'ready' }
  | { kind: 'invoke'; from: string; id: number; name: string; args: unknown[] }
  | { kind: 'answer'; to: string; id: number; value: unknown; error?: string }
  | { kind: 'event'; name: string; args: unknown[] };

/**
 * The channel of a window. The browser names the window in the address of
 * the pages it makes for it (the shell, the overlay, the scrim); a page in a
 * tab asks the browser which window it is in, and says so here.
 */
export function windowChannel(window?: number | string): BroadcastChannel {
  const name = window ?? new URLSearchParams(location.search).get('window') ?? 'only';
  return new BroadcastChannel(`yozora-window-${name}`);
}

/** In the shell: answers the overlay's calls with `bridge`, and passes it the events it should hear. */
export function serveBridge(bridge: YozoraBridge, channel: BroadcastChannel): void {
  const post = (message: Message) => channel.postMessage(message);

  channel.addEventListener('message', (event: MessageEvent<Message>) => {
    const message = event.data;
    if (message.kind === 'hello') {
      post({ kind: 'ready' });
      return;
    }
    if (message.kind !== 'invoke') return;
    const { from, id, name, args } = message;
    (bridge.invoke as (name: string, ...args: unknown[]) => Promise<unknown>)(name, ...args).then(
      (value) => post({ kind: 'answer', to: from, id, value }),
      (error: unknown) =>
        post({ kind: 'answer', to: from, id, value: undefined, error: String(error) }),
    );
  });

  bridge.on('state.patch', (...args) => post({ kind: 'event', name: 'state.patch', args }));
  // An overlay that started first has been asking.
  post({ kind: 'ready' });
}

/**
 * In the overlay: a bridge whose calls are answered by the shell. Resolves
 * once the shell is answering; until then there is nobody to ask.
 */
export function remoteBridge(
  channel: BroadcastChannel,
  identity: Pick<YozoraBridge, 'windowId' | 'surface' | 'platform'>,
): Promise<YozoraBridge> {
  type Listener = (...args: never[]) => void;
  const listeners = new Map<EventName, Set<Listener>>();
  const waiting = new Map<
    number,
    { done: (value: unknown) => void; fail: (error: Error) => void }
  >();
  let next = 0;
  // This page's name on the channel.
  const me = crypto.randomUUID();
  let ready: () => void = () => {};
  const whenReady = new Promise<void>((done) => {
    ready = done;
  });

  channel.addEventListener('message', (event: MessageEvent<Message>) => {
    const message = event.data;
    if (message.kind === 'ready') {
      ready();
    } else if (message.kind === 'answer') {
      // An answer to another page's question.
      if (message.to !== me) return;
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error !== undefined) call?.fail(new Error(message.error));
      else call?.done(message.value);
    } else if (message.kind === 'event') {
      for (const listener of listeners.get(message.name as EventName) ?? []) {
        (listener as (...args: unknown[]) => void)(...message.args);
      }
    }
  });

  const bridge: YozoraBridge = {
    ...identity,
    invoke: (name, ...args) =>
      new Promise((done, fail) => {
        next += 1;
        waiting.set(next, { done: done as (value: unknown) => void, fail });
        channel.postMessage({ kind: 'invoke', from: me, id: next, name, args } satisfies Message);
      }),
    on: (name, listener) => {
      const set = listeners.get(name) ?? new Set<Listener>();
      listeners.set(name, set);
      set.add(listener as Listener);
      return () => set.delete(listener as Listener);
    },
  };

  // Whichever page starts second finds the other by this: the shell says
  // `ready` when it starts, and again whenever it is asked.
  channel.postMessage({ kind: 'hello' } satisfies Message);
  return whenReady.then(() => bridge);
}
