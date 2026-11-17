import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Builds Yozora's pages as the browser serves them (chrome://yozora-shell).
 * There are four: the shell, which lies under the web page
 * and draws the window; the overlay, which lies over it; the scrim, which
 * lies between a page and a peek over it; and the tab page, which is shown
 * in a tab for what is Yozora's own to show there (its settings). Each is
 * built by itself, so that each is one script and one stylesheet with a
 * fixed name:
 *
 *   npm run build   →   dist/{shell,overlay,scrim,tab}.{html,js,css}
 *
 * A page of the browser's own lives under a strict content security policy:
 * scripts only from itself, nothing inline. So there are no chunks loaded
 * later and no inlined helpers. The modules Chromium generates for talking
 * to it are not bundled; the page imports them where they are served, when
 * it runs.
 *
 * Which page is built is the mode: `--mode shell`, `overlay`, `scrim` or
 * `tab`.
 */
const PAGES = ['shell', 'overlay', 'scrim', 'tab'];

/** The modules Chromium generates, by the names the code knows them by. */
const CHROMIUM_MODULES: Record<string, string> = {
  'chromium:tabs': '/tab_strip_api/tab_strip_api.mojom-webui.js',
  'chromium:tab-menus': '/tab_strip_api/tab_strip_ui_controller.mojom-webui.js',
  'chromium:shell-interface': '/yozora_shell.mojom-webui.js',
  'chromium:shell': '/yozora_shell_api.js',
};

export default defineConfig(({ mode }) => {
  if (!PAGES.includes(mode)) throw new Error(`--mode must be one of: ${PAGES.join(', ')}`);
  return {
    root: resolve('src/pages', mode),
    base: './',
    plugins: [react()],
    resolve: {
      alias: {
        '@model': resolve('src/model'),
        '@ui': resolve('src/ui'),
        '@host': resolve('src/host'),
      },
    },
    build: {
      // Gathered into dist by scripts/finish-build.ts.
      outDir: resolve('out', mode),
      emptyOutDir: true,
      target: 'chrome150',
      modulePreload: false,
      cssCodeSplit: false,
      assetsInlineLimit: 0,
      rollupOptions: {
        input: resolve('src/pages', mode, 'index.html'),
        external: Object.keys(CHROMIUM_MODULES),
        output: {
          format: 'es',
          paths: CHROMIUM_MODULES,
          inlineDynamicImports: true,
          entryFileNames: `${mode}.js`,
          assetFileNames: (asset) =>
            asset.names?.[0]?.endsWith('.css') ? `${mode}.css` : '[name][extname]',
        },
      },
    },
  };
});
