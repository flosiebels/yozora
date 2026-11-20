import type { YozoraBridge } from '@model/bridge';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { remoteBridge, serveBridge } from './channel';

const open: BroadcastChannel[] = [];
let windows = 0;
/** A window's channel, as each of its two pages opens it for itself. */
function channelOf(window: number): BroadcastChannel {
  const channel = new BroadcastChannel(`yozora-test-window-${window}`);
  open.push(channel);
  return channel;
}
afterEach(() => {
  for (const channel of open.splice(0)) channel.close();
});

/** The shell's bridge: answers by saying what it was asked, and can be made to report a change. */
function shellBridge() {
  const listeners = new Set<(...args: unknown[]) => void>();
  const invoke = vi.fn(async (name: string, ...args: unknown[]) => {
    if (name === 'tabs.close') throw new Error('no such tab');
    return { name, args };
  });
  const bridge = {
    windowId: 'w_this',
    surface: 'shell',
    platform: 'darwin',
    invoke,
    on: (_name: string, listener: (...args: unknown[]) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as YozoraBridge;
  return {
    bridge,
    invoke,
    change: (...args: unknown[]) => {
      for (const listener of listeners) listener(...args);
    },
  };
}

const overlay = { windowId: 'w_this', surface: 'overlay', platform: 'darwin' } as const;

describe('channel between the shell and overlay pages of a window', () => {
  it('connects when the shell loads first', async () => {
    windows += 1;
    serveBridge(shellBridge().bridge, channelOf(windows));
    const bridge = await remoteBridge(channelOf(windows), overlay);
    expect(bridge).toMatchObject(overlay);
  });

  it('connects when the overlay loads first', async () => {
    windows += 1;
    const waiting = remoteBridge(channelOf(windows), overlay);
    let found = false;
    void waiting.then(() => {
      found = true;
    });
    await new Promise((done) => setTimeout(done, 20));
    expect(found).toBe(false);

    serveBridge(shellBridge().bridge, channelOf(windows));
    await waiting;
  });

  it('sends a call to the shell and returns the result', async () => {
    windows += 1;
    const shell = shellBridge();
    serveBridge(shell.bridge, channelOf(windows));
    const bridge = await remoteBridge(channelOf(windows), overlay);

    const answer = await bridge.invoke('tabs.activate', 't_1');
    expect(shell.invoke).toHaveBeenCalledWith('tabs.activate', 't_1');
    expect(answer).toEqual({ name: 'tabs.activate', args: ['t_1'] });
  });

  it('returns each caller its own result when several call at once', async () => {
    windows += 1;
    const shell = shellBridge();
    serveBridge(shell.bridge, channelOf(windows));
    const first = await remoteBridge(channelOf(windows), overlay);
    const second = await remoteBridge(channelOf(windows), { ...overlay, surface: 'tab' });

    // Both count their questions from one: the numbers alone would not tell
    // the answers apart.
    const [one, two] = await Promise.all([
      first.invoke('tabs.activate', 't_1'),
      second.invoke('tabs.activate', 't_2'),
    ]);
    expect(one).toEqual({ name: 'tabs.activate', args: ['t_1'] });
    expect(two).toEqual({ name: 'tabs.activate', args: ['t_2'] });
  });

  it('passes errors back as errors', async () => {
    windows += 1;
    serveBridge(shellBridge().bridge, channelOf(windows));
    const bridge = await remoteBridge(channelOf(windows), overlay);
    await expect(bridge.invoke('tabs.close', 't_gone')).rejects.toThrow('no such tab');
  });

  it('forwards state changes while someone is subscribed', async () => {
    windows += 1;
    const shell = shellBridge();
    serveBridge(shell.bridge, channelOf(windows));
    const bridge = await remoteBridge(channelOf(windows), overlay);

    const heard = vi.fn();
    const stop = bridge.on('state.patch', heard);
    const patches = [{ op: 'replace', path: ['windows', 'w_this', 'focused'], value: false }];
    shell.change(4, patches);
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith(4, patches));

    stop();
    shell.change(5, patches);
    // Messages arrive in the order sent: once a call made after the change
    // has been answered, the change has been and gone.
    await bridge.invoke('window.focusPage');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('keeps windows separate', async () => {
    windows += 2;
    const here = shellBridge();
    const there = shellBridge();
    serveBridge(here.bridge, channelOf(windows - 1));
    serveBridge(there.bridge, channelOf(windows));
    const bridge = await remoteBridge(channelOf(windows), overlay);

    await bridge.invoke('window.focusPage');
    expect(there.invoke).toHaveBeenCalledTimes(1);
    expect(here.invoke).not.toHaveBeenCalled();
  });
});
