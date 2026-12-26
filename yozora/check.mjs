#!/usr/bin/env node
/**
 * Checks a build of Yozora by running it.
 *
 *   node yozora/check.mjs [path/to/Yozora.app]
 *   node yozora/check.mjs --after-relink [times]
 *
 * Runs the browser against loopback pages with a disposable profile.
 * The default is build/src/out/Dev/Yozora.app in the macOS checkout.
 * Exercises the native frame, its overlay, built-in pages, uBlock Origin
 * and the Chromium version check using the DevTools protocol.
 *
 * Every line says how long its step took. When a check fails, what the
 * browser itself wrote while it ran is kept, with the steps and what was
 * open at the end, in build/logs/check-<time>.log.
 *
 * With --after-relink the development build is linked anew and then checked,
 * as many times as asked for (once, if no number is given): the first start
 * after a link is the slow one, and the one that has failed before. The link
 * is forced by marking one of Yozora's own source files as changed; nothing
 * in it is changed.
 *
 * Needs Node 22 or newer, for its built-in WebSocket.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = resolve(dirname(self), '..');

let rounds = 0;
let given = null;
const words = process.argv.slice(2);
for (let at = 0; at < words.length; at += 1) {
  if (words[at] === '--after-relink') {
    rounds = 1;
    if (/^\d+$/.test(words[at + 1] ?? '')) {
      at += 1;
      rounds = Number(words[at]);
    }
  } else if (words[at].startsWith('--') || given !== null) {
    console.error('Usage: node yozora/check.mjs [--after-relink [times]] [path/to/Yozora.app]');
    process.exit(2);
  } else {
    given = words[at];
  }
}

const platform = [process.env.YOZORA_PLATFORM, resolve(root, '..'),
  resolve(root, '../yozora-macos'), join(root, 'build/yozora-macos')]
    .find(folder => folder && existsSync(join(folder, 'flags.macos.gn')));
if (!platform && (!given || rounds)) {
  console.error('Set YOZORA_PLATFORM to the macOS checkout or pass the path to the app.');
  process.exit(2);
}
const app = resolve(given ?? join(platform, 'build/src/out/Dev/Yozora.app'));
const binary = join(app, 'Contents/MacOS/Yozora');
if (!existsSync(binary)) {
  console.error(`No browser at ${app}. Build one first, or pass the path of one.`);
  process.exit(2);
}

// ─── Linked anew, then checked, a number of times ────────────────────────────

if (rounds > 0) {
  const source = join(platform, 'build/src');
  const out = dirname(app);
  // Compiled into the library most of the browser's interface is in, which is
  // the one a change of Yozora's usually has linked anew.
  const touched = join(source, 'chrome/browser/ui/webui/yozora/window_controller.cc');
  const inside = relative(source, out);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside) || !existsSync(touched)) {
    console.error('--after-relink is for a build in build/src, where it can be linked anew.');
    process.exit(2);
  }
  // As yozora/build.sh runs the build: its Python first.
  const env = {
    ...process.env,
    PATH: `${join(platform, 'build/venv/bin')}${delimiter}${process.env.PATH ?? ''}`,
  };
  const failures = [];
  for (let round = 1; round <= rounds; round += 1) {
    console.log(`\n── ${round} of ${rounds}: linking anew ──`);
    const now = new Date();
    utimesSync(touched, now, now);
    const linked = spawnSync('python3', [join(platform, 'devutils/run_ninja.py'), '-C', out, 'chrome'], {
      env,
      stdio: 'inherit',
    });
    if (linked.status !== 0) {
      console.error('The build failed; nothing was checked.');
      process.exit(2);
    }
    const checked = spawnSync(process.execPath, [self, app], { stdio: 'inherit' });
    if (checked.status !== 0) failures.push(round);
  }
  console.log(
    failures.length === 0
      ? `\nAll ${rounds} first run(s) after a link passed.`
      : `\n${failures.length} of ${rounds} first run(s) after a link failed: ${failures.join(', ')}.`,
  );
  process.exit(failures.length === 0 ? 0 : 1);
}

// The id the browser gives its own copy of uBlock Origin (see ublock.patch).
const UBLOCK = 'chrome-extension://ncmpilanfjcjfimkboaofipndnpjhnii/';
const YOZORA = 'chrome://yozora-shell/';
const SHELL = YOZORA + 'shell.html';
const OVERLAY = `${YOZORA}overlay.html`;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

let failed = 0;
/** How the browser came to stop by itself, once it has: see where it is started. */
let ended = '';
/** Every line as it was printed, for the log of a run that failed. */
const lines = [];
const began = Date.now();
let last = began;
/** Says how a step went, and how long it took: the time since the step before it. */
function report(ok, what, detail = '') {
  if (!ok) failed += 1;
  const now = Date.now();
  const took = `${((now - last) / 1000).toFixed(1)} s`.padStart(7);
  last = now;
  const line = `${ok ? '  ok ' : 'FAILED'} ${took}  ${what}${detail ? ` (${detail})` : ''}`;
  lines.push(line);
  console.log(line);
}

/** Waits for `probe` to return something truthy, and returns it; `null` when it never does. */
async function until(probe, { timeout = 15_000, every = 250 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await probe().catch(() => null);
    if (value) return value;
    // A browser that is gone will not come to it either.
    if (Date.now() > deadline || ended) return null;
    await wait(every);
  }
}

// ─── Pages to open, served from here ─────────────────────────────────────────

const pages = createServer((request, response) => {
  const name = new URL(request.url ?? '/', 'http://localhost').pathname.slice(1) || 'first';
  // A download that stops half way, for as long as it is not cancelled.
  if (name === 'slow') {
    response.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="Arriving.bin"',
      'Content-Length': 2_000_000,
    });
    response.write(Buffer.alloc(1_000_000));
    return;
  }
  if (name === 'quick') {
    response.writeHead(200, {
      'Content-Type': 'text/plain',
      'Content-Disposition': 'attachment; filename="Arrived.txt"',
    });
    response.end('x'.repeat(2000));
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  // A page for trying the blocker's switch asks for nothing: with blocking
  // switched off for it, a request would be sent.
  if (name === 'plain') {
    response.end('<!doctype html><title>Check page plain</title><h1>plain</h1>');
    return;
  }
  if (name === 'article') {
    const paragraph = '<p>Walking beside the river, we arrived at the station an hour early. ' +
        'In the morning light the tide was low, and we could see all the way across the bay. ' +
        'We stopped at a cafe and looked at the map before setting off along the coast.</p>';
    response.end('<!doctype html><title>A morning walk along the river</title>' +
        '<nav>Other walks</nav><main><article><h1>A morning walk along the river</h1>' +
        paragraph.repeat(10) + '</article></main>');
    return;
  }
  // The page asks for an advertising script by its well-known address. A
  // browser that blocks never sends the request, so none leaves this Mac.
  response.end(`<!doctype html><title>Check page ${name}</title><h1>${name}</h1><a href="/peek">Preview</a>
<script>
  window.advert = new Promise((done) => {
    const script = document.createElement('script');
    script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
    script.onload = () => done('answered');
    script.onerror = () => done('refused');
    document.head.append(script);
  });
</script>`);
});
await new Promise((done) => pages.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${pages.address().port}`;

// ─── The browser ─────────────────────────────────────────────────────────────

const profile = mkdtempSync(join(tmpdir(), 'yozora-check-'));
// A folder of its own for downloads: the user's is not looked at, or added to.
const downloads = join(profile, 'Files');
mkdirSync(join(profile, 'Default'));
mkdirSync(downloads);
writeFileSync(join(profile, 'Default/Preferences'), JSON.stringify({
  download: { default_directory: downloads, prompt_for_download: false },
}));
const browser = spawn(
  binary,
  [
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--disable-background-networking',
    '--disable-sync',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
    '--no-default-browser-check',
    // The check is not to leave anything in the login keychain, or be heard.
    '--use-mock-keychain',
    '--disable-audio-output',
    // What the browser has to say goes to this script, to be kept if a check
    // fails. A release build says nothing unless asked.
    '--enable-logging=stderr',
    `${site}/first`,
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);
let output = '';
browser.stderr.on('data', (chunk) => {
  output = (output + chunk).slice(-2000000);
});
// A browser that stops by itself while it is being checked has crashed, or
// was closed by hand: either explains whatever fails after it.
browser.once('exit', (code, signal) => {
  ended = signal ? `stopped by ${signal}` : `ended with code ${code}`;
});

/** Keeps what is known of a run that failed, and says where. */
async function keepLog() {
  // A browser that hangs is not waited for.
  const open = port
    ? await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(3000) })
        .then((answer) => answer.json())
        .then((all) => all.map((one) => `  ${one.type}  ${one.url}`).join('\n'))
        .catch(() => '  (the browser no longer answers)')
    : '  (the browser never opened its DevTools port)';
  const folder = join(root, 'build/logs');
  const file = join(folder, `check-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    file,
    [
      `node yozora/check.mjs, ${new Date().toString()}`,
      `Browser: ${app}`,
      `Ran for ${((Date.now() - began) / 1000).toFixed(1)} s. ${
        ended ? `The browser ${ended} before the check stopped it.` : 'The browser was still running.'
      }`,
      '',
      'Steps:',
      ...lines,
      '',
      'Open at the end:',
      open,
      '',
      'What the browser wrote:',
      output,
    ].join('\n'),
  );
  console.log(`\nWhat the browser wrote during this run is kept in ${file}`);
}

async function stop() {
  if (failed > 0) await keepLog().catch((error) => console.error(`No log was kept: ${error}`));
  const endedByItself = ended;
  if (!ended && port) {
    try {
      const {webSocketDebuggerUrl} = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json();
      const session = await connect(webSocketDebuggerUrl);
      await Promise.race([session.send('Browser.close').catch(() => {}), wait(1500)]);
      session.close();
    } catch {}
  }
  if (!ended && !port) browser.kill('SIGTERM');
  if (!ended) await Promise.race([new Promise((done) => browser.once('exit', done)), wait(5000)]);
  if (browser.exitCode === null && browser.signalCode === null) browser.kill('SIGKILL');
  pages.close();
  rmSync(profile, { recursive: true, force: true });
  if (failed > 0 && endedByItself) console.log(`The browser ${endedByItself} during the check.`);
}

// A build that hangs must not hang the check.
const giveUp = setTimeout(async () => {
  report(false, 'finished in five minutes');
  await stop();
  process.exit(1);
}, 300_000);

/** One DevTools connection: to the browser, or to one of its targets. */
async function connect(address) {
  const socket = new WebSocket(address);
  await new Promise((open, fail) => {
    socket.onopen = open;
    socket.onerror = () => fail(new Error(`Could not connect to ${address}`));
  });
  let next = 0;
  const waiting = new Map();
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data);
    const answer = waiting.get(data.id);
    if (!answer) return;
    waiting.delete(data.id);
    if (data.error) answer.fail(new Error(data.error.message));
    else answer.done(data.result);
  };
  // A browser that goes away answers nothing more: what was asked of it
  // fails, rather than being waited for without end.
  let closed = false;
  socket.onclose = () => {
    closed = true;
    for (const answer of waiting.values()) answer.fail(new Error(`${address} was closed`));
    waiting.clear();
  };
  return {
    send(method, params = {}) {
      if (closed) return Promise.reject(new Error(`${address} was closed`));
      next += 1;
      const id = next;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((done, fail) => waiting.set(id, { done, fail }));
    },
    close: () => socket.close(),
  };
}

let port = '';
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
const target = async (address) => (await targets()).find((one) => one.url.startsWith(address));

/** Connects to the given DevTools target or the first matching URL prefix. */
async function within(address, work) {
  const found = typeof address === 'string' ? await target(address) : address;
  if (!found) throw new Error(`Nothing is open at ${address}`);
  const connection = await connect(found.webSocketDebuggerUrl);
  try {
    return await work(connection);
  } finally {
    connection.close();
  }
}

/** Evaluates `expression` in the target whose address starts with `address`. */
function evaluate(address, expression) {
  return within(address, async (connection) => {
    const { result, exceptionDetails } = await connection.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  });
}

/** Types `text` and presses Enter in the target whose address starts with `address`. */
function type(address, text) {
  return within(address, async (connection) => {
    await connection.send('Input.insertText', { text });
    await wait(400);
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await connection.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...enter });
    await connection.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
  });
}

try {
  // ─── It starts ─────────────────────────────────────────────────────────────
  port = await until(
    async () => /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1],
    { timeout: 90_000 },
  );
  if (!port) throw new Error('The browser did not start, or did not open a DevTools port');

  const expected = readFileSync(join(root, 'ungoogled-chromium/chromium_version.txt'), 'utf8').trim();
  const { Browser: product } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  report(product.endsWith(`/${expected}`), 'starts, as the Chromium Yozora is based on', product);

  const first = await until(() => target(`${site}/first`));
  report(Boolean(first), 'opens the page it was started with');

  // ─── uBlock Origin ─────────────────────────────────────────────────────────
  const background = await until(() => target(UBLOCK), { timeout: 30_000 });
  report(Boolean(background), 'uBlock Origin is running, as a component');
  if (background) {
    // On a first start it compiles its lists, which takes some seconds on an
    // idle Mac and a good deal longer on one that is busy building.
    const started = Date.now();
    const ready = await until(
      () => evaluate(UBLOCK, 'globalThis.µBlock?.readyToFilter === true'),
      { timeout: 150_000, every: 1000 },
    );
    report(
      Boolean(ready),
      'uBlock Origin has read its lists and is ready',
      `${Math.round((Date.now() - started) / 1000)} s`,
    );

    // A page opened now is filtered from its first request.
    const control = await connect(
      (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl,
    );
    const before = await evaluate(UBLOCK, 'globalThis.µBlock.requestStats.blockedCount');
    const { targetId } = await control.send('Target.createTarget', { url: `${site}/second` });
    await until(() => evaluate(`${site}/second`, 'window.advert'));
    const blocked = await until(async () => {
      const now = await evaluate(UBLOCK, 'globalThis.µBlock.requestStats.blockedCount');
      return now > before ? now - before : null;
    });
    report(Boolean(blocked), 'uBlock Origin blocks an advertising script', `${blocked ?? 0} blocked`);

    // ─── The shell ───────────────────────────────────────────────────────────
    const shell = await until(() => target(SHELL));
    report(Boolean(shell), 'the shell page is there');
    report(shell?.type === 'browser_ui', 'it is part of the window', shell?.type);

    if (!shell) throw new Error('Missing native window surface');
    const shown = () => evaluate(SHELL, 'document.body.innerText');
    const both = await until(async () => {
      const text = await shown();
      return text.includes('Check page first') && text.includes('Check page second');
    });
    report(Boolean(both), 'the shell shows the tabs of the window');

    // The web page is laid into the window, not across it: narrower than the
    // shell, which is the whole window, and no taller.
    const sizes = await until(async () => {
      const whole = await evaluate(SHELL, '[innerWidth, innerHeight]');
      const page = await evaluate(`${site}/first`, '[innerWidth, innerHeight]');
      return page[0] > 0 && whole[0] > 0 ? { whole, page } : null;
    });
    report(
      Boolean(sizes) && sizes.page[0] < sizes.whole[0] && sizes.page[1] <= sizes.whole[1],
      'the web page is laid into the window the shell draws',
      sizes ? `window ${sizes.whole.join(' x ')}, page ${sizes.page.join(' x ')}` : '',
    );

    await control.send('Target.closeTarget', { targetId });
    const gone = await until(async () => !(await shown()).includes('Check page second'));
    report(Boolean(gone), 'the shell follows a tab being closed');

    const testing = async (address, expression) =>
      Boolean(await until(() => evaluate(address, expression)));
    // The browser speaks the language of the Mac it is checked on, and its
    // pages come with their texts in it. Commands are found by their English
    // names as well.
    const texts = JSON.parse(await evaluate(SHELL,
        'document.querySelector("meta[name=yozora-texts]").content'));
    const say = (english, values = {}) => (texts[english] ?? english)
        .replace(/\{(\w+)\}/g, (_, name) => values[name]);
    // Dates and sizes are written by the browser, and compared in English only.
    const english = (await evaluate(SHELL, 'document.documentElement.lang')).startsWith('en');
    const capture = async (address, label) => {
      if (!process.env.YOZORA_PREVIEW) return;
      const folder = resolve(process.env.YOZORA_PREVIEW);
      mkdirSync(folder, {recursive: true});
      const {data} = await within(address, session =>
          session.send('Page.captureScreenshot', {format: 'png'}));
      writeFileSync(join(folder, label + '.png'), Buffer.from(data, 'base64'));
    };
    report(await testing(SHELL,
        'typeof window.yozora === "undefined" && !!document.querySelector(".tab-row[data-selected]")'),
        'C++ supplies the active tab without a global shell API');
    report(await testing(SHELL, '!!document.querySelector(".extension-button")'),
        'the address field shows the built-in content blocker');
    report(await evaluate(UBLOCK, 'µBlock.isTrustedSite(' + JSON.stringify(site) + ') === false'),
        'the test site is filtered by default');
    await capture(SHELL, 'window');
    const overlay = await until(() => target(OVERLAY));
    report(overlay?.type === 'browser_ui', 'the overlay belongs to the window');
    const click = (address, selector) => evaluate(address,
        'document.querySelector(' + JSON.stringify(selector) + ').click()');
    const field = 'document.querySelector("input[data-action=omnibox]")';
    await click(SHELL, '.address-field-text');
    const open = await testing(OVERLAY,
        field + ' && document.activeElement === ' + field + ' && document.hasFocus() && innerWidth > 1');
    report(open, 'the command bar opens over the page and has the keyboard');
    if (open) {
      await wait(300);
      await capture(OVERLAY, 'edit');
      await type(OVERLAY, site + '/typed');
      const went = await until(() => target(site + '/typed'));
      report(Boolean(went) && !(await target(site + '/first')),
          'an edited address opens in the current tab');
      report(await testing(OVERLAY, '!' + field), 'the command bar closes after navigation');
    }

    await click(SHELL, '.new-tab-row');
    const created = await testing(OVERLAY, field + '?.value === ""');
    report(created, 'New Tab opens an empty command bar');
    if (created) {
      await type(OVERLAY, site + '/third');
      report(Boolean(await until(() => target(site + '/third'))) &&
          Boolean(await target(site + '/typed')), 'New Tab keeps the previous page open');
      await testing(SHELL, 'document.querySelector(".tab-row-title")?.textContent === "Check page third"');
      const order = await evaluate(SHELL,
          'Array.from(document.querySelectorAll(".tab-row-title"), el => el.textContent)');
      report(order[0] === 'Check page third' && order[1] === 'Check page typed',
          'new tabs are first in the sidebar', order.join(', '));
      await click(SHELL, '.new-tab-row');
      if (await testing(OVERLAY, field + '?.value === ""')) {
        const prefix = '127.0.';
        await within(OVERLAY, session => session.send('Input.insertText', {text: prefix}));
        report(await testing(OVERLAY, `(() => {
          const input = ${field};
          return input.value === ${JSON.stringify(new URL(site).host)} &&
              input.selectionStart === ${prefix.length} && input.selectionEnd === input.value.length &&
              document.querySelector('.command-bar-row[data-selected]')?.dataset.kind === 'tab';
        })()`), 'a site prefix selects just the suggested address suffix');
        await within(OVERLAY, async session => {
          for (const type of ['keyDown', 'keyUp']) {
            await session.send('Input.dispatchKeyEvent', {
              type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
            });
          }
        });
        await testing(OVERLAY, '!' + field);
      } else {
        report(false, 'the command bar reopens to complete a site address');
      }
      await click(SHELL, '.tab-row[data-selected] [data-action=close]');
      report(Boolean(await until(async () => !(await target(site + '/third')))),
          'the close button removes the live tab');

      // A dead key composes an accent: it is in the field before the letter
      // is certain, and the bar has so far only heard of the text before it.
      await click(SHELL, '.new-tab-row');
      if (await testing(OVERLAY, field + '?.value === ""')) {
        await within(OVERLAY, async session => {
          await session.send('Input.insertText', {text: site + '/caf'});
          await session.send('Input.imeSetComposition', {text: '´', selectionStart: 1, selectionEnd: 1});
        });
        await type(OVERLAY, 'é');
        const opened = await until(() => target(site + '/caf'));
        report(opened?.url === new URL('/café', site).href,
            'an address typed with an accent opens as it was typed', opened?.url);
        if (opened) await control.send('Target.closeTarget', {targetId: opened.id});
      } else {
        report(false, 'the command bar reopens to type an accent');
      }
    }
    for (const [page, selector] of [
      ['welcome', 'h1'], ['library', '.library-kinds'],
      ['whiteboards', '.wb-tabs'], ['changelog', '.changelog-version'],
    ]) {
      const url = YOZORA + 'tab.html?page=' + page;
      const opened = await control.send('Target.createTarget', {url});
      const loaded = await testing(url,
          '!!document.querySelector(' + JSON.stringify(selector) + ')');
      report(loaded, 'loads the ' + page + ' page using its native handler');
      report((await target(url))?.type === 'page', page + ' remains an ordinary tab');
      if (loaded && page === 'welcome') {
        report(await testing(url, '!!document.querySelector("[data-item=blocker] [role=switch]:enabled")'),
            page + ' enables its block list switch when uBlock is ready');
      }
      if (loaded && page === 'whiteboards') {
        await evaluate(url, `(async () => {
          document.querySelector('.wb-tab-new').click();
          const canvas = new OffscreenCanvas(40, 30);
          canvas.getContext('2d').fillRect(0, 0, 40, 30);
          const clip = new DataTransfer();
          clip.items.add(new File([await canvas.convertToBlob()], 'one.png', {type: 'image/png'}));
          document.body.dispatchEvent(new ClipboardEvent('paste', {clipboardData: clip, bubbles: true, cancelable: true}));
        })()`);
        report(await testing(url, 'document.querySelector(".wb-picture")?.naturalWidth === 40'),
            'a picture pasted onto a whiteboard is kept in its folder, and shown from there');
      }
      if (loaded) await capture(url, page);
      await control.send('Target.closeTarget', {targetId: opened.targetId});
    }

    // The Library lists what was downloaded with Yozora, not what else is in the
    // Downloads folder. Removing a download from the list keeps its file.
    writeFileSync(join(downloads, 'Übersicht.pdf'), 'x'.repeat(2000));
    const library = YOZORA + 'tab.html?page=library';
    const names = () => evaluate(library,
        'Array.from(document.querySelectorAll(".downloads-name"), el => el.textContent.normalize())');
    const lists = async (...expected) => Boolean(await until(async () =>
        JSON.stringify(await names()) === JSON.stringify(expected)));
    const fetchQuick = () => control.send('Target.createTarget', {url: site + '/quick', background: true});
    await click(SHELL, '.library-button');
    await testing(library, '!!document.querySelector(".library-body > *")');
    const others = await names();
    const fetched = [await fetchQuick()];
    report(others.length === 0 && await lists('Arrived.txt'),
        'the Library lists a download, but not a file that another app added', others.join(', '));
    report(await testing(library, `(() => {
      const row = document.querySelector('.downloads-row');
      const says = name => row.querySelector('.downloads-' + name).textContent;
      const icon = row.querySelector('.downloads-icon');
      return says('when') && says('size') && icon.matches('img') && icon.naturalWidth === 64;
    })()`), 'with its size, time and Finder icon');
    rmSync(join(downloads, 'Arrived.txt'));
    await evaluate(library, 'void window.dispatchEvent(new Event("focus"))');
    report(await testing(library, `(() => {
      const row = document.querySelector('.downloads-row[data-missing]');
      return row?.querySelectorAll('.downloads-act').length === 1 && !row.querySelector('.downloads-size').textContent;
    })()`), 'a download whose file was deleted is marked');
    const takeOff = () => click(library, '.downloads-row .downloads-act:last-child');
    await takeOff();
    const cleared = await lists();
    fetched.push(await fetchQuick());
    const again = await lists('Arrived.txt');
    await takeOff();
    const emptied = await lists();
    await wait(300);
    report(cleared && again && emptied && existsSync(join(downloads, 'Arrived.txt')),
        'removing a download from the list keeps its file');
    rmSync(join(downloads, 'Arrived.txt'), {force: true});
    for (const {targetId} of fetched) await control.send('Target.closeTarget', {targetId}).catch(() => {});

    const arriving = '.downloads-row:has([role=progressbar])';
    const slow = await control.send('Target.createTarget', {url: site + '/slow'});
    report(await testing(library, `document.querySelector('${arriving} .downloads-when')?.textContent.includes('50') &&
        document.querySelector('.downloads-row').matches('${arriving}') &&
        document.querySelectorAll('.downloads-row').length === 1`) &&
        await testing(SHELL, '!!document.querySelector(".library-button .downloads-ring")'),
        'a running download is listed once, at the top, and the button shows its progress');
    await capture(SHELL, 'library-ring');
    await capture(library, 'library-running');
    await click(library, arriving + ' .downloads-act');
    report(await testing(library, `!document.querySelector('${arriving}') &&
        document.querySelectorAll('.downloads-row').length === 0`) &&
        await testing(SHELL, '!document.querySelector(".downloads-ring, .library-news, .library-dot")'),
        'a cancelled download leaves nothing behind');
    await control.send('Target.closeTarget', {targetId: slow.targetId}).catch(() => {});

    // A download that finishes while another page is visible shows a notice,
    // and then a dot on the button until the Library is opened.
    const elsewhere = await control.send('Target.createTarget', {url: site + '/elsewhere'});
    await until(() => target(site + '/elsewhere'));
    // A download also shows a notice when it starts. Cancelling closes it.
    const starting = await control.send('Target.createTarget', {url: site + '/slow', background: true});
    report(await testing(SHELL,
        `document.querySelector('.library-news:not([data-leaving]) .library-news-note')?.textContent === ${JSON.stringify(say('Downloading…'))}`),
        'a download that starts shows a notice at the Library button');
    await capture(SHELL, 'library-started');
    await testing(library, `!!document.querySelector('${arriving} .downloads-act')`);
    await click(library, arriving + ' .downloads-act');
    const cancelled = Date.now();
    report(await testing(SHELL, '!document.querySelector(".library-news, .downloads-ring, .library-dot")') &&
        Date.now() - cancelled < 2000, 'its notice closes when it is cancelled', (Date.now() - cancelled) + ' ms');
    await control.send('Target.closeTarget', {targetId: starting.targetId}).catch(() => {});
    const quick = await control.send('Target.createTarget', {url: site + '/quick', background: true});
    report(await testing(SHELL, `(() => {
      const notice = document.querySelector('.library-news:not([data-leaving])');
      return notice?.querySelector('.library-news-name').textContent === 'Arrived.txt' &&
          notice.querySelector('.library-news-note').textContent === ${JSON.stringify(say('Added to Library'))};
    })()`), 'a finished download shows a notice at the Library button');
    await wait(500);
    await capture(SHELL, 'library-notice');
    report(await testing(SHELL, '!document.querySelector(".library-news") && !!document.querySelector(".library-dot")'),
        'the notice closes by itself and leaves a dot on the button');
    await click(SHELL, '.library-button');
    report(await testing(library, `document.querySelector('.downloads-row .downloads-name')?.textContent === 'Arrived.txt' &&
        document.querySelectorAll('[data-new]').length === 1`) &&
        await testing(SHELL, '!document.querySelector(".library-dot:not([data-leaving])")') &&
        (await targets()).filter(item => item.url.startsWith(library)).length === 1,
        'the button switches back to the open Library, where the new file is highlighted');
    await capture(library, 'library-new');
    for (const {targetId} of [quick, elsewhere]) {
      await control.send('Target.closeTarget', {targetId}).catch(() => {});
    }
    const closeLibrary = async () => {
      const open = await target(library);
      if (open) await control.send('Target.closeTarget', {targetId: open.id});
    };
    await closeLibrary();
    // Six downloads, one of whose files is deleted before the Library is opened. A
    // visible Library hides the dot, so another page is opened before checking.
    const several = [];
    for (let n = 0; n < 6; ++n) {
      several.push(await control.send('Target.createTarget', {url: site + '/quick', background: true}));
    }
    const label = () => evaluate(SHELL, 'document.querySelector(".library-button").getAttribute("aria-label")');
    const counted = await until(async () => await label() === say('Library, {count} new', {count: 6}));
    rmSync(join(downloads, 'Arrived (1).txt'), {force: true});
    await click(SHELL, '.library-button');
    const highlighted = await testing(library, 'document.querySelectorAll(".downloads-row[data-new]").length === 6 &&' +
        ' document.querySelectorAll(".downloads-row[data-missing]").length === 1');
    several.push(await control.send('Target.createTarget', {url: site + '/elsewhere'}));
    await testing(library, 'document.hidden');
    await wait(500);
    report(Boolean(counted) && highlighted && await label() === say('Library'),
        'the overview highlights all new downloads, also one whose file was deleted', await label());
    for (const {targetId} of several) {
      await control.send('Target.closeTarget', {targetId}).catch(() => {});
    }
    await closeLibrary();
    // The former Downloads and Archive URLs redirect to the Library.
    for (const part of ['archive', 'downloads']) {
      const {targetId: old} = await control.send('Target.createTarget', {url: YOZORA + 'tab.html?page=' + part});
      report(Boolean(await until(async () => (await targets()).some(item =>
          item.id === old && item.url === library + '#' + part))) &&
          await testing(library, '!!document.querySelector(".library-kind[aria-pressed=true]")'),
          'the former URL of the ' + part + ' redirects to the Library');
      await control.send('Target.closeTarget', {targetId: old});
    }

    // A saved pre-migration URL should land in the same Settings tab as ⌘,.
    const settings = 'chrome://settings/';
    const oldSettings = YOZORA + 'tab.html?page=settings';
    const restored = await control.send('Target.createTarget', {url: oldSettings});
    try {
      // Settings pages are Lit components with independent shadow roots.
      const inSettings = expression => `(() => {
        function find(selector, root = document) {
          const match = root.querySelector(selector);
          if (match) return match;
          for (const element of root.querySelectorAll('*')) {
            if (!element.shadowRoot) continue;
            const child = find(selector, element.shadowRoot);
            if (child) return child;
          }
        }
        const themes = find('settings-yozora-themes')?.shadowRoot;
        const icons = find('settings-yozora-icons')?.shadowRoot;
        const tabs = find('settings-yozora-tabs')?.shadowRoot;
        const links = find('settings-yozora-links')?.shadowRoot;
        return (${expression});
      })()`;
      const check = expression => testing(settings, inSettings(expression));
      const run = expression => evaluate(settings, inSettings(expression));
      // Winter is on offer from December to February.
      const winter = [11, 0, 1].includes(new Date().getMonth());
      const ready = await check(`themes?.querySelectorAll('input:enabled').length === ${winter ? 11 : 10} &&
          icons?.querySelectorAll('input:enabled').length === 6 &&
          tabs?.querySelector('#hours:enabled') && find('#quit')?.pref &&
          links?.querySelector('#addSite')?.disabled === false`);
      report(ready && (await target(settings))?.id === restored.targetId,
          'restored Settings uses the native Settings page and the current workspace');
      if (ready) {
        await capture(settings, 'settings');
        // A theme colours the window and decides whether everything else in
        // it, down to the web pages, is light or dark.
        const chosenTheme =
            "[...themes?.querySelectorAll(':checked') ?? []].map(input => input.value).join('-')";
        const pickTheme = async name => {
          for (const value of name.split('-')) {
            await run(`themes.querySelector('input[value=${value}]').click()`);
            await check(`[...themes.querySelectorAll(':checked')].some(input => input.value === '${value}')`);
          }
        };
        const theme = await run(chosenTheme);
        const looks = (scheme, primary) => `matchMedia('(prefers-color-scheme: ${scheme})').matches &&
            document.documentElement.style.colorScheme === '${scheme}' &&
            document.documentElement.style.getPropertyValue('--yz-primary') === '${primary}'`;
        for (const [name, scheme, primary] of [
          ['dark-blue', 'dark', 'rgb(69 115 198)'],
          ...(winter ? [['dark-winter', 'dark', 'rgb(68 120 173)']] : []),
          ['light-pink', 'light', 'rgb(184 58 109)'],
        ]) {
          await pickTheme(name);
          report(await testing(SHELL, looks(scheme, primary)) &&
              await testing(OVERLAY, looks(scheme, primary)) &&
              await check(`matchMedia('(prefers-color-scheme: ${scheme})').matches &&
                  ${chosenTheme} === '${name}'`) &&
              await testing(site + '/typed', `matchMedia('(prefers-color-scheme: ${scheme})').matches`),
              'the ' + name + ' theme reaches the window, Settings and web pages');
          await capture(settings, 'settings-' + name);
          await capture(SHELL, 'theme-' + name);
        }
        // The sidebar and the page change places in the window itself.
        for (const side of ['right', 'left']) {
          await run(`tabs.querySelector('input[value=${side}]').click()`);
          const placed = `(() => {
            const bar = document.querySelector('.shell-sidebar')?.getBoundingClientRect();
            return !!bar && ${side === 'right' ? 'bar.left > 0 && bar.right === innerWidth' : 'bar.left === 0'};
          })()`;
          report(await testing(SHELL, placed) &&
              await check(`tabs?.querySelector('#sides :checked')?.value === '${side}'`),
              'Settings moves the sidebar to the ' + side);
          await capture(SHELL, 'sidebar-' + side);
        }
        // The horizontal layouts have the sidebar's controls, all inside the window.
        for (const layout of ['classic', 'compact', 'dynamic', 'vertical']) {
          await run(`tabs.querySelector('input[value=${layout}]').click()`);
          const placed = `(() => {
            const bars = document.querySelector('.bars');
            if (${layout === 'vertical'}) return !bars && !!document.querySelector('.shell-sidebar');
            return bars?.dataset.layout === '${layout}' && !document.querySelector('.shell-sidebar') &&
                ['.address-field', '.bar-space', '.tab-strip-new', '.library-button'].every(part => {
                  const box = bars.querySelector(part)?.getBoundingClientRect();
                  return box?.width > 0 && box.left >= 0 && box.right <= innerWidth;
                });
          })()`;
          report(await testing(SHELL, placed) &&
              await check(`tabs?.querySelector('[name=layout]:checked')?.value === '${layout}' &&
                  !!tabs.querySelector('#sides') === ${layout === 'vertical'}`),
              'Settings changes the tab layout to ' + layout);
          await capture(SHELL, 'layout-' + layout);
          if (layout === 'vertical') continue;
          await click(SHELL, '.bar-space');
          report(await testing(OVERLAY, "!!document.querySelector('.bar-panel [aria-checked=true]')"),
              'the space button lists the spaces in the ' + layout + ' layout');
          await click(OVERLAY, '.bar-panel [aria-checked=true]');
          await testing(OVERLAY, "!document.querySelector('.bar-panel')");
        }
        const original = await run("icons.querySelector(':checked').value");
        const hours = await run("tabs.querySelector('#hours').value");
        const nextHours = hours === '168' ? '24' : '168';
        const chosen = original === 'violet' ? 'ink' : 'violet';
        await run(`icons.querySelector('input[value=${chosen}]').click()`);
        await run(`(() => {
          const select = tabs.querySelector('#hours');
          select.value = '${nextHours}';
          select.dispatchEvent(new Event('change'));
          links.querySelector('#addSite').click();
        })()`);
        await check("links.activeElement?.id === 'site'");
        await run(`(() => {
          links.querySelector('#site').value = 'bad domain';
          links.querySelector('form').requestSubmit();
        })()`);
        report(await check(`!!links.querySelector('[role=alert]') &&
            !links.querySelector('.rule') && links.activeElement?.id === 'site'`),
            'rejects invalid sites without losing the entry or focus');
        await run(`(() => {
          links.querySelector('#site').value = 'docs.example.org';
          links.querySelector('form').requestSubmit();
        })()`);
        const added = await check("links.querySelector('.rule')?.innerText.includes('docs.example.org')");
        report(added, 'assigns a website to a space from Appearance');
        if (added) {
          const firstLoad = await evaluate(settings, 'performance.timeOrigin');
          await within(settings, session => session.send('Page.reload'));
          report(await check(`performance.timeOrigin !== ${firstLoad} &&
              ${chosenTheme} === 'light-pink' &&
              icons?.querySelector(':checked')?.value === '${chosen}' &&
              tabs?.querySelector('#hours').value === '${nextHours}' &&
              !!links?.querySelector('.rule')`),
              'persists the theme, app icon, archive interval and website rule across reloads');
          await run("links.querySelector('.rule cr-icon-button').click()");
          report(await check("!links.querySelector('.rule')"), 'removes a website rule');
        }
        await pickTheme(theme);
        await run(`icons.querySelector('input[value=${original}]').click()`);
        await run(`(() => {
          const select = tabs.querySelector('#hours');
          select.value = '${hours}';
          select.dispatchEvent(new Event('change'));
        })()`);
        await within(settings, async session => {
          await session.send('Emulation.setDeviceMetricsOverride',
              {width: 390, height: 840, deviceScaleFactor: 1, mobile: false});
          report(await check(`innerWidth === 390 && find('cr-toolbar').narrow &&
              document.documentElement.scrollWidth <= innerWidth &&
              [themes, icons, tabs].every(section => [...section.querySelectorAll('fieldset')]
                  .every(field => field.getBoundingClientRect().right <= innerWidth))`),
              'narrow Settings wraps the themes and icons and uses the navigation drawer');
          await capture(settings, 'settings-narrow');
          await session.send('Emulation.clearDeviceMetricsOverride');
        });
        await within(settings, session => session.send('Page.navigate', {url: settings + 'help'}));
        const linked = await check("!!find('settings-yozora-about')?.shadowRoot.querySelector('#changelog')");
        if (linked) {
          await run("find('settings-yozora-about').shadowRoot.querySelector('#changelog').click()");
        }
        const changelog = YOZORA + 'tab.html?page=changelog';
        report(linked && await testing(changelog, "!!document.querySelector('.changelog-version')"),
            'the About page opens What’s New');
        const changes = await target(changelog);
        if (changes) await control.send('Target.closeTarget', {targetId: changes.id});
        await within(settings, session => session.send('Page.navigate', {url: settings + 'privacy'}));
        report(await check(`find('settings-yozora-blocker')?.shadowRoot.querySelector('#blocker')
            ?.disabled === false`), 'Privacy connects to the running blocker');
        await within(settings, session => session.send('Page.navigate', {url: settings + 'languages'}));
        const languages = "find('settings-yozora-languages')?.shadowRoot";
        report(await check(`${languages}?.querySelector('#language:enabled')?.value &&
            ${languages}.querySelector('.entry') && !${languages}.querySelector('#restart') &&
            !${languages}.querySelector('.entry:first-child cr-icon-button')`),
            'Languages keeps the language of the menus on the list of those never translated');
        // Settings has an Experimental page while this Mac has something to try
        // on it. So far that is 3D sound, which needs macOS 27.
        const entry = "find('settings-menu')?.shadowRoot.querySelector('#experimental')";
        const experimental = name =>
            `find('settings-yozora-experimental')?.shadowRoot.querySelector('#${name}')`;
        const audio = experimental('spatialAudio');
        const relaunch = experimental('restart');
        const notice = `${experimental('notice')}?.offsetWidth > 0`;
        const open = address =>
            within(settings, session => session.send('Page.navigate', {url: settings + address}));
        if (parseInt(spawnSync('sw_vers', ['-productVersion']).stdout, 10) < 27) {
          await open('experimental');
          report(await check(`location.pathname === '/' && !${entry} &&
              !!themes?.querySelector('fieldset')?.offsetWidth`),
              'Settings has no Experimental page before macOS 27');
        } else {
          await run(entry + '?.click()');
          const opened = await check(`location.pathname === '/experimental' && ${notice} &&
              ${audio}?.checked === false && !${audio}.disabled && !${relaunch}`);
          report(opened, 'the menu opens Experimental, with its notice and 3D sound off');
          if (opened) {
            await run(audio + '.click()');
            report(await check(`${audio}.checked && !!${relaunch}`),
                'switching 3D sound on offers a restart');
            await open('system');
            report(await check(`!!find('#hardwareAcceleration') && !find('#spatialAudio')`),
                'System does not have 3D sound');
            await open('experimental');
            report(await check(`${audio}?.checked && !!${relaunch}`),
                'its address opens Experimental again, with 3D sound still on');
            await run(audio + '.click()');
            report(await check(`!${audio}.checked && !${relaunch}`),
                'switching 3D sound back takes the restart away');
            await open('?search=AirPods');
            report(await check(`${audio}?.offsetWidth > 0 && ${notice}`),
                'Settings search finds 3D sound and shows the notice with it');
          }
        }
        await within(settings, session => session.send('Page.navigate', {url: settings + '?search=Violet'}));
        report(await check(`!!icons?.querySelector('fieldset')?.offsetWidth &&
            !themes?.querySelector('settings-section')?.offsetWidth &&
            !links?.querySelector('settings-section')?.offsetWidth`),
            'Settings search finds the matching Yozora section on its own');
      }
    } finally {
      await control.send('Target.closeTarget', {targetId: restored.targetId});
    }

    // A real Option-click must create a peek and leave the underlying tab intact.
    const scrim = YOZORA + 'scrim.html';
    const page = site + '/typed';
    if (await target(page)) {
      // DevTools acknowledges the close before the previous tab is shown.
      // It can be selected even when macOS has another app in the foreground.
      report(await testing(page, '!document.hidden') && await testing(SHELL,
          'document.querySelector(".tab-row[data-selected] .tab-row-title")?.textContent === "Check page typed"'),
          'closing Settings reveals the previous tab');
      const [x, y] = await evaluate(page, `(() => {
        const rect = document.querySelector('a').getBoundingClientRect();
        return [rect.x + rect.width / 2, rect.y + rect.height / 2];
      })()`);
      const peekLink = () => within(page, async session => {
        for (const event of ['mousePressed', 'mouseReleased']) {
          await session.send('Input.dispatchMouseEvent', {
            type: event, x, y, button: 'left', buttons: event === 'mousePressed' ? 1 : 0,
            modifiers: 1, clickCount: 1,
          });
        }
      });
      await peekLink();
      const preview = await testing(scrim, '!!document.querySelector(".scrim-controls")');
      report(preview && Boolean(await target(page)) && Boolean(await until(() => target(site + '/peek'))),
          'Option-click opens the link in a peek above the current page');
      if (preview) {
        report((await target(scrim))?.type === 'browser_ui',
            'the Peek controls belong to the window');
        await capture(scrim, 'peek');
        await click(scrim, 'button[data-action="peek-close"]');
        report(Boolean(await until(async () => !(await target(site + '/peek')))) &&
            Boolean(await target(page)), 'closing the peek leaves the previous page open');
        await peekLink();
        if (await testing(scrim, '!!document.querySelector(".scrim-controls")')) {
          const previewTab = await until(() => target(site + '/peek'));
          await click(scrim, '[data-action="peek-open"]');
          report(await testing(SHELL, [
              'Array.from(document.querySelectorAll(".space-pane[data-active] .tab-row-title"))',
              '.map(el => el.innerText).join("|").includes("Check page typed|Check page peek")',
          ].join('')), 'Open as Tab places the peek just below the source page');
          if (previewTab) await control.send('Target.closeTarget', {targetId: previewTab.id});
        } else {
          report(false, 'the same page can be previewed again');
        }
      }
    }

    // Little windows share surface URLs with the ordinary window. Address
    // individual targets by their DevTools IDs while both are open.
    const ordinary = await target(SHELL);
    const known = new Set((await targets()).map(item => item.id));
    await click(ordinary, '.space-pane[data-active] .new-tab-row');
    if (await testing(OVERLAY, field + '?.value === ""')) {
      await within(OVERLAY, session => session.send('Input.insertText', {text: 'new little'}));
      const action = `[...document.querySelectorAll('.command-bar-row[data-kind=action]')]
          .find(row => row.querySelector('.command-bar-row-title').innerText ===
              ${JSON.stringify(say('New Little Window'))})`;
      const available = await testing(OVERLAY, '!!' + action);
      report(available, 'offers New Little Window in the command bar');
      if (available) {
        await evaluate(OVERLAY, action + '.click()');
        const added = prefix => until(async () => (await targets()).find(item =>
            item.url.startsWith(prefix) && !known.has(item.id)));
        const little = await added(SHELL);
        const input = await added(OVERLAY);
        const ready = little && input && await testing(input,
            '!!document.querySelector(".little-field input:focus")');
        report(Boolean(ready), 'the little window opens with its address field focused');
        if (ready) {
          report((await targets()).some(item =>
              item.type === 'page' && item.url === 'about:blank' && !known.has(item.id)),
              'an empty little window uses a blank page without loading the new-tab page');
          await type(input, site + '/little');
          const keep = await testing(little,
              "document.querySelector('.little-bar-keep')?.innerText === " +
              JSON.stringify(say('Open in {space}', {space: '🌙 ' + say('Personal')})) + " && " +
              "document.querySelector('.little-bar-host')?.innerText === " + JSON.stringify(site + '/little'));
          const original = await until(() => target(site + '/little'));
          report(keep && Boolean(original), 'the little bar offers to keep the page in its original space');
          if (keep && original) {
            await capture(little, 'little');
            await within(original, session => session.send('Runtime.evaluate', {
              expression: 'void window.open("/extra", "_blank")', userGesture: true,
            }));
            report(await testing(ordinary, 'document.body.innerText.includes("Check page extra")') &&
                await testing(little, 'document.body.innerText.includes("Check page little")'),
                'extra links become ordinary tabs without replacing the little page');
            await click(little, '.little-bar-keep');
            report(Boolean(await until(async () => !(await targets()).some(item => item.id === little.id))) &&
                await testing(ordinary, 'document.body.innerText.includes("Check page little")') &&
                (await target(site + '/little'))?.id === original.id,
                'keeping a little page moves the same live tab into the ordinary window');
            report(await testing(ordinary, '!!document.querySelector(\'[data-action="back"]:disabled\')'),
                'the hidden placeholder stays out of the kept page history');
            // The very same tab has since loaded a real page. A new, deliberate
            // visit to about:blank must leave its row and Back button available.
            await within(original, session => session.send('Page.navigate', {url: 'about:blank'}));
            const blank = await testing(ordinary,
                "!!document.querySelector('.space-pane[data-active] .tab-row[data-selected]') && " +
                "!!document.querySelector('[data-action=\"back\"]:enabled')");
            if (blank) await click(ordinary, '[data-action="back"]');
            report(blank && Boolean(await until(() => target(site + '/little'))),
                'visiting about:blank in a kept tab preserves its sidebar row and Back history');
          }
        }
      }
    } else {
      report(false, 'the command bar reopens after the tab tests');
    }

    // A built-in page has its own symbol, and is not the first result: Return
    // still searches the web for the word.
    await click(SHELL, '.space-pane[data-active] .new-tab-row');
    if (await testing(OVERLAY, field + '?.value === ""')) {
      await within(OVERLAY, session => session.send('Input.insertText', {text: 'changelog'}));
      const row = `[...document.querySelectorAll('.command-bar-row[data-kind=page]')]
          .find(el => el.querySelector('.command-bar-row-detail').innerText === 'yozora://changelog')`;
      const offered = await testing(OVERLAY, `!!${row}?.querySelector('.lucide-moon') &&
          document.querySelector('.command-bar-row').dataset.kind === 'search'`);
      report(offered, 'offers a built-in page in the command bar with its own symbol');
      if (offered) {
        await capture(OVERLAY, 'built-in');
        await evaluate(OVERLAY, row + '.click()');
        const page = await until(() => target(YOZORA + 'tab.html?page=changelog'));
        report(Boolean(page), 'the built-in page opens from the command bar');
        if (page) {
          // Chosen again while it is in front, it stays the only one.
          await click(SHELL, '.space-pane[data-active] .new-tab-row');
          await testing(OVERLAY, field + '?.value === ""');
          await within(OVERLAY, session => session.send('Input.insertText', {text: 'changelog'}));
          const again = await testing(OVERLAY, '!!' + row);
          if (again) {
            await evaluate(OVERLAY, row + '.click()');
            await testing(OVERLAY, '!' + field);
            await wait(500);
          }
          const open = (await targets()).filter(item =>
              item.url.startsWith(YOZORA + 'tab.html?page=changelog'));
          report(again && open.length === 1, 'choosing it again does not open it a second time');
          for (const {id} of open) await control.send('Target.closeTarget', {targetId: id});
        }
      }
    } else {
      report(false, 'the command bar reopens to look for a built-in page');
    }

    // Opening the command bar moves focus to the overlay. A newly created
    // folder must receive actual keyboard input back in the sidebar.
    const newTab = '.space-pane[data-active] .new-tab-row';
    async function runAction(query, title, open = () => click(SHELL, newTab)) {
      await open();
      if (!(await testing(OVERLAY, field + '?.value === ""'))) return false;
      await within(OVERLAY, session => session.send('Input.insertText', {text: query}));
      const row = `[...document.querySelectorAll('.command-bar-row[data-kind=action]')]
          .find(el => el.querySelector('.command-bar-row-title').innerText === ${JSON.stringify(title)})`;
      if (!(await testing(OVERLAY, '!!' + row))) return false;
      await evaluate(OVERLAY, row + '.click()');
      return true;
    }
    // The page in front, once it has the keyboard.
    const typedIn = () => until(async () => {
      for (const page of await targets()) {
        if (page.type === 'page' && page.url.startsWith(site + '/') &&
            await evaluate(page, 'document.visibilityState === "visible" && document.hasFocus()')) {
          return page;
        }
      }
      return null;
    });
    const newFolder = ['new folder', say('New Folder')];
    const folderCreated = await runAction(...newFolder);
    const focused = folderCreated && await testing(SHELL, `(() => {
      const input = document.querySelector('.inline-edit:focus');
      return input && document.hasFocus() && input.value.length > 0 &&
          input.selectionStart === 0 && input.selectionEnd === input.value.length;
    })()`);
    report(focused, 'the new folder name is selected and has keyboard focus');
    if (folderCreated) {
      await type(SHELL, 'Saved places');
      report(await testing(SHELL, 'document.body.innerText.includes("Saved places")'),
          'typing replaces the default folder name');
      report(Boolean(await typedIn()),
          'finishing a folder name with Enter returns the keyboard to the page');
    }

    // The find bar can stay open while the user types in the page. What is
    // opened then has to take the keyboard all the same, and to give it back.
    // DevTools sends keys to the page it is asked to, whichever has the
    // keyboard. Sent to another, they make that one say it has it as well.
    const reading = await typedIn();
    const shortcut = (key, nativeVirtualKeyCode) => within(reading, session =>
        session.send('Input.dispatchKeyEvent', {
          type: 'keyDown', modifiers: 4, key, text: key, code: 'Key' + key.toUpperCase(),
          windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), nativeVirtualKeyCode,
        }));
    const openBar = () => evaluate(SHELL,
        `void document.querySelector(${JSON.stringify(newTab)}).click()`);
    const press = (surface, key) => evaluate(surface, `void document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', {key: '${key}', bubbles: true, cancelable: true}))`);
    const dismiss = () => press(OVERLAY, 'Escape');
    const holds = action => testing(OVERLAY, `document.hasFocus() &&
        document.activeElement.matches('[data-action=${action}]')`);
    // The sidebar asks for this at the end of a press on it.
    const backToPage = () => evaluate(SHELL, `void document.querySelector('.sidebar')
        .dispatchEvent(new PointerEvent('pointerup', {bubbles: true}))`);
    const has = address => evaluate(address, 'document.hasFocus()');
    const inPage = () => until(async () => !(await has(OVERLAY)) && Boolean(await typedIn()));
    // The sidebar has said so ever since the first name was typed there. It is
    // right once neither of the others does.
    const inName = () => until(async () => !(await has(OVERLAY)) && !(await has(reading)) &&
        evaluate(SHELL, 'document.hasFocus() && document.activeElement.matches(".inline-edit")'));
    if (reading) await shortcut('f', 3);
    if (reading && await holds('find')) {
      await backToPage();
      const left = await inPage();
      await shortcut('g', 5);
      await evaluate(reading, 'document.title += " again"');
      const repainted = await testing(SHELL,
          `document.querySelector('.tab-row[data-selected]').innerText.includes(' again')`);
      report(left && repainted && await inPage(),
          'finding again and repainting leave the keyboard with the page');
      for (const [name, key, code] of [['New Tab', 't', 17], ['Open Location', 'l', 37]]) {
        await shortcut(key, code);
        report(await holds('omnibox'),
            name + ' takes the keyboard from the page while the find bar is open');
        await dismiss();
        report(await testing(OVERLAY, '!' + field) && await inPage(),
            'putting the command bar away returns the keyboard to the page');
      }
      report(await runAction(...newFolder, openBar) && Boolean(await inName()),
          'the name of a new folder has the keyboard while the find bar is open');
      await press(SHELL, 'Enter');
      report(await inPage(), 'finishing that name returns the keyboard to the page');
      await shortcut('f', 3);
      report(await holds('find'), 'Find takes the keyboard again when it is asked for again');
      await openBar();
      const over = await holds('omnibox');
      await dismiss();
      report(over && await holds('find'),
          'putting away a command bar opened from the find bar returns the keyboard to it');
      await openBar();
      const open = await holds('omnibox');
      await shortcut('f', 3);
      report(open && await testing(OVERLAY, '!' + field) && await holds('find'),
          'Find takes the place of an open command bar');
      await dismiss();
      report(await testing(OVERLAY, '!document.querySelector("[data-action=find]")') && await inPage(),
          'closing the find bar returns the keyboard to the page');
    } else {
      report(false, 'the find bar opens with the keyboard');
    }

    const pin = await control.send('Target.createTarget', {url: site + '/reading'});
    const selected = `document.querySelector('.space-pane[data-active] .tab-row[data-selected]')
        ?.innerText.includes('Check page reading')`;
    const pinned = await testing(SHELL, selected) && await runAction('pin tab', say('Pin or Unpin Tab')) &&
        await testing(SHELL, '!!document.querySelector("[data-drop-list=pinned] .tab-row[data-selected]")');
    report(pinned, 'a pinned tab remains visible');
    if (pinned) {
      const clear = '.space-pane[data-active] .tab-list-clear';
      const cleared = async () => await testing(SHELL, '!document.querySelector(' +
          JSON.stringify(clear) + ') && ' + selected) &&
          (await target(site + '/reading'))?.id === pin.targetId;
      await click(SHELL, clear);
      report(await cleared(), 'clearing ordinary tabs keeps the active pinned page in view');
      await control.send('Target.createTarget', {url: site + '/temporary'});
      if (await testing(SHELL, 'document.body.innerText.includes("Check page temporary")')) {
        await click(SHELL, clear);
        report(await cleared(), 'clearing the active tab returns to the live pin');
      } else {
        report(false, 'a new tab can open after clearing ordinary tabs');
      }
      const pinRow = '.space-pane[data-active] [data-drop-list=pinned] .tab-row';
      const reset = pinRow + ` [aria-label="${say('Close and reset tab')}"]`;
      if (await testing(SHELL, '!!document.querySelector(' + JSON.stringify(reset) + ')')) {
        await evaluate(site + '/reading', 'document.title = "Updated reading title"');
        const liveTitle = 'document.querySelector(' + JSON.stringify(pinRow) +
            ')?.innerText.includes("Updated reading title")';
        const updated = await testing(SHELL, liveTitle);
        await click(SHELL, reset);
        const sleeping = '!!document.querySelector(' +
            JSON.stringify(pinRow + ' .favicon[data-dimmed]') + ')';
        report(updated && await testing(SHELL, sleeping + ' && ' + liveTitle),
            'resetting a pin unloads the page and retains the current title');
        await control.send('Target.createTarget', {url: site + '/unrelated'});
        if (await testing(SHELL, 'document.body.innerText.includes("Check page unrelated")')) {
          await click(SHELL, clear);
          report(await testing(SHELL, sleeping + ' && !document.querySelector(".tab-row[data-selected]")' +
              ' && !document.body.innerText.includes("Check page unrelated")'),
              'clearing a space does not wake sleeping pins');
          const openPages = (await targets()).filter(item => item.type === 'page');
          report(openPages.filter(item => item.url === 'about:blank').length === 1 &&
              !openPages.some(item => item.url.startsWith('chrome://newtab/')),
              'clearing a space reuses a single blank placeholder');
        } else {
          report(false, 'a new page can open alongside a sleeping pin');
        }
        await click(SHELL, pinRow);
        report(await testing(SHELL, selected + ' && !' + sleeping) &&
            Boolean(await until(() => target(site + '/reading'))),
            'selecting the sleeping pin reloads the home page');
        report(Boolean(await until(async () => !(await targets()).some(item =>
            item.type === 'page' && item.url === 'about:blank'), {timeout: 2000})),
            'opening a real tab removes the placeholder from the browser tab list');
        await control.send('Target.createTarget', {url: site + '/ordinary'});
        if (await testing(SHELL, 'document.body.innerText.includes("Check page ordinary")')) {
          await click(SHELL, pinRow);
          const createdSpace = await testing(SHELL, selected) && await runAction('new space', say('New Space'));
          if (createdSpace && await testing(SHELL,
              '!!document.querySelector(".space-pane[data-active] .inline-edit:focus")')) {
            await type(SHELL, 'Second space');
            await click(SHELL, `.space-button[aria-label="${say('Personal')}"]`);
            report(await testing(SHELL,
                'document.querySelector(".space-pane[data-active]")?.innerText.includes("Check page ordinary")' +
                ' && !document.querySelector(".space-pane[data-active] .tab-row[data-selected]")' +
                ' && !document.querySelector(".space-pane[data-active] .favicon[data-dimmed]")'),
                'returning from a pin leaves the space open without selecting a different page');
          } else {
            report(false, 'a new space opens with its name focused');
          }
        } else {
          report(false, 'a new page can open alongside a reloaded pin');
        }
      } else {
        report(false, 'the active pin offers to close and reset');
      }
    }

    // A site may be muted before it has played any audio. The requested
    // mute state is useful feedback, but it does not make this a media tab.
    await control.send('Target.createTarget', {url: site + '/silent'});
    const muteTab = ['mute tab', say('Mute Tab')];
    const silent = await testing(SHELL, 'document.body.innerText.includes("Check page silent")');
    if (silent && await runAction(...muteTab)) {
      await wait(350);
      if (!await evaluate(SHELL, '!!document.querySelector(' + JSON.stringify(
          `[aria-label="${say('Unmute tab')}"]`) + ')')) {
        await runAction(...muteTab);
      }
      await control.send('Target.createTarget', {url: site + '/foreground'});
      report(await testing(SHELL, 'document.body.innerText.includes("Check page foreground")') &&
          await evaluate(SHELL, '!document.querySelector(".media-bar")'),
          'muting a silent page never opens the media player');
    } else {
      report(false, 'the mute command is available for a silent page');
    }

    // The Reader button follows the document even when the address stays
    // the same, as it does on a reload or in a second tab on the same URL.
    const article = site + '/article';
    const read = `[aria-label="${say('Reader view')}"]`;
    const leave = `[aria-label="${say('Leave reader view')}"]`;
    const offered = selector => testing(SHELL,
        '!!document.querySelector(' + JSON.stringify(selector) + ')');
    const original = await control.send('Target.createTarget', {url: article});
    if (await offered(read)) {
      await click(SHELL, read);
      report(await offered(leave) &&
          await testing(article, '!!document.documentElement.dataset.yozoraReader'),
          'Reader View offers to return to the original page');
      const another = await control.send('Target.createTarget', {url: article});
      report(await offered(read), 'a second copy of the article starts outside Reader View');
      await control.send('Target.closeTarget', {targetId: another.targetId});
      report(await offered(leave), 'returning to the article keeps Reader View selected');
      await within(article, session => session.send('Page.reload'));
      report(await testing(article, '!!document.querySelector("nav")') && await offered(read),
          'reloading the same address clears Reader View');
    } else {
      report(false, 'an article offers Reader View');
    }
    await control.send('Target.closeTarget', {targetId: original.targetId});

    // A page in full screen has the whole window. The sidebar is to be back
    // when the page has left, also where the window leaves first (the green
    // button, Control-Command-F) or was in full screen before the page.
    const video = site + '/video';
    const playing = await control.send('Target.createTarget', {url: video});
    const {windowId} = await control.send('Browser.getWindowForTarget', {targetId: playing.targetId});
    const setWindow = async windowState => {
      await control.send('Browser.setWindowBounds', {windowId, bounds: {windowState}});
      const full = windowState === 'fullscreen';
      const changed = await testing(video, `(outerWidth === screen.width) === ${full}`);
      // The system is still moving the window into its place, or out of it.
      await wait(1000);
      return changed;
    };
    const fills = 'document.fullscreenElement && innerWidth === outerWidth && outerWidth === screen.width';
    const besideSidebar = '!document.fullscreenElement && innerWidth < outerWidth - 100';
    const enterFullscreen = async () => {
      await within(video, session => session.send('Runtime.evaluate', {
        expression: 'document.documentElement.requestFullscreen()', awaitPromise: true, userGesture: true,
      }));
      const filled = await testing(video, fills);
      await wait(1000);
      return filled;
    };
    const escape = () => within(video, async session => {
      // Only a key with the Mac's own code goes to the browser before the page.
      // Not released, it would soon take the window out of full screen too.
      const key = {key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 53};
      await session.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', ...key});
      await session.send('Input.dispatchKeyEvent', {type: 'keyUp', ...key});
    });
    const loaded = await testing(video, 'document.title === "Check page video"');
    report(loaded && await enterFullscreen(), 'a page in full screen fills the screen');
    await escape();
    report(await testing(video, besideSidebar), 'the sidebar is back after Escape');
    await enterFullscreen();
    report(await setWindow('normal') && await testing(video, besideSidebar),
        'the sidebar is back when the window leaves full screen before the page');
    const fullWindow = await setWindow('fullscreen') && await testing(video, besideSidebar);
    report(fullWindow && await enterFullscreen(),
        'a page can fill a window that is in full screen already');
    // Escape does not resize this window, and so nothing repaints it by itself.
    // A new title does: the page fills the window here in any case. What the
    // title sets off is to be over when Escape is pressed.
    await evaluate(video, 'document.title = "Check page film"');
    const filled = await testing(video, fills);
    await wait(2000);
    await escape();
    report(filled && await testing(video, besideSidebar + ' && outerWidth === screen.width'),
        'the sidebar is back when Escape takes only the page out of full screen');
    await setWindow('normal');
    await control.send('Target.closeTarget', {targetId: playing.targetId});

    // The page's own script cannot take the shell somewhere else.
    await evaluate(SHELL, `void (location.href = ${JSON.stringify(`${site}/elsewhere`)})`).catch(
      () => {},
    );
    await wait(1500);
    const stayed = Boolean(await target(SHELL)) && !(await target(`${site}/elsewhere`));
    report(stayed, 'the shell cannot be sent to another address by its own script');

    // A private tab can contain an old bookmark. Settings itself needs a
    // regular profile, including when a navigation skips the browser UI.
    const {browserContextId} = await control.send('Target.createBrowserContext');
    try {
      await control.send('Target.createTarget', {url: oldSettings, browserContextId});
      const prompt = await testing(oldSettings, '!!document.querySelector("#page button")');
      report(prompt && !(await target(settings)),
          'a private settings bookmark waits for the user to open a regular window');
      if (prompt) {
        await evaluate(oldSettings, 'document.querySelector("#page button").click()');
        const regular = await until(() => target(settings));
        const {targetInfo} = regular ?
            await control.send('Target.getTargetInfo', {targetId: regular.id}) : {};
        const hasSettings = '!!document.querySelector("settings-ui")';
        report(!!targetInfo && targetInfo.browserContextId !== browserContextId &&
            !!(await target(oldSettings)) && await testing(regular, hasSettings),
            'Settings opens outside the private window');
        const direct = await within(oldSettings,
            session => session.send('Page.navigate', {url: settings}));
        report(!!direct.errorText && !!regular && await evaluate(regular, hasSettings),
            'direct navigation cannot load Settings in a private tab');
      }
    } finally {
      await control.send('Target.disposeBrowserContext', {browserContextId});
    }
    control.close();
  }
} catch (error) {
  report(false, 'ran to the end', String(error.message ?? error));
}

clearTimeout(giveUp);
await stop();
console.log(failed === 0 ? '\nThe build does what Yozora adds.' : `\n${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
