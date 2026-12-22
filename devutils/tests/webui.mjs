// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Disposable WebUI renderer shared by the page tests and the visual comparisons.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dir = 'chrome/browser/resources/yozora_shell';
const src = process.env.YOZORA_SRC ?? join(root, 'chromium');
const built = process.env.YOZORA_OUT;
const binary = process.env.CHROME_BIN || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome');
const fixture = () => {
  const params = new URLSearchParams(location.search);
  const local = params.has('manual');
  const state = {
    incognito: location.search.includes('private=1'), profile: 'Default',
    archiveHours: 24, littleWindows: false, updates: !local, automaticUpdates: true,
    appIcon: 'sunset', searchSuggestions: false, confirmToQuit: true,
    version: '0.1.2', chromiumVersion: '159.0.8154.112',
    built: local ? Date.now() - 37 * 86400000 : 0,
    spaceId: 's_a', spaces: [
      {id: 's_a', name: 'Personal', icon: '🌙', profile: 'default'},
      {id: 's_b', name: 'Work', icon: '💼', profile: 'default'},
    ],
    routes: [{pattern: 'example.com', spaceId: 's_b'}],
    archived: [{id: 't_a', title: 'Notebook', url: 'https://example.com/',
      spaceId: 's_a', archivedAt: 1712345678901}],
  };
  const writes = [];
  globalThis.testWrites = writes;
  globalThis.testBlocker = {known: !params.has('starting'), on: true};
  return {
    async getPageState() {return {state};},
    async getBookmarksBar() {return {entries: [{title: 'Reading', url: 'https://example.org/', children: []}]};},
    async pinBookmarks(indices) {return {count: indices.length};},
    async isDefaultBrowser() {return {isDefault: !local};},
    async getBlockerUpdates() {return {...globalThis.testBlocker};},
    async setBlockerUpdates(on) {
      globalThis.testBlocker.on = on;
      return {done: true};
    },
    async readWhiteboards() {
      if (new URLSearchParams(location.search).get('scene') === 'board') {
        return {texts: [JSON.stringify({id: 'sample', profileId: 'default',
          name: 'Untitled Whiteboard', items: [], createdAt: 1712345678901, updatedAt: 1712345678901})]};
      }
      return {texts: JSON.parse(localStorage.getItem('boards') || '[]')};
    },
    async writeWhiteboard(id, text, revision) {
      writes.push(['board', id, revision]);
      if (globalThis.rejectWrite) return {done: false};
      localStorage.setItem('boards', JSON.stringify([text]));
      return {done: true};
    },
    setSetting(key, value) {writes.push([key, value]);},
    setAppIcon(value) {writes.push(['icon', value]);},
    async setRoute(pattern, spaceId) {
      state.routes = state.routes.filter(item => item.pattern !== pattern);
      if (spaceId) state.routes.push({pattern, spaceId});
      return {done: true};
    },
    async restoreArchived(id) {
      state.archived = state.archived.filter(item => item.id !== id);
      return {done: true};
    },
  };
};
export const mock = 'export const Setting = {kSearchSuggestions:0,kAutomaticUpdates:2,kConfirmToQuit:1,kLittleWindows:3};' +
    'export const PageHandler = {getRemote: ' + fixture.toString() + '};';

export function resource(name) {
  if (name === 'yozora_page.mojom-webui.js') return ['text/javascript', mock];
  if (!/^[a-z_]+\.(js|html|png|css)$/.test(name)) return null;
  if (name.endsWith('.js')) {
    const script = join(src, dir, name);
    if (existsSync(script)) return ['text/javascript', readFileSync(script)];
    if (built) {
      const file = join(built, 'gen', dir, 'tsc', name);
      return ['text/javascript', readFileSync(file)];
    }
    const file = join(src, dir, name.slice(0, -3) + '.ts');
    if (!existsSync(file)) return null;
    const source = readFileSync(file, 'utf8');
    return ['text/javascript', stripTypeScriptTypes(source)];
  }
  const file = name === 'icons.png' && !existsSync(join(src, dir, name)) ? join(root, 'yozora/icon/choices.png') : join(src, dir, name);
  if (!existsSync(file)) return null;
  return [name.endsWith('.png') ? 'image/png' : name.endsWith('.css') ?
      'text/css' : 'text/html', readFileSync(file)];
}

export async function browse(respond, check, flags = []) {
  const profile = mkdtempSync(join(tmpdir(), 'yozora-page-check-'));
  const errors = [];
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname.slice(1);
    let item;
    try {
      item = path === 'ready.html'
          ? ['text/html', '<!doctype html><title>Test window</title>']
          : respond(path);
    } catch (error) {
      response.writeHead(500).end();
      errors.push(String(error));
      return;
    }
    if (!item) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': item[0] + (item[0].startsWith('text') ? '; charset=utf-8' : ''),
      'Content-Security-Policy': "script-src 'self'; object-src 'none'; require-trusted-types-for 'script'; img-src 'self' data:;",
    }).end(item[1]);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const child = spawn(binary, [
    '--headless', ...flags, '--use-mock-keychain',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-first-run', '--no-default-browser-check', '--disable-sync',
    '--disable-background-networking', '--disable-extensions', '--disable-component-update',
    '--disable-default-apps', '--remote-debugging-pipe', '--user-data-dir=' + profile,
    'about:blank',
  ], {stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']});
  const stopped = new Promise(resolve => child.once('close', resolve));
  child.on('error', error => errors.push(error.message));
  let logs = '';
  child.stderr.on('data', chunk => logs = (logs + chunk).slice(-2000));
  const requests = new Map();
  let next = 0;
  let buffer = '';
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data', chunk => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\0')) !== -1;) {
      const message = JSON.parse(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      if (message.method === 'Runtime.exceptionThrown') {
        errors.push(message.params.exceptionDetails.exception?.description);
      }
      if (!requests.has(message.id)) continue;
      const {resolve, reject, timer} = requests.get(message.id);
      requests.delete(message.id);
      clearTimeout(timer);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => {
        requests.delete(id);
        reject(new Error('Timed out on ' + method + ' ' + errors.join('\n')));
      }, 15000);
      requests.set(id, {resolve, reject, timer});
      child.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0');
    });
  }

  try {
    // A blank tab can be parked outside Yozora's visible page area. Give
    // the test a real local document before dispatching its first pointer
    // event, including when CHROME_BIN points at the previous browser.
    const ready = origin + '/ready.html';
    const {targetId} = await send('Target.createTarget', {url: ready});
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
    const tab = (method, params) => send(method, params, sessionId);
    const evaluate = async expression => {
      const result = await tab('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
      return result.result.value;
    };
    const wait = async expression => {
      for (let i = 0; i < 80; ++i) {
        if (await evaluate(expression)) return;
        await delay(50);
      }
      throw new Error('Condition failed ' + expression + '\n' + errors.join('\n') +
          '\n' + await evaluate('document.body?.innerText'));
    };
    await tab('Page.bringToFront');
    await wait('location.href === ' + JSON.stringify(ready) +
        ' && document.readyState === "complete" && !document.hidden');
    await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
    await check({origin, tab, evaluate, wait, errors});
  } catch (error) {
    console.error(logs);
    throw error;
  } finally {
    if (child.pid && child.exitCode === null && !child.signalCode) {
      await send('Browser.close').catch(() => {});
      await Promise.race([stopped, delay(2500, null, {ref: false})]);
      if (child.exitCode === null && !child.signalCode) child.kill();
    }
    await stopped;
    server.close();
    rmSync(profile, {recursive: true, force: true, maxRetries: 3});
  }
}
