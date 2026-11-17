import type { YozoraBridge } from '@model/bridge';

declare global {
  interface Window {
    /** Put there by each page's host: `src/host/install.ts` and the `bridge.ts` files. */
    readonly yozora: YozoraBridge;
  }
}
