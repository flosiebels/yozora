import type { Store } from '@model/state/store';
import { WINDOW_ID } from './ids';

/** How long a notice stays. */
const TOAST_MS = 2200;

const timers = new WeakMap<Store, ReturnType<typeof setTimeout>>();

/** Shows a brief confirmation over the page. A new one replaces the last. */
export function toast(store: Store, message: string): void {
  const id = `${Date.now()}`;
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (window) window.toasts = [{ id, message }];
  });
  clearTimeout(timers.get(store));
  timers.set(
    store,
    setTimeout(() => {
      timers.delete(store);
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.toasts = window.toasts.filter((toast) => toast.id !== id);
      });
    }, TOAST_MS),
  );
}
