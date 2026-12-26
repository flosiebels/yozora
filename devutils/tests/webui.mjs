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
  const empty = params.has('empty');
  const state = {
    theme: params.get('theme') ?? 'system', accent: '',
    incognito: location.search.includes('private=1'), profile: 'Default',
    archiveHours: 24, searchSuggestions: false, version: params.get('version') ?? '',
    spaces: [
      {id: 's_a', name: 'Personal', icon: '🌙'},
      {id: 's_b', name: 'Work', icon: '💼'},
    ],
    archived: empty ? [] : [{id: 't_a', title: 'Notebook', url: 'https://example.com/',
      spaceId: 's_a', archivedAt: 1712345678901}],
  };
  const writes = [];
  const prefs = {updates: !local, automaticUpdates: true, tabLayout: params.get('layout') ?? 'vertical'};
  const stored = () => JSON.parse(localStorage.getItem('boards') || '[]').map(one => JSON.parse(one));
  globalThis.testState = state;
  globalThis.testWrites = writes;
  globalThis.testBlocker = {known: !params.has('starting'), on: true};
  return {
    async getPageState() {return {state};},
    async getSettings() {return {state: prefs};},
    openDestination(name) {writes.push(['open', name]);},
    setSearchSuggestions(on) {
      state.searchSuggestions = on;
      writes.push(['suggestions', on]);
    },
    async setAutomaticUpdates(on) {
      prefs.automaticUpdates = on;
      writes.push(['updates', on]);
      return {done: true};
    },
    async getBookmarksBar() {return {entries: [{title: 'Reading', url: 'https://example.org/', children: []}]};},
    async pinBookmarks(indices) {return {count: indices.length};},
    async isDefaultBrowser() {return {isDefault: !local};},
    async getBlockerUpdates() {return {...globalThis.testBlocker};},
    async setBlockerUpdates(on) {
      globalThis.testBlocker.on = on;
      return {done: true};
    },
    async readWhiteboards() {
      if (empty) return {texts: []};
      const at = 1712345678901;
      const board = {id: 'sample', profileId: 'default', name: 'Untitled Whiteboard',
        items: [], createdAt: at, updatedAt: at};
      if (params.get('scene') === 'board') return {texts: [JSON.stringify(board)]};
      if (params.get('scene') === 'boards') {
        const capture = (id, image, title, url) => ({kind: 'capture', id, image, title, url,
          x: 40, y: 40, width: 320, height: 200});
        return {texts: [
          JSON.stringify(board),
          JSON.stringify({...board, id: 'trip', name: 'Trip to Málaga', updatedAt: at + 1000, items: [
            {kind: 'text', id: 't1', x: 400, y: 60, text: 'Museum on Tuesday'},
            capture('c1', 'one.png', 'Alcazaba', 'https://www.example.com/alcazaba'),
            capture('c2', 'two.png', '', 'https://example.org/beach'),
          ]}),
          '{',
        ]};
      }
      return {texts: JSON.parse(localStorage.getItem('boards') || '[]')};
    },
    async getCaptureTimes() {return {times: {'trip/one.png': 1, 'trip/two.png': 2}};},
    openWhiteboard(id) {writes.push(['whiteboard', id]);},
    watchLibrary(client) {
      globalThis.testAdd = (files, pictures = []) => client.listeners.forEach(run => run(files, pictures));
      if (params.has('added')) globalThis.testAdd(params.get('added').split(','));
    },
    lookedAt(names) {writes.push(['seen', names]);},
    async writeWhiteboard(id, text, revision) {
      writes.push(['board', id, revision]);
      // A test can delay this and choose the result.
      if (await globalThis.holdWrite === false) return {done: false};
      const boards = stored();
      // Like the browser, reject text with half of a surrogate pair and writes
      // that are based on an older version.
      const kept = boards.find(one => one.id === id)?.updatedAt ?? 0;
      let whole = true;
      const {updatedAt} = JSON.parse(text, (_, value) => {
        if (typeof value === 'string' && !value.isWellFormed()) whole = false;
        return value;
      });
      if (globalThis.rejectWrite || !whole || kept !== revision || updatedAt <= revision) return {done: false};
      const others = boards.filter(one => one.id !== id).map(one => JSON.stringify(one));
      localStorage.setItem('boards', JSON.stringify([...others, text]));
      return {done: true};
    },
    async deleteWhiteboard(id, revision) {
      const boards = stored();
      if ((boards.find(one => one.id === id)?.updatedAt ?? 0) !== revision) return {done: false};
      localStorage.setItem('boards', JSON.stringify(boards.filter(one => one.id !== id).map(one => JSON.stringify(one))));
      return {done: true};
    },
    async writeWhiteboardImage(id, name, png) {
      writes.push(['picture', id, name]);
      return {done: (await fetch('whiteboard-image/' + id + '/' + name, {method: 'PUT', body: png})).ok};
    },
    async copyWhiteboardImage(from, name, to, newName) {
      const picture = await fetch('whiteboard-image/' + from + '/' + name);
      if (!picture.ok) return {done: null};
      const bytes = new Uint8Array(await picture.arrayBuffer());
      return this.writeWhiteboardImage(to, newName, btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')));
    },
    paste() {writes.push(['paste']);},
    watchDownloads(client) {
      const file = (id, name, group, when, missing = false) =>
          ({id, name, group, when, missing, size: missing ? '' : '2.4 MB', icon: 'file-icon/' + id});
      globalThis.testSend = value => client.listeners.forEach(run => run(value));
      globalThis.testFiles = {files: empty ? [] : [
        file('d1', 'Résumé.pdf', 'Today', '14:32'), file('d2', 'archive.tar', 'Today', '09:10'),
        file('d3', 'photos.zip', 'Yesterday', '18:05', true), file('d4', '<b>bold</b>.txt', 'December', 'Dec 2'),
      ], running: empty ? [] : [
        {id: 'r1', name: 'Installer.dmg', note: '269 of 420 MB', icon: 'file-icon/r', progress: 0.64, blocked: false, failed: false},
        {id: 'r2', name: 'setup.exe', note: 'Blocked. Click to review', icon: 'file-icon/b', progress: -1, blocked: true, failed: false},
        {id: 'r3', name: 'guide.pdf', note: 'Failed. Click to try again', icon: 'file-icon/g', progress: -1, blocked: false, failed: true}]};
      // With "reading" in the URL, the test sends the listing itself.
      if (!params.has('reading')) globalThis.testSend(globalThis.testFiles);
    },
    async actOnDownload(action, id) {
      writes.push([action, id]);
      return {done: !globalThis.rejectAct};
    },
    refreshDownloads() {writes.push(['refresh']);},
    async restoreArchived(id) {
      state.archived = state.archived.filter(item => item.id !== id);
      return {done: true};
    },
  };
};
export const mock = 'const handler = (' + fixture.toString() + ')();' +
    'export const PageHandler = {getRemote: () => handler};' +
    'export const SettingsHandler = PageHandler;' +
    'export class DownloadsClientCallbackRouter {' +
    'constructor() {this.listeners = []; this.update = {addListener: run => this.listeners.push(run)};' +
    'this.added = this.update; this.$ = {bindNewPipeAndPassRemote: () => this};}}' +
    'export {DownloadsClientCallbackRouter as LibraryClientCallbackRouter};';

// Pages are in English unless their address asks for another language, such as
// lang=de. This fills in what the browser does.
const localized = (html, language) => {
  const file = join(src, 'chrome/browser/ui/yozora/translations', language + '.json');
  const values = {
    yozoraLanguage: language,
    yozoraTexts: existsSync(file) ? JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) : '{}',
    textdirection: ['ar', 'fa', 'he', 'ur'].includes(language) ? 'rtl' : 'ltr',
  };
  return html.replace(/\$i18n\{(\w+)\}/g, (_, name) => values[name]
      .replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'));
};
export function resource(name, language = 'en') {
  if (name === 'yozora_page.mojom-webui.js') return ['text/javascript', mock];
  // A picture for every icon but the one that is to fall back.
  if (name.startsWith('file-icon/')) return name.endsWith('/b') ? null : ['image/png', readFileSync(join(root, 'yozora/icon/choices.png'))];
  if (name.startsWith('whiteboard-image/trip/')) return ['image/png', readFileSync(join(root, 'yozora/icon/choices.png'))];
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
      'text/css' : 'text/html', name.endsWith('.html') ?
      localized(readFileSync(file, 'utf8'), language) : readFileSync(file)];
}

export async function browse(respond, check, flags = []) {
  const profile = mkdtempSync(join(tmpdir(), 'yozora-page-check-'));
  const errors = [];
  const pictures = new Map();
  const server = createServer(async (request, response) => {
    const {pathname, searchParams} = new URL(request.url, 'http://127.0.0.1');
    const path = pathname.slice(1);
    let item;
    if (request.method === 'PUT') {
      let png = '';
      for await (const part of request) png += part;
      pictures.set(path, Buffer.from(png, 'base64'));
      response.writeHead(204).end();
      return;
    }
    try {
      item = path === 'ready.html'
          ? ['text/html', '<!doctype html><title>Test window</title>']
          : pictures.has(path) ? ['image/png', pictures.get(path)]
          : respond(path, searchParams.get('lang') ?? undefined);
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
    /** Waits until the page has drawn everything that was changed. */
    const settle = () => evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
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
    await settle();
    await check({origin, tab, evaluate, wait, settle, errors});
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
