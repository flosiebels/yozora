#!/usr/bin/env node
/**
 * Checks a build of Yozora by running it.
 *
 *   node yozora/check.mjs [path/to/Yozora.app]
 *   node yozora/check.mjs --after-relink [times]
 *
 * Without a path it takes the development build (build/src/out/Dev). The
 * browser is started on a profile made for the occasion and deleted after,
 * and is driven over the DevTools protocol; nothing else is needed, not even
 * a network: the pages it opens are served from this script.
 *
 * It checks what Yozora adds to ungoogled-chromium:
 *
 *   - the browser starts, and is the Chromium version Yozora is based on
 *   - uBlock Origin is there as a component, gets ready, and blocks; with
 *     Yozora's interface, that blocking can be switched off for a site
 *   - the shell page is part of the window, shows the window's tabs and
 *     follows them, has the web page laid where it says, and cannot be sent
 *     to another address by its own script
 *   - the overlay page is part of the window too, and an address that is
 *     typed opens in the tab in front
 *
 * It works on a build with the stand-in interface and on one with Yozora's
 * own, and says which it found.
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

const app = resolve(given ?? join(root, 'build/src/out/Dev/Yozora.app'));
const binary = join(app, 'Contents/MacOS/Yozora');
if (!existsSync(binary)) {
  console.error(`No browser at ${app}. Build one first, or pass the path of one.`);
  process.exit(2);
}

// ─── Linked anew, then checked, a number of times ────────────────────────────

if (rounds > 0) {
  const source = join(root, 'build/src');
  const out = dirname(app);
  // Compiled into the library most of the browser's interface is in, which is
  // the one a change of Yozora's usually has linked anew.
  const touched = join(source, 'chrome/browser/ui/webui/yozora/yozora_shell_handler.cc');
  const inside = relative(source, out);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside) || !existsSync(touched)) {
    console.error('--after-relink is for a build in build/src, where it can be linked anew.');
    process.exit(2);
  }
  // As yozora/build.sh runs the build: its Python first.
  const env = {
    ...process.env,
    PATH: `${join(root, 'build/venv/bin')}${delimiter}${process.env.PATH ?? ''}`,
  };
  const failures = [];
  for (let round = 1; round <= rounds; round += 1) {
    console.log(`\n── ${round} of ${rounds}: linking anew ──`);
    const now = new Date();
    utimesSync(touched, now, now);
    const linked = spawnSync('python3', [join(root, 'devutils/run_ninja.py'), '-C', out, 'chrome'], {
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
/** The two pages of Yozora's in a window: both are told which window, in the address. */
const SHELL = `${YOZORA}?`;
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
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  // A page for trying the blocker's switch asks for nothing: with blocking
  // switched off for it, a request would be sent.
  if (name === 'plain') {
    response.end('<!doctype html><title>Check page plain</title><h1>plain</h1>');
    return;
  }
  // The page asks for an advertising script by its well-known address. A
  // browser that blocks never sends the request, so none leaves this Mac.
  response.end(`<!doctype html><title>Check page ${name}</title><h1>${name}</h1>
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
const browser = spawn(
  binary,
  [
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    // The check is not to leave anything in the login keychain.
    '--use-mock-keychain',
    // What the browser has to say goes to this script, to be kept if a check
    // fails. A release build says nothing unless asked.
    '--enable-logging=stderr',
    `${site}/first`,
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);
let output = '';
browser.stderr.on('data', (chunk) => {
  output += chunk;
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
  browser.kill('SIGTERM');
  await Promise.race([new Promise((done) => browser.once('exit', done)), wait(5000)]);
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

/** Does `work` with a connection to the target whose address starts with `address`. */
async function within(address, work) {
  const found = await target(address);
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
    report(shell?.type === 'browser_ui', 'it is part of the window, not a tab', shell?.type);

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

    // ─── Blocking, switched for a site ───────────────────────────────────────
    // Yozora's interface has the blocker leave a site alone, and filter it
    // again, from its address field. The stand-in has no such switch.
    const real = await evaluate(SHELL, 'typeof window.yozora === "object"');
    if (real) {
      const plain = `${site}/plain`;
      const opened = await control.send('Target.createTarget', { url: plain });
      const front = () =>
        evaluate(
          SHELL,
          `window.yozora.invoke('state.snapshot').then(({ state }) => {
            const tab = state.tabs[Object.values(state.windows)[0]?.activeTabId ?? ''];
            return tab?.url === ${JSON.stringify(plain)} && tab.status === 'ready'
              ? { id: tab.id, blocking: tab.blocking }
              : null;
          })`,
        );
      const trusted = () => evaluate(UBLOCK, `µBlock.isTrustedSite(${JSON.stringify(plain)})`);
      const shown = await until(front);
      const switchTo = async (blocking) => {
        if (!shown) return false;
        await evaluate(
          SHELL,
          `window.yozora.invoke('shields.setEnabledForTab', ${JSON.stringify(shown.id)}, ${blocking})`,
        );
        return Boolean(
          await until(async () => (await front())?.blocking === blocking && (await trusted()) === !blocking),
        );
      };
      report(
        Boolean(shown?.blocking) && (await trusted()) === false,
        'a page is filtered until its site is let alone',
      );
      report(await switchTo(false), 'blocking is switched off for a site, and the shell is told');
      const back = await switchTo(true);
      report(back, 'and switched on again');
      await control.send('Target.closeTarget', { targetId: opened.targetId });
      // The pages opened after this ask for an advertising script, and only
      // a blocker that is at work keeps that request on this Mac.
      if ((await trusted()) !== false) throw new Error('blocking stayed off for the check pages');
    }

    // ─── Typing an address ───────────────────────────────────────────────────
    const overlay = await until(() => target(OVERLAY));
    report(overlay?.type === 'browser_ui', 'the overlay page is there, as part of the window');

    // The browser's own address bar is not shown. The stand-in has a field in
    // the shell; Yozora's interface opens its command bar over the page.
    if (real) {
      await evaluate(SHELL, 'window.yozora.invoke("window.openCommandBar", "edit-url")');
      const open = await until(() =>
        evaluate(
          OVERLAY,
          `(() => {
            const field = document.querySelector('input');
            return Boolean(field) && document.activeElement === field && document.hasFocus() &&
              innerWidth > 1;
          })()`,
        ),
      );
      report(Boolean(open), 'the command bar opens over the page and has the keyboard');
      await evaluate(OVERLAY, 'document.querySelector("input")?.select()');
      await type(OVERLAY, `${site}/typed`);
    } else {
      await evaluate(SHELL, 'document.getElementById("address").focus()');
      await type(SHELL, `${site}/typed`);
    }
    const went = await until(() => target(`${site}/typed`));
    const still = await target(`${site}/first`);
    report(
      Boolean(went) && !still,
      'an address that is typed opens in the tab in front',
      real ? "Yozora's command bar" : "the stand-in's field",
    );
    if (real) {
      const away = await until(() => evaluate(OVERLAY, 'innerWidth <= 1'));
      report(Boolean(away), 'the command bar is out of the way of the page again');
    }

    // The page's own script cannot take the shell somewhere else.
    await evaluate(SHELL, `void (location.href = ${JSON.stringify(`${site}/elsewhere`)})`).catch(
      () => {},
    );
    await wait(1500);
    const stayed = Boolean(await target(SHELL)) && !(await target(`${site}/elsewhere`));
    report(stayed, 'the shell cannot be sent to another address by its own script');
    control.close();
  }
} catch (error) {
  report(false, 'ran to the end', String(error.message ?? error));
}

clearTimeout(giveUp);
await stop();
console.log(failed === 0 ? '\nThe build does what Yozora adds.' : `\n${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
