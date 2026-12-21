// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Render the standard WebUI modules with a fixture instead of a browser
// profile. Node 24 supplies the same type erasure for the Linux CI job.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dir = 'chrome/browser/resources/yozora_shell';
const src = process.env.YOZORA_SRC ?? join(root, 'chromium');
const built = process.env.YOZORA_OUT;
const binary = process.env.CHROME_BIN || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome');
const profile = mkdtempSync(join(tmpdir(), 'yozora-page-check-'));
const fixture = () => {
  const state = {
    incognito: location.search.includes('private=1'), profile: 'Default',
    archiveHours: 24, littleWindows: false, updates: true, automaticUpdates: true,
    appIcon: 'sunset', searchSuggestions: false, confirmToQuit: true,
    version: '0.1.2', chromiumVersion: '159.0.8154.112', built: 0,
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
  return {
    async getPageState() {return {state};},
    async getBookmarksBar() {return {entries: [{title: 'Reading', url: 'https://example.org/', children: []}]};},
    async pinBookmarks(indices) {return {count: indices.length};},
    async isDefaultBrowser() {return {isDefault: true};},
    async getBlockerUpdates() {return {known: true, on: true};},
    async readWhiteboards() {return {texts: JSON.parse(localStorage.getItem('boards') || '[]')};},
    async writeWhiteboard(id, text, revision) {
      writes.push(['board', id, revision]);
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
const mock = 'export const Setting = {kSearchSuggestions:0,kAutomaticUpdates:2,kConfirmToQuit:1,kLittleWindows:3};' +
    'export const PageHandler = {getRemote: ' + fixture.toString() + '};';

function resource(name) {
  if (name === 'yozora_page.mojom-webui.js') return ['text/javascript', mock];
  if (!/^[a-z_]+\.(js|html|png|css)$/.test(name)) return null;
  if (name.endsWith('.js')) {
    if (built) {
      const file = join(built, 'gen', dir, 'tsc', name);
      return ['text/javascript', readFileSync(file)];
    }
    const source = readFileSync(join(src, dir, name.slice(0, -3) + '.ts'), 'utf8');
    return ['text/javascript', stripTypeScriptTypes(source)];
  }
  const file = name === 'icons.png' && !built ? join(root, 'yozora/icon/choices.png') : join(src, dir, name);
  if (!existsSync(file)) return null;
  return [name.endsWith('.png') ? 'image/png' : name.endsWith('.css') ?
      'text/css' : 'text/html', readFileSync(file)];
}

const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname.slice(1);
  const item = resource(path);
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
  '--headless', '--no-first-run', '--no-default-browser-check', '--disable-sync',
  '--disable-background-networking', '--disable-extensions', '--disable-component-update',
  '--disable-default-apps', '--remote-debugging-pipe', '--user-data-dir=' + profile,
  'about:blank',
], {stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']});
const stopped = once(child, 'exit');
let logs = '';
child.stderr.on('data', chunk => logs = (logs + chunk).slice(-2000));
const requests = new Map();
const errors = [];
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
    const timer = setTimeout(() => reject(new Error('Timed out on ' + method)), 15000);
    requests.set(id, {resolve, reject, timer});
    child.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0');
  });
}

try {
  const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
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
  const go = async (page, selector) => {
    const url = origin + '/tab.html?page=' + page;
    await tab('Page.navigate', {url});
    await wait('location.href.split("#")[0] === ' + JSON.stringify(url) +
        ' && document.querySelector(' + JSON.stringify(selector) + ') !== null');
  };
  const click = label => evaluate(
      'Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === ' +
      JSON.stringify(label) + ').click()');
  const screenshot = async name => {
    if (process.env.YOZORA_PREVIEW) {
      const {data} = await tab('Page.captureScreenshot', {format: 'png'});
      writeFileSync(resolve(process.env.YOZORA_PREVIEW, name + '.png'), Buffer.from(data, 'base64'));
    }
  };
  const size = width => tab('Emulation.setDeviceMetricsOverride',
    {width, height: 840, deviceScaleFactor: 1, mobile: false});
  await tab('Runtime.enable');
  await size(1140);
  const pick = label => evaluate(
      'Array.from(document.querySelectorAll("button")).find(b => b.getAttribute("aria-label") === ' +
      JSON.stringify(label) + ').click()');
  await go('settings', '.own-page-icons');
  await wait('document.querySelectorAll(".own-page-icons input").length === 6');
  await screenshot('settings');
  await evaluate('document.querySelector("input[value=violet]").click()');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['icon', 'violet']);
  await pick('Suggest searches while typing');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), [0, true]);
  await evaluate('document.querySelector(".own-page-input").value = "docs.example.org"');
  await click('Add');
  await wait('document.body.innerText.includes("docs.example.org")');
  await pick('Remove docs.example.org');
  await wait('!document.body.innerText.includes("docs.example.org")');
  await size(390);
  await wait('document.documentElement.scrollWidth <= innerWidth');
  await screenshot('mobile');
  await go('archive', '.archive-open');
  await evaluate('document.querySelector(".archive-open").click()');
  await wait('document.body.innerText.includes("Nothing has been archived")');
  await go('welcome', '[data-item=pin]');
  await click('Pin them…');
  await wait('document.querySelector(".welcome-bar input").checked');
  await click('Pin 1 page');
  await wait('document.body.innerText.includes("1 page is pinned")');
  await go('settings&private=1', '.own-page-icons');
  assert.equal(await evaluate('document.querySelectorAll("input:enabled,[role=switch]").length'), 0);
  await go('whiteboards&private=1', '.own-page-column');
  assert.equal(await evaluate('document.querySelectorAll(".wb-tab-new").length'), 0);
  await size(1140);
  await go('whiteboards', '.wb-tabs');
  await click('New Whiteboard');
  await wait('document.querySelector(".wb-board")?.offsetWidth === 8000');
  await pick('Rectangle');
  const {x, y} = await evaluate('document.querySelector(".wb-view").getBoundingClientRect().toJSON()');
  for (const [type, dx, dy] of [['mousePressed', 110, 150], ['mouseMoved', 320, 300], ['mouseReleased', 320, 300]]) {
    await tab('Input.dispatchMouseEvent', {type, x: x + dx, y: y + dy,
      button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
  }
  const length = 'JSON.parse(JSON.parse(localStorage.boards)[0]).items.length';
  await wait(length + '=== 1 && document.querySelectorAll(".wb-handle").length === 8');
  await pick('Undo (⌘Z)');
  await wait(length + '=== 0 && !document.querySelector(".wb-item")');
  await pick('Redo (⇧⌘Z)');
  await wait(length + '=== 1 && !!document.querySelector(".wb-item")');
  await pick('Zoom in');
  await wait('document.querySelector(".wb-zoom").textContent !== "100%"');
  await click('Export');
  await wait('document.querySelectorAll(".wb-menu button").length === 3');
  await click('Export');
  await screenshot('board');
  await go('settings', '.own-page-icons');
  await go('whiteboards', '.wb-item');
  assert.equal(await evaluate(length), 1);
  assert.deepEqual(errors, []);
  console.log('Passed settings, routing, narrow layout, private mode, archive, welcome and board editing.');
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  if (child.exitCode === null) {
    await send('Browser.close').catch(() => {});
    await Promise.race([stopped, delay(2500, null, {ref: false})]);
    if (child.exitCode === null) child.kill();
  }
  await stopped;
  server.close();
  rmSync(profile, {recursive: true, force: true, maxRetries: 3});
}
