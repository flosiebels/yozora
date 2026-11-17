/**
 * The last step of `npm run build`: the pages as Chromium wants them.
 *
 * Vite builds each page into a folder of its own, names the page after its
 * source (`index.html`) and marks its script `crossorigin`, which a page of
 * the browser's own has no use for. Chromium's build expects, for each page,
 * exactly `<page>.html`, `<page>.js` and `<page>.css`, together in one folder
 * with nothing else in it.
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PICTURE_IN_PICTURE_SCRIPT } from '../src/model/picture-in-picture.ts';
import { readableScript, readerScript } from '../src/model/reader.ts';

const PAGES = ['overlay', 'scrim', 'shell', 'tab'];
const built = resolve(import.meta.dirname, '../out');
const out = resolve(import.meta.dirname, '../dist');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const page of PAGES) {
  const from = join(built, page);
  const found = readdirSync(from).sort();
  const expected = ['index.html', `${page}.css`, `${page}.js`];
  if (found.join() !== expected.join()) {
    throw new Error(
      `Expected ${expected.join(', ')} for the ${page} page; found ${found.join(', ')}`,
    );
  }

  const html = readFileSync(join(from, 'index.html'), 'utf8').replaceAll(' crossorigin', '');
  if (!html.includes(`src="./${page}.js"`) || !html.includes(`href="./${page}.css"`)) {
    throw new Error(`The built ${page} page does not load ${page}.js and ${page}.css as expected`);
  }
  if (/<script(?![^>]*\bsrc=)/.test(html)) {
    throw new Error(
      `The built ${page} page has a script written into it, which Chromium will refuse`,
    );
  }
  writeFileSync(join(out, `${page}.html`), html);
  copyFileSync(join(from, `${page}.js`), join(out, `${page}.js`));
  copyFileSync(join(from, `${page}.css`), join(out, `${page}.css`));
}
rmSync(built, { recursive: true, force: true });

// What Yozora runs in a web page, as files of their own: the browser keeps
// them and runs them when its shell asks for one by name. The shell never
// hands the browser a script. Each file is one expression, whose value is
// the answer.
const library = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../node_modules/@mozilla/readability', name), 'utf8');
writeFileSync(join(out, 'page-readable.js'), readableScript(library('Readability-readerable.js')));
writeFileSync(join(out, 'page-reader.js'), readerScript(library('Readability.js')));
writeFileSync(join(out, 'page-pip.js'), PICTURE_IN_PICTURE_SCRIPT);

console.log(`dist: ${readdirSync(out).sort().join(', ')}`);
