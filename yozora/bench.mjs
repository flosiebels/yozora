#!/usr/bin/env node
/**
 * Measures how fast a build of Yozora is, or compares two builds.
 *
 *   node yozora/bench.mjs [options] path/to/Yozora.app [path/to/Other.app]
 *
 *   --tabs=100      ordinary tabs open in the window while it is measured
 *   --rounds=3      how often each build is started and measured; with two
 *                   builds they take turns, so that a Mac that grows warmer
 *                   or busier does so for both
 *   --only=a,b      just these: start, open, switch, space, bar, type, title,
 *                   hover, resize, idle, memory, restore
 *   --windowed      in windows on the screen instead of headless
 *   --free          leaves the processor's clock to the Mac (see below)
 *   --json=file     writes every number to this file as well
 *
 * Runs on loopback pages with a disposable profile, a copy of one that has
 * been started before: a first start compiles filter lists and shaders, which
 * is not what is measured here. That profile has three spaces, favorites and
 * pinned tabs with icons, as one in use has.
 *
 * Times are what a user waits for: from the press to the frame that shows its
 * result. CPU time is what the work costs, in the browser's process and in
 * those that draw the window; it is the steadier of the two to compare.
 *
 * A Mac slows its processor down when there is little to do. The build that
 * does less then takes as many milliseconds for it as the other, only slower
 * ones. So two cores are kept busy beside the browser, which holds the clock
 * up for both builds. With --free it is as in use, where the build that does
 * less also has the slower clock.
 *
 * Needs macOS and Node 22 or newer.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// ─── What was asked for ──────────────────────────────────────────────────────

const options = { tabs: 100, rounds: 3, only: null, windowed: false, free: false, json: null };
const apps = [];
for (const word of process.argv.slice(2)) {
  const [, name, value] = /^--([a-z]+)(?:=(.*))?$/.exec(word) ?? [];
  if (!name) apps.push(resolve(word));
  else if (name === 'windowed' || name === 'free') options[name] = true;
  else if (name === 'only') options.only = new Set(value.split(','));
  else if (name === 'json') options.json = resolve(value);
  else if (name === 'tabs' || name === 'rounds') options[name] = Number(value);
  else apps.length = 9;
}
if (apps.length < 1 || apps.length > 2 || !(options.tabs >= 4) || !(options.rounds >= 1)) {
  console.error('Usage: node yozora/bench.mjs [--tabs=N] [--rounds=N] [--only=a,b] ' +
      '[--windowed] [--free] [--json=file] path/to/Yozora.app [path/to/Other.app]');
  process.exit(2);
}
for (const app of apps) {
  if (existsSync(join(app, 'Contents/MacOS/Yozora'))) continue;
  console.error(`No browser at ${app}.`);
  process.exit(2);
}
const wants = (name) => !options.only || options.only.has(name);

// ─── What the processes use ──────────────────────────────────────────────────

/** Reads the kernel's own accounts, which are finer than what ps prints. */
const meter = spawn('/usr/bin/python3', ['-u', '-c', `
import ctypes, json, sys
lib = ctypes.CDLL('/usr/lib/libproc.dylib')
system = ctypes.CDLL('/usr/lib/libSystem.dylib')
class Timebase(ctypes.Structure):
    _fields_ = [('numer', ctypes.c_uint32), ('denom', ctypes.c_uint32)]
base = Timebase()
system.mach_timebase_info(ctypes.byref(base))
# struct rusage_info_v6 of <sys/resource.h>: a uuid, then 64-bit counters.
class Usage(ctypes.Structure):
    _fields_ = [('uuid', ctypes.c_uint8 * 16), ('v', ctypes.c_uint64 * 60)]
for line in sys.stdin:
    out = {}
    for pid in line.split():
        use = Usage()
        if lib.proc_pid_rusage(int(pid), 6, ctypes.byref(use)) == 0:
            v = use.v
            out[pid] = {'cpu': (v[0] + v[1]) * base.numer / base.denom / 1e6,
                        'wakeups': v[2] + v[3], 'memory': v[7],
                        'instructions': v[29], 'cycles': v[30]}
    print(json.dumps(out))
`], { stdio: ['pipe', 'pipe', 'inherit'] });
const answers = [];
createInterface({ input: meter.stdout }).on('line', (line) => answers.shift()(JSON.parse(line)));
const usage = (pids) => new Promise((done) => {
  answers.push(done);
  meter.stdin.write(`${pids.join(' ')}\n`);
});

/** Holds the processor's clock up, for as long as this runs. */
const steady = Array.from({ length: options.free ? 0 : 2 }, () => spawn('/usr/bin/python3', ['-c', `
import ctypes, os
ctypes.CDLL(None).pthread_set_qos_class_self_np(0x21, 0)  # user interactive
while os.getppid() == ${process.pid}:
    for _ in range(1000000): pass
`], { stdio: 'ignore' }));

// ─── Pages to open, served from here ─────────────────────────────────────────

const crcs = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k += 1) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
/** A picture of 32 by 32 pixels, another for every `seed`, as heavy as a site's icon is. */
function icon(seed) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcs[(crc ^ byte) & 255] ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const rows = Buffer.alloc(32 * (1 + 32 * 4));
  let at = 0;
  for (let y = 0; y < 32; y += 1) {
    at += 1;
    for (let x = 0; x < 32; x += 1) {
      const inside = Math.hypot(x - 15.5, y - 15.5) < 15;
      const mark = (x * (seed % 5 + 2) + y * (seed % 7 + 1)) % 11 < 4;
      rows[at] = (seed * 47 + x * 5) & 255;
      rows[at + 1] = (seed * 91 + y * 6) & 255;
      rows[at + 2] = mark ? 230 : (seed * 13 + x * y) & 255;
      rows[at + 3] = inside ? 255 : 0;
      at += 4;
    }
  }
  const header = Buffer.from([0, 0, 0, 32, 0, 0, 0, 32, 8, 6, 0, 0, 0]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const pages = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const number = Number(/\d+/.exec(path)?.[0] ?? 0);
  if (path.startsWith('/icon')) {
    response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' });
    response.end(icon(number));
    return;
  }
  const links = Array.from({ length: 30 }, (_, at) =>
      `<p><a href="/link/${number}/${at}/a-longer-path-as-articles-have">Link ${at}</a></p>`);
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(`<!doctype html><title>Page ${number}: a title about as long as most</title>
<link rel="icon" href="/icon/${number}.png"><style>p{margin:0;height:20px}</style>
${links.join('')}<script>
  const now = () => performance.timeOrigin + performance.now();
  window.shown = [];
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const visible = now();
    requestAnimationFrame(() => window.shown.push([visible, now()]));
  });
</script>`);
});
await new Promise((done) => pages.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${pages.address().port}`;

/** The workspace of someone who uses the browser: spaces, favorites, pins and a folder. */
function workspace() {
  const tabs = {};
  const keep = (id, number, placement) => {
    tabs[id] = {
      placement,
      home: {
        url: `https://site${number}.example/start`, title: null,
        pageTitle: `Saved page ${number}`,
        favicon: `data:image/png;base64,${icon(1000 + number).toString('base64')}`,
      },
    };
    return id;
  };
  const many = (count, from, placement) => Array.from({ length: count },
      (_, at) => keep(`t_saved${from + at}`, from + at, placement));
  const space = (id, name, mark, colors, pinned) => ({
    id, name, icon: mark, pinned, theme: { colors, grain: 0.1, opacity: 0.5 },
  });
  return JSON.stringify({
    version: 2,
    favorites: many(8, 0, 'favorite'),
    spaces: [
      space('s_personal', 'Personal', '🌙', ['#7c5cff', '#f472b6'], many(8, 20, 'pinned')),
      space('s_work', 'Work', '💼', ['#2563eb'], [...many(6, 40, 'pinned'), 'f_docs']),
      space('s_reading', 'Reading', '🔭', [], many(8, 60, 'pinned')),
    ],
    folders: [{
      id: 'f_docs', name: 'Docs', spaceId: 's_work', collapsed: false,
      children: many(6, 80, 'pinned'),
    }],
    tabs,
  });
}

// ─── The browser ─────────────────────────────────────────────────────────────

const flags = [
  '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
  '--disable-background-networking', '--disable-sync', '--disable-component-update',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
  '--remote-debugging-port=0', '--window-size=1280,860',
  // What is measured is the window, not a hundred pages: they share processes.
  '--renderer-process-limit=4',
  '--disable-backgrounding-occluded-windows',
];

/** Runs in each surface of the window. */
const helpers = `globalThis.bench ??= {
  now: () => performance.timeOrigin + performance.now(),
  sleep: ms => new Promise(done => setTimeout(done, ms)),
  painted: () => new Promise(done => requestAnimationFrame(() => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => done();
    channel.port2.postMessage(0);
  })),
  until: (test, limit = 5000) => new Promise((done, fail) => {
    if (test()) return done();
    const observer = new MutationObserver(() => {
      if (!test()) return;
      observer.disconnect();
      clearTimeout(timer);
      done();
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      fail(new Error('Timed out: ' + test));
    }, limit);
    observer.observe(document, {subtree: true, childList: true, attributes: true, characterData: true});
  }),
};`;

class Browser {
  static async start(app, profile, { address } = {}) {
    const self = new Browser();
    rmSync(join(profile, 'DevToolsActivePort'), { force: true });
    const words = [`--user-data-dir=${profile}`, ...flags,
      ...(options.windowed ? [] : ['--headless=new']), ...(address ? [address] : [])];
    self.began = Date.now();
    // Opened behind what is in front, a window does not take the keyboard
    // away from whoever is at the Mac.
    self.process = options.windowed
      ? spawn('/usr/bin/open', ['-g', '-n', '-W', '-a', app, '--args', ...words], { stdio: 'ignore' })
      : spawn(join(app, 'Contents/MacOS/Yozora'), words, { stdio: 'ignore' });
    self.gone = new Promise((done) => self.process.once('exit', done));
    const file = join(profile, 'DevToolsActivePort');
    const deadline = Date.now() + 60_000;
    let lines = [];
    while (lines.length < 2) {
      if (Date.now() > deadline) throw new Error('The browser did not start');
      await wait(2);
      lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
    }
    self.socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
    await new Promise((open, fail) => {
      self.socket.onopen = open;
      self.socket.onerror = () => fail(new Error('No DevTools connection'));
    });
    self.waiting = new Map();
    self.next = 0;
    self.sessions = new Map();
    self.socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      const answer = self.waiting.get(message.id);
      if (!answer) return;
      self.waiting.delete(message.id);
      if (message.error) answer.fail(new Error(message.error.message));
      else answer.done(message.result);
    };
    return self;
  }

  send(method, params = {}, sessionId) {
    this.next += 1;
    const id = this.next;
    this.socket.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
    return new Promise((done, fail) => this.waiting.set(id, { done, fail }));
  }

  async targets() {
    return (await this.send('Target.getTargets', { filter: [{}] })).targetInfos;
  }

  /** Waits for a target by its id or address, and attaches to it. `address/` is any below it. */
  async attach(address) {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const found = (await this.targets()).find((one) => one.targetId === address ||
          one.url === address || (address.endsWith('/') && one.url.startsWith(address)));
      if (found) {
        if (!this.sessions.has(found.targetId)) {
          const { sessionId } = await this.send('Target.attachToTarget',
              { targetId: found.targetId, flatten: true });
          this.sessions.set(found.targetId, sessionId);
        }
        return this.sessions.get(found.targetId);
      }
      if (Date.now() > deadline) throw new Error(`Nothing is open at ${address}`);
      await wait(20);
    }
  }

  /** The page the window shows. */
  async front() {
    for (const { type, url, targetId } of await this.targets()) {
      if (type !== 'page' || !url.startsWith(site)) continue;
      const session = await this.attach(targetId);
      if (await this.run(session, '!document.hidden')) return { session, url, id: targetId };
    }
    throw new Error('No page is in front');
  }

  async run(session, expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true }, session);
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  }

  async processes() {
    return (await this.send('SystemInfo.getProcessInfo')).processInfo;
  }

  /** The surfaces of the window, and the processes the browser and they are in. */
  async window() {
    const address = 'chrome://yozora-shell/';
    this.shell = await this.attach(`${address}shell.html`);
    this.overlay = await this.attach(`${address}overlay.html`);
    for (const surface of [this.shell, this.overlay]) await this.run(surface, helpers);
    await this.run(this.shell, `bench.until(() => document.querySelector('.new-tab-row'))`);
    const all = await this.processes();
    this.main = all.find((one) => one.type === 'browser').id;
    this.gpu = all.find((one) => one.type === 'GPU')?.id;
    // DevTools does not say which process a page is in. One that is kept
    // busy for a moment gives itself away.
    const drawing = new Set();
    const renderers = all.filter((one) => one.type === 'renderer').map((one) => one.id);
    for (const surface of [this.shell, this.overlay]) {
      const before = await usage(renderers);
      await this.run(surface, 'for (const end = performance.now() + 60; performance.now() < end;);');
      const after = await usage(renderers);
      drawing.add(Number(renderers.map((pid) => [pid, (after[pid]?.cpu ?? 0) - (before[pid]?.cpu ?? 0)])
          .sort((a, b) => b[1] - a[1])[0][0]));
    }
    this.drawing = [...drawing];
  }

  /** What `work` costs, divided by the number of times it says it did it. */
  async cost(work) {
    const pids = [this.main, ...this.drawing, ...(this.gpu ? [this.gpu] : [])];
    await wait(300);
    const before = await usage(pids);
    const times = await work();
    // What was asked for is done; what follows from it takes a moment more.
    await wait(250);
    const after = await usage(pids);
    const sum = (which, of) => which.reduce((all, pid) => all + after[pid][of] - before[pid][of], 0) / times;
    return {
      cpu: sum([this.main, ...this.drawing], 'cpu'),
      browser: sum([this.main], 'cpu'),
      cycles: sum([this.main, ...this.drawing], 'cycles') / 1e6,
      instructions: sum([this.main, ...this.drawing], 'instructions') / 1e6,
      gpu: this.gpu ? sum([this.gpu], 'cpu') : 0,
      wakeups: sum([this.main, ...this.drawing], 'wakeups'),
    };
  }

  async close() {
    await Promise.race([this.send('Browser.close').catch(() => {}), wait(2000)]);
    await Promise.race([this.gone, wait(8000)]);
    if (this.main) {
      try { process.kill(this.main, 0); process.kill(this.main, 'SIGKILL'); } catch {}
    } else {
      this.process.kill('SIGKILL');
    }
    this.socket.close();
  }
}

const copy = (from, to) => {
  const { status } = spawnSync('/bin/cp', ['-cR', from, to]);
  if (status !== 0) throw new Error(`Could not copy ${from}`);
};

/** A profile that has been in use, made once for a build and kept. */
async function template(app) {
  const binary = statSync(join(app, 'Contents/MacOS/Yozora'));
  const frameworks = join(app, 'Contents/Frameworks/Yozora Framework.framework/Versions/Current');
  const library = statSync(join(frameworks, 'Yozora Framework'));
  const key = createHash('sha256').update(JSON.stringify([app, options.windowed, binary.mtimeMs,
    library.mtimeMs, library.size, workspace(), 3])).digest('hex').slice(0, 16);
  const folder = join(root, 'build/perf/templates', key);
  if (existsSync(join(folder, 'Local State'))) return folder;
  console.log(`Preparing a profile for ${app} (about a minute and a half, once).`);
  const made = `${folder}.partial`;
  rmSync(made, { recursive: true, force: true });
  mkdirSync(made, { recursive: true });
  writeFileSync(join(made, 'Local State'), JSON.stringify({ yozora: { shell_state: workspace() } }));
  const browser = await Browser.start(app, made, { address: `${site}/page/1` });
  await browser.window();
  // The blocker writes down its compiled lists about a minute after it made
  // them, and a few seconds later that it did. Closed before that, it would
  // compile them again at every start that is measured.
  const blocker = await browser.attach('chrome-extension://ncmpilanfjcjfimkboaofipndnpjhnii/');
  const deadline = Date.now() + 180_000;
  while (!await browser.run(blocker, `chrome.storage.local.get('assetCacheRegistry')
      .then(all => JSON.stringify(all).includes('selfie/staticNetFilteringEngine'))`)) {
    if (Date.now() > deadline) throw new Error('The blocker did not write down its lists');
    await wait(1000);
  }
  await wait(2000);
  await browser.run(browser.shell, `document.querySelector('.tab-row [data-action=close]')?.click()`);
  await wait(500);
  await browser.close();
  rmSync(join(made, 'Default/Sessions'), { recursive: true, force: true });
  const { status } = spawnSync('/bin/mv', [made, folder]);
  if (status !== 0) throw new Error('Could not keep the profile');
  return folder;
}

// ─── What is measured ────────────────────────────────────────────────────────

const middle = (values) => {
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length === 0 ? NaN
    : sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
const high = (values) => {
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? NaN;
};

/** How long a start took to draw the window and the page at `address`, and what it cost. */
async function started(browser, found, name, address) {
  const first = `new Promise(done => new PerformanceObserver((list, self) => {
    for (const entry of list.getEntriesByName('first-contentful-paint')) {
      self.disconnect();
      done(performance.timeOrigin + entry.startTime);
    }
  }).observe({type: 'paint', buffered: true}))`;
  const shell = await browser.attach('chrome://yozora-shell/shell.html');
  found[`${name}: window drawn (ms)`] = await browser.run(shell, first) - browser.began;
  const page = await browser.attach(address);
  found[`${name}: page drawn (ms)`] = await browser.run(page, first) - browser.began;
  await wait(Math.max(0, browser.began + 5000 - Date.now()));
  const all = await browser.processes();
  const used = await usage(all.map((one) => one.id));
  const total = (of) => Object.values(used).reduce((sum, one) => sum + one[of], 0);
  found[`${name}: CPU in 5 s, all processes (ms)`] = total('cpu');
  found[`${name}: CPU in 5 s, browser (ms)`] = used[all.find((one) => one.type === 'browser').id].cpu;
  found[`${name}: processes`] = all.length;
  found[`${name}: memory, all processes (MB)`] = total('memory') / 1048576;
}

/** One start of a build: everything there is to know about it, by name. */
async function measure(app) {
  const found = {};
  const costs = (name, of, cost) => {
    found[`${name}: CPU for each ${of} (ms)`] = cost.cpu;
    found[`${name}: of that, the browser's (ms)`] = cost.browser;
    found[`${name}: cycles (M)`] = cost.cycles;
    found[`${name}: instructions (M)`] = cost.instructions;
    found[`${name}: CPU of the GPU process (ms)`] = cost.gpu;
  };
  const scratch = mkdtempSync(join(tmpdir(), 'yozora-bench-'));
  const profile = join(scratch, 'profile');
  copy(await template(app), profile);
  let browser;
  try {
    // ── Starting ──
    if (wants('start')) {
      browser = await Browser.start(app, profile, { address: `${site}/page/1` });
      await started(browser, found, 'start', `${site}/page/1`);
      await browser.close();
      browser = null;
      rmSync(profile, { recursive: true, force: true });
      copy(await template(app), profile);
    }
    if (options.only && [...options.only].every((name) => name === 'start')) return found;

    browser = await Browser.start(app, profile, { address: `${site}/page/1` });
    await browser.window();
    await wait(3000);
    const { shell, overlay } = browser;

    // ── Opening many tabs ──
    // Some in the other two spaces, as there are in a browser in use.
    const extra = Math.floor(options.tabs / 5);
    const plan = [['Reading', extra], ['Work', extra], ['Personal', options.tabs - 2 * extra - 1]];
    let number = 1;
    const opened = await browser.cost(async () => {
      for (const [name, count] of plan) {
        await browser.run(shell, `(async () => {
          document.querySelector('.space-button[aria-label="${name}"]').click();
          await bench.until(() => document.querySelector('.space-button[aria-label="${name}"][data-active]'));
        })()`);
        for (let at = 0; at < count; at += 1) {
          number += 1;
          await browser.send('Target.createTarget', { url: `${site}/page/${number}`, background: true });
        }
        await browser.run(shell, `bench.until(() => {
          const titles = [...document.querySelectorAll('.space-pane[data-active] [data-drop-list=tabs] .tab-row')];
          return titles.length >= ${count} && titles.every(row => !row.hasAttribute('data-loading') &&
              row.querySelector('img') && row.innerText.includes('Page '));
        }, 60000)`);
      }
      return options.tabs - 1;
    });
    if (wants('open')) costs('open', 'tab', opened);
    await wait(1500);

    // The payload of one paint, where the frame arrives as JSON.
    const rows = `document.querySelectorAll('.space-pane[data-active] [data-drop-list=tabs] .tab-row')`;
    found['window: elements'] = await browser.run(shell, `document.querySelectorAll('*').length`);

    // ── Going from tab to tab ──
    const go = (count, stride) => `(async () => {
      const out = [];
      for (let turn = 0; turn < ${count}; turn += 1) {
        const rows = [...${rows}];
        const at = rows.findIndex(row => row.hasAttribute('data-selected'));
        const row = rows[(Math.max(at, 0) + ${stride}) % rows.length];
        const id = row.dataset.nodeId;
        const pressed = bench.now();
        row.click();
        await bench.until(() => document.querySelector('[data-node-id="' + id + '"]')?.hasAttribute('data-selected'));
        const known = bench.now();
        await bench.painted();
        out.push({pressed, known: known - pressed, painted: bench.now() - pressed});
        await bench.sleep(60);
      }
      return out;
    })()`;
    await browser.run(shell, go(6, 3));
    if (wants('switch')) {
      let turns;
      const cost = await browser.cost(async () => {
        turns = await browser.run(shell, go(40, 3));
        return turns.length;
      });
      found['switch: sidebar knows (ms)'] = middle(turns.map((one) => one.known));
      found['switch: sidebar knows, 95% (ms)'] = high(turns.map((one) => one.known));
      costs('switch', 'tab', cost);
      const shown = [];
      for (const one of await browser.targets()) {
        if (one.type !== 'page' || !one.url.startsWith(site)) continue;
        shown.push(...await browser.run(await browser.attach(one.targetId), 'window.shown ?? []'));
      }
      shown.sort((a, b) => a[0] - b[0]);
      const waits = turns.map(({ pressed }) => {
        const next = shown.find(([visible]) => visible >= pressed - 1);
        return next && next[1] - pressed < 1000 ? next[1] - pressed : NaN;
      });
      found['switch: page shown (ms)'] = middle(waits);
      found['switch: page shown, 95% (ms)'] = high(waits);
    }

    // ── Going from space to space ──
    if (wants('space')) {
      let turns;
      const cost = await browser.cost(async () => {
        turns = await browser.run(shell, `(async () => {
          const out = [];
          for (let turn = 0; turn < 12; turn += 1) {
            const buttons = [...document.querySelectorAll('.space-button')];
            const at = buttons.findIndex(one => one.hasAttribute('data-active'));
            const name = buttons[(at + 1) % buttons.length].getAttribute('aria-label');
            const pressed = bench.now();
            buttons[(at + 1) % buttons.length].click();
            await bench.until(() => document.querySelector('.space-button[aria-label="' + name + '"][data-active]'));
            out.push(bench.now() - pressed);
            await bench.sleep(400);
          }
          return out;
        })()`);
        return turns.length;
      });
      found['space: sidebar knows (ms)'] = middle(turns);
      costs('space', 'space', cost);
    }

    // ── The command bar ──
    const field = `document.querySelector('input[data-action=omnibox]')`;
    const openBar = async () => {
      const ready = browser.run(overlay, `(async () => {
        await bench.until(() => ${field});
        const known = bench.now();
        await bench.painted();
        return [known, bench.now()];
      })()`);
      const pressed = await browser.run(shell, `(() => {
        const pressed = bench.now();
        document.querySelector('.space-pane[data-active] .new-tab-row').click();
        return pressed;
      })()`);
      const [known, painted] = await ready;
      return { known: known - pressed, painted: painted - pressed };
    };
    const key = async (name, code) => {
      for (const type of ['keyDown', 'keyUp']) {
        await browser.send('Input.dispatchKeyEvent',
            { type, key: name, code: name, windowsVirtualKeyCode: code }, overlay);
      }
    };
    const closeBar = async () => {
      await key('Escape', 27);
      await browser.run(overlay, `bench.until(() => !${field})`);
      await wait(150);
    };
    if (wants('bar')) {
      const turns = [];
      for (let turn = 0; turn < 10; turn += 1) {
        turns.push(await openBar());
        await wait(150);
        await closeBar();
      }
      found['bar: opens (ms)'] = middle(turns.map((one) => one.known));
      found['bar: drawn (ms)'] = middle(turns.map((one) => one.painted));
    }
    if (wants('type')) {
      const words = ['page 1', 'site2', 'saved p', 'longer', '127.0.'];
      const letters = words.join('').length;
      const waits = [];
      const cost = await browser.cost(async () => {
        for (const word of words) {
          await openBar();
          await browser.run(overlay, `(() => {
            bench.keys = [];
            bench.typed ??= addEventListener('input', () => {
              bench.keys.push({at: performance.now(), first: null, last: null});
            }, true) ?? true;
            // Moving the selection only changes attributes. Results are new rows or new words.
            bench.watch ??= new MutationObserver(() => {
              const key = bench.keys.at(-1);
              if (!key) return;
              key.last = performance.now() - key.at;
              key.first ??= key.last;
            });
            bench.watch.observe(document.querySelector('#root'), {subtree: true, childList: true, characterData: true});
          })()`);
          for (const letter of word) {
            await browser.send('Input.insertText', { text: letter }, overlay);
            await wait(110);
          }
          waits.push(...await browser.run(overlay, 'bench.watch.disconnect(), bench.keys'));
          await closeBar();
        }
        return letters;
      });
      found['type: first results (ms)'] = middle(waits.map((one) => one.first ?? NaN));
      found['type: last results (ms)'] = middle(waits.map((one) => one.last ?? NaN));
      costs('type', 'key', cost);
    }

    // ── What pages do by themselves ──
    if (wants('title')) {
      // A tab behind the others that counts in its title, as mail and chats do.
      const front = await browser.front();
      const behind = (await browser.targets()).find((one) =>
          one.type === 'page' && one.url.startsWith(site) && one.targetId !== front.id);
      const session = await browser.attach(behind.targetId);
      const cost = await browser.cost(async () => {
        for (let turn = 0; turn < 60; turn += 1) {
          await browser.run(session, `document.title = '(${turn}) Inbox'`);
          await wait(30);
        }
        return 60;
      });
      costs('title', 'change', cost);
    }
    if (wants('hover')) {
      const { session } = await browser.front();
      const cost = await browser.cost(async () => {
        for (let turn = 0; turn < 90; turn += 1) {
          await browser.send('Input.dispatchMouseEvent',
              { type: 'mouseMoved', x: 30, y: 18 + (turn % 30) * 20 }, session);
          await wait(20);
        }
        await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 500, y: 700 }, session);
        return 90;
      });
      costs('hover', 'link', cost);
    }

    // ── Dragging the edge of the sidebar ──
    if (wants('resize')) {
      const [x, y] = await browser.run(shell, `(() => {
        const box = document.querySelector('.sidebar-resizer').getBoundingClientRect();
        return [box.x + box.width / 2, box.y + box.height / 2];
      })()`);
      const mouse = (type, at, buttons) => browser.send('Input.dispatchMouseEvent',
          { type, x: at, y, button: 'left', buttons, clickCount: 1 }, shell);
      let frames;
      const cost = await browser.cost(async () => {
        await browser.run(shell, `(() => {
          bench.widths = [];
          bench.watching = true;
          let last;
          const look = () => {
            const width = document.querySelector('.shell-sidebar').offsetWidth;
            if (width !== last) bench.widths.push(performance.now());
            last = width;
            if (bench.watching) requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        })()`);
        await mouse('mousePressed', x, 1);
        for (let step = 1; step <= 90; step += 1) {
          await mouse('mouseMoved', x + (step <= 45 ? step : 90 - step) * 3, 1);
          await wait(15);
        }
        await mouse('mouseReleased', x, 0);
        frames = await browser.run(shell, '(bench.watching = false, bench.widths)');
        return 90;
      });
      const gaps = frames.slice(1).map((at, index) => at - frames[index]);
      costs('resize', 'step', cost);
      found['resize: frames that moved'] = frames.length;
      found['resize: longest wait (ms)'] = Math.max(...gaps);
    }

    // ── Doing nothing ──
    if (wants('idle')) {
      await wait(1500);
      const seconds = 8;
      const cost = await browser.cost(async () => (await wait(seconds * 1000), seconds));
      costs('idle', 'second', cost);
      found['idle: wakeups in a second'] = cost.wakeups;
    }
    if (wants('memory')) {
      const used = await usage([browser.main, ...browser.drawing]);
      found['memory: browser (MB)'] = used[browser.main].memory / 1048576;
      found['memory: sidebar (MB)'] = browser.drawing
          .reduce((sum, pid) => sum + used[pid].memory, 0) / 1048576;
    }
    // ── Starting again with all of them ──
    if (wants('restore')) {
      const { url } = await browser.front();
      // What is open is written down a moment after it changed.
      await wait(3000);
      await browser.close();
      browser = await Browser.start(app, profile);
      await started(browser, found, 'restore', url);
      const rows = await browser.run(await browser.attach('chrome://yozora-shell/shell.html'),
          `document.querySelectorAll('[data-drop-list=tabs] .tab-row').length`);
      if (rows < options.tabs) throw new Error(`Only ${rows} of ${options.tabs} tabs came back`);
    }
    return found;
  } finally {
    await browser?.close().catch(() => {});
    rmSync(scratch, { recursive: true, force: true });
  }
}

// ─── Taking turns ────────────────────────────────────────────────────────────

const results = apps.map(() => []);
let failed = false;
try {
  for (const app of apps) await template(app);
  for (let round = 0; round < options.rounds; round += 1) {
    const order = apps.map((_, index) => index);
    if (round % 2) order.reverse();
    for (const index of order) {
      const began = Date.now();
      results[index].push(await measure(apps[index]));
      console.log(`Round ${round + 1} of ${options.rounds}, ` +
          `${apps.length > 1 ? (index ? 'second' : 'first') : 'the'} build: ` +
          `${((Date.now() - began) / 1000).toFixed(0)} s`);
    }
  }
} catch (error) {
  failed = true;
  console.error(error);
}

const names = [...new Set(results.flat().flatMap((one) => Object.keys(one)))];
const summary = Object.fromEntries(names.map((name) =>
    [name, results.map((runs) => middle(runs.map((one) => one[name])))]));
const show = (value) => (Number.isFinite(value) ? value.toFixed(value < 100 ? 2 : 0) : '–').padStart(10);
console.log(`\n${options.tabs} tabs, ${options.windowed ? 'windowed' : 'headless'}, ` +
    `${options.free ? 'at the clock the Mac chose' : 'at a steady clock'}, ` +
    `the median of ${options.rounds} round(s)\n`);
for (const name of names) {
  const [one, other] = summary[name];
  const change = apps.length > 1 && one > 0 && other > 0
    ? `   ${one >= other ? `${(one / other).toFixed(2)}x less` : `${(other / one).toFixed(2)}x more`}` : '';
  console.log(`${name.padEnd(44)}${show(one)}${apps.length > 1 ? show(other) : ''}${change}`);
}
if (options.json) {
  mkdirSync(dirname(options.json), { recursive: true });
  writeFileSync(options.json, JSON.stringify({ apps, ...options, only: undefined, summary, results }, null, 1));
}
pages.close();
meter.stdin.end();
for (const one of steady) one.kill();
process.exit(failed ? 1 : 0);
