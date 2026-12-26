// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Usage: node devutils/tests/visual/compare.mjs [out/Release] [case ...]
// A case is scene-view-scheme-milliseconds-action. Trailing fields are optional.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {isDeepStrictEqual} from 'node:util';
import {browse, mock, resource} from '../webui.mjs';
import {reference} from './reference.mjs';

const out = resolve(process.argv[2] ?? process.env.YOZORA_OUT ?? 'build/src/out/Release');
const preview = join(out, 'yozora_frame_preview');
assert(existsSync(preview), 'Build yozora_frame_preview with the platform check stage first.');
const local = resolve(out, '../../../web-tools/node_modules/.bin/esbuild');
const files = reference(existsSync(local) ? local : 'esbuild');
files['testpage.js'] = ['text/javascript', mock];
files['yozora_page.mojom-webui.js'] = ['text/javascript',
  readFileSync(new URL('surface.js', import.meta.url))];
const comparisons = resolve(process.env.YOZORA_PREVIEW ?? 'build/visual-diffs');

const times = [0, 45, 95, 165, 240];
const animate = ['swipe-frame', 'newtab-overlay', 'quit-overlay', 'floating-overlay',
  'toast-overlay', 'peek-scrim', 'find-overlay', 'loading-frame'];
const standard = [
  'default', 'tabs', 'tabs-frame-dark', 'compact', 'private', 'little', 'split',
  'loading', 'fullscreen', 'work', 'floating-overlay', 'peek-scrim', 'newtab-overlay',
  'quit-overlay', 'find-overlay', 'toast-overlay', 'swipe-frame-light-140',
  // Settings is a native Chromium page now. Its screenshot belongs to
  // yozora/check.mjs, separate from comparisons with the archived shell.
  // The themes with a colour are newer than that shell. See theme.test.ts.
  // So is the Library, which replaced the Archive page.
  ...['welcome', 'whiteboards', 'board'].flatMap(scene =>
    [scene + '-page', scene + '-page-dark']),
  ...['rect', 'pen', 'text', 'shape', 'styled', 'export', 'zoom', 'note'].map(action =>
    'board-page-light-100-' + action),
  'welcome-page-light-100-scroll800',
  ...['light', 'dark'].flatMap(scheme => [
    'welcome-page-' + scheme + '-100-scroll0-manual',
    'welcome-page-' + scheme + '-100-scroll740-manual',
  ]),
  ...animate.flatMap(view => times.map(time => view + '-light-' + time)),
  'extensions-frame-light-92-open', 'extensions-frame-dark-92-open',
  'notice-overlay-light-110', 'notice-overlay-dark-110', 'folder-frame-light-119',
  'closed-frame-light-119', 'edit-frame-light-119', 'busy-frame-light-119',
  'hovered-frame-light-119', 'capture-overlay-light-119', 'splitcommand-overlay-light-119',
  'detached-frame-dark-119',
  ...['privateempty', 'privatesplit', 'privatedownload', 'privateopening'].flatMap(scene =>
    [scene + '-frame-light-98', scene + '-frame-dark-98']),
  'privateopening-overlay-dark-44',
  'privatepath-frame-light-94', 'privatepath-frame-dark-96',
  'privatefield-overlay-light-76', 'privatefield-overlay-dark-80',
  'littleorigin-frame-light-95', 'littleorigin-frame-dark-122',
  'littleempty-frame-light-100', 'littleempty-overlay-light-65', 'littleempty-overlay-dark-80',
  'littlefield-overlay-light-80', 'littlefield-overlay-dark-72',
  'address-overlay-light-86', 'address-overlay-dark-140',
  'results-overlay-light-120-type', 'results-overlay-dark-110-next', 'results-overlay-light-78-down',
  'media-frame-dark-85', 'media-frame-light-0', 'media-frame-light-45', 'media-frame-light-120',
  'paused-frame-light-90', 'paused-frame-dark-125',
  'combined-overlay-light-111', 'combined-overlay-dark-144', 'edge-frame-light-119',
  'emptycompact-overlay-light-117', 'emptycompact-frame-dark-85',
  'narrow-frame-light-82', 'wide-frame-dark-190',
  'installed-frame-light-63', 'installed-frame-dark-323',
  'second-frame-dark-116', 'second-frame-light-95',
  'tabs-frame-light-50-hover', 'tabs-frame-dark-100-hover',
  'folder-frame-light-50-collapse', 'folder-frame-dark-120-collapse',
  'tabs-frame-light-95-press', 'tabs-frame-dark-45-press',
  'floating-overlay-light-0-leave', 'floating-overlay-light-75-leave',
  'floating-overlay-light-140-leave', 'floating-overlay-dark-80-leave',
  'tabs-frame-dark-50-pin', 'tabs-frame-light-80-favorite',
  'split-frame-light-65-segment', 'private-frame-light-50-hover',
  ...['icons', 'fresh', 'aging', 'stale'].flatMap(scene =>
    ['light', 'dark'].flatMap(scheme => [48, 150].map(ms => [scene, 'frame', scheme, ms].join('-')))),
  'welcome-page-light-50-toggle', 'welcome-page-dark-90-toggle',
];
const retina = [
  'icons-frame-light-87', 'icons-frame-dark-128', 'fresh-frame-dark-78', 'aging-frame-light-70',
  'tabs-frame-dark-101', 'split-frame-dark-102', 'compact-frame-dark-101',
  'privateempty-frame-dark-101', 'privatesplit-frame-light-101',
  'privatedownload-frame-dark-101', 'privateopening-frame-light-101',
  'private-frame-light-101', 'little-frame-dark-101', 'fullscreen-frame-dark-102',
  'floating-overlay-dark-105', 'work-frame-dark-105', 'peek-scrim-dark-101',
  'newtab-overlay-light-90', 'find-overlay-dark-104',
  'quit-overlay-dark-105', 'swipe-frame-dark-145',
  'welcome-page-light-0-toggle', 'welcome-page-light-45-toggle',
  'welcome-page-light-95-toggle', 'welcome-page-light-160-toggle',
  'welcome-page-dark-101', 'board-page-dark-101-shape', 'welcome-page-light-101',
  'board-page-dark-101-pen', 'whiteboards-page-light-101',
];
const small = [
  'icons-frame-light', 'stale-frame-dark',
  'privateempty-frame-light-88', 'privatesplit-frame-dark-160',
  'tabs-frame-light', 'split-frame-light', 'compact-frame-light', 'private-frame-dark',
  'littleorigin-frame-dark', 'littleempty-overlay-light', 'little-frame-light', 'fullscreen-frame-light', 'floating-overlay-light', 'work-frame-light',
  'peek-scrim-light', 'newtab-overlay-light', 'find-overlay-dark',
  'quit-overlay-light', 'swipe-frame-light',
  'board-page-dark', 'welcome-page-light', 'whiteboards-page-light',
].map(scene => scene + '-109');

async function boardAction({tab, wait, evaluate}, action) {
  await wait('!!document.querySelector(".wb-tools")');
  const pick = label => evaluate(
    'Array.from(document.querySelectorAll("button")).find(el => el.getAttribute("aria-label")?.replace("Colour", "Color") === ' +
    JSON.stringify(label) + ').click()');
  await pick(action === 'text' ? 'Text' : action === 'pen' ? 'Draw' : 'Rectangle');
  await delay(50);
  if (!['shape', 'styled', 'export', 'zoom', 'note'].includes(action)) return;
  for (const [type, x, y] of [['mousePressed', 350, 270], ['mouseMoved', 610, 443],
      ['mouseReleased', 610, 443]]) {
    await tab('Input.dispatchMouseEvent', {type, x, y, button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
  }
  await delay(70);
  if (action === 'styled') {
    await pick('Light fill');
    await pick('Color #ff6b6b');
  }
  if (action === 'export') await evaluate("document.querySelector('.wb-export-button').click()");
  if (action === 'zoom') await pick('Zoom in');
  if (action === 'note') await pick('Sticky note');
  await delay(45);
}

// Run inside each document. Check the curves and timing data too, since
// different easing can produce the same frame at the endpoints.
function hold() {
  // Exit tests first need the entry animation to have run to completion.
  if (new URLSearchParams(location.search).get('action') === 'leave') return;
  const pause = e => {
    for (const animation of e.target.getAnimations()) {
      if (animation.playState === 'running') animation.pause();
    }
  };
  document.addEventListener('animationstart', pause, true);
  document.addEventListener('transitionrun', pause, true);
}

async function freeze(time) {
  const running = document.getAnimations();
  for (const anim of running) anim.pause();
  await Promise.all(running.map(anim => anim.ready));
  for (const anim of running) anim.currentTime = time;
  // Wait for the new transform to reach the compositor before reading
  // pixels. Sleeping for a preset number of milliseconds races vsync.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return running.map(anim => ({name: anim.animationName || anim.transitionProperty,
    timing: anim.effect.getTiming(), frames: anim.effect.getKeyframes(),
    time: anim.currentTime, progress: anim.effect.getComputedTiming().progress}));
}

async function capture(browser, test, legacy) {
  const {tab, wait, evaluate, origin, errors} = browser;
  const [scene, view = 'frame', scheme = 'light', ms = '100', action = '', mode] = test.split('-');
  const name = legacy ? 'legacy' : {frame: 'shell', page: 'tab', overlay: 'overlay', scrim: 'scrim'}[view];
  const move = (x, y) => tab('Input.dispatchMouseEvent', {type: 'mouseMoved', x, y});
  await move(-10, -10);
  const page = scene === 'board' ? 'whiteboards' : scene;
  const url = origin + '/' + name + '.html?scene=' + scene + '&view=' + view +
    '&page=' + page + '&' + scheme + '&action=' + action + (mode === 'manual' ? '&manual' : '');
  await tab('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-color-scheme', value: scheme}],
  });
  await tab('Page.navigate', {url});
  await wait('location.href.split("#")[0] === ' + JSON.stringify(url) +
      ' && document.querySelector("#root > *") !== null');
  await evaluate('document.fonts.ready.then(() => true)');
  await delay(80);
  const target = {
    hover: [85, scene === 'private' ? 16 : 360],
    pin: [52, 255], favorite: [32, 113], segment: [51, 359], press: [96, 357],
  }[action];
  if (target) {
    await move(...target);
    if (action === 'press') {
      await tab('Input.dispatchMouseEvent', {type: 'mousePressed', x: target[0],
        y: target[1], button: 'left', buttons: 1, clickCount: 1});
    }
    await delay(20);
  }
  if (scene === 'results') {
    await wait('document.activeElement?.tagName === "INPUT"');
    await tab('Input.insertText', {text: 'exa'});
    await wait('document.querySelectorAll(".command-bar-row").length === 5');
    await wait('document.activeElement.selectionStart === 3 && document.activeElement.selectionEnd === 11');
    for (let i = 0; i < (action === 'down' ? 3 : action === 'next' ? 1 : 0); ++i) {
      await tab('Input.dispatchKeyEvent', {type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown'});
      await tab('Input.dispatchKeyEvent', {type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown'});
    }
    if (action !== 'type') await wait('document.activeElement.value === "exa"');
  }
  if (action === 'collapse') {
    await evaluate("window.showScene('closed')");
    await delay(20);
  }
  if (action === 'toggle') {
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b =>
      b.getAttribute('aria-label') === 'Suggest searches while typing').click()`);
    await delay(25);
  }
  if (action === 'leave') {
    await move(70, 125);
    await delay(285);
    // Pause in the hover margin before exiting. Otherwise the Clear
    // button's 150 ms fade ends on the same vsync as the 150 ms linger.
    const edge = await evaluate(`document.querySelector('.floating-sidebar-zone')
      .getBoundingClientRect().right - 3`);
    await move(edge, 125);
    await delay(220);
    await wait("!!document.querySelector('.floating-sidebar-zone:hover') && " +
      "!document.querySelector('.sidebar:hover') && !document.getAnimations().length");
    await move(500, 300);
    await wait("!!document.querySelector('.floating-sidebar[data-leaving]')");
  }
  if (action === 'open') {
    await evaluate("document.querySelector('.extensions>button').click()");
    await delay(28);
  }
  if (scene === 'swipe') {
    await evaluate('window.showWork()');
    await delay(35);
  }
  if (scene === 'board' && action) await boardAction(browser, action);
  if (action.startsWith('scroll')) {
    await evaluate("document.querySelector('.own-page').scrollTop = " + Number(action.slice(6)));
  }
  const motion = await evaluate('(' + freeze.toString() + ')(' + Number(ms) + ')');
  if (action === 'leave') {
    assert(motion.some(a => a.name === 'translate' && a.timing.duration === 150),
      'No floating sidebar slide-out captured');
  }
  const {data} = await tab('Page.captureScreenshot', {format: 'png'});
  if (action === 'press') {
    await tab('Input.dispatchMouseEvent', {type: 'mouseReleased', x: target[0],
      y: target[1], button: 'left', buttons: 0, clickCount: 1});
  }
  assert.deepEqual(errors, [], test + ' ' + name + ' raised ' + errors.join(', '));
  return {motion, image: Buffer.from(data, 'base64')};
}

/** Finds controls in the horizontal tab layouts that are cut off or overlap. */
function crowded() {
  const parts = bar => [...bar.children].flatMap(part =>
    part.matches('.bar-address, .bar-side') ? parts(part) : part);
  const faults = [];
  for (const bar of document.querySelectorAll('.bars > .bar')) {
    // Skip empty lists, which take no space, and the bar of pinned extensions,
    // which clips those that do not fit.
    const unseen = '.extension-bar, .bar-list:has(> .bar-empty), .tab-strip-tabs:empty';
    const boxes = parts(bar).filter(part => part.offsetWidth && !part.matches(unseen))
      .map(part => [part.className, part.getBoundingClientRect()])
      .sort(([, a], [, b]) => a.left - b.left);
    boxes.forEach(([name, box], i) => {
      if (box.left < 0 || box.right > innerWidth) faults.push(name + ' is cut off');
      if (i && box.left < boxes[i - 1][1].right - 1) faults.push(name + ' is on ' + boxes[i - 1][0]);
    });
  }
  const front = document.querySelector('.bars [data-selected]');
  const list = front?.closest('[data-drop-list]').getBoundingClientRect();
  const {left, right} = front?.getBoundingClientRect() ?? {};
  if (left < list?.left - 1 || right > list?.right + 1) faults.push('the tab in front is out of sight');
  // A pinned extension may only be clipped once the tabs are at their minimum
  // width or, in a row without tabs, the address field is.
  const pinned = document.querySelector('.bars .extension-bar .extension-button:last-child');
  const bar = pinned?.offsetWidth && pinned.closest('.bar');
  if (bar && pinned.getBoundingClientRect().bottom > bar.getBoundingClientRect().bottom) {
    const first = bar.querySelector('.tab-strip-tabs:not(:empty)') ?? bar.querySelector('.address-field');
    if (first.offsetWidth > parseFloat(getComputedStyle(first).minWidth) + 1) faults.push('a pinned extension is out of sight');
  }
  return faults;
}

const sets = process.argv.length > 3 ? [[1200, 800, 1, process.argv.slice(3)]] :
  [[1200, 800, 1, standard], [1200, 800, 2, retina], [884, 612, 1, small]];
const failed = [];
let checked = 0;
const flags = ['--num-raster-threads=1', '--disable-partial-raster',
  '--disable-gpu-rasterization', '--disable-threaded-scrolling',
  '--disable-threaded-animation', '--disable-gpu', '--run-all-compositor-stages-before-draw'];

await browse((path, language) => Object.hasOwn(files, path) ? files[path] : resource(path, language), async browser => {
  await browser.tab('Runtime.enable');
  await browser.tab('Page.enable');
  // The archived pages write dates in the language of the Mac.
  await browser.tab('Emulation.setLocaleOverride', {locale: 'en-US'});
  // A board from a previous drawing must never leak into an empty-state case.
  await browser.tab('Page.addScriptToEvaluateOnNewDocument', {
    source: 'if (location.origin === ' + JSON.stringify(browser.origin) +
      ') {localStorage.clear(); (' + hold.toString() + ')();}',
  });
  for (const [width, height, deviceScaleFactor, tests] of sets) {
    files['data.json'] = ['application/json',
      execFileSync(preview, [String(width), String(height)], {maxBuffer: 8 * 1024 * 1024})];
    await browser.tab('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor, mobile: false,
    });
    for (const test of tests) {
      assert(/^[a-z0-9-]+$/.test(test), 'Invalid scene name');
      const old = await capture(browser, test, true);
      const current = await capture(browser, test, false);
      const pixels = current.image.equals(old.image);
      const motion = isDeepStrictEqual(current.motion, old.motion);
      checked++;
      if (pixels && motion) continue;
      const name = [width, height, deviceScaleFactor, test].join('-');
      console.error('Mismatch', name, {pixels, motion});
      failed.push(name);
      mkdirSync(comparisons, {recursive: true});
      for (const [key, data] of Object.entries({old, current})) {
        const path = join(comparisons, name + '-' + key);
        writeFileSync(path + '.png', data.image);
        writeFileSync(path + '.json', JSON.stringify(data.motion, null, 2));
      }
    }
    console.log(checked + ' comparisons, ' + failed.length + ' differences');
  }
  if (process.argv.length > 3) return;
  // The archived shell has no horizontal tab layouts to compare with. Instead,
  // check that their rows fit just above and below each breakpoint.
  const widths = [500, 560, 640, 641, 690, 691, 740, 741, 870, 871, 1000, 1001, 1100, 1101, 1600];
  for (const width of widths) {
    const data = execFileSync(preview, [String(width), '800'], {maxBuffer: 8 * 1024 * 1024});
    files['data.json'] = ['application/json', data];
    await browser.tab('Emulation.setDeviceMetricsOverride',
      {width, height: 800, deviceScaleFactor: 1, mobile: false});
    for (const scene of Object.keys(JSON.parse(data))) {
      if (!/^tabs(classic|compact|dynamic)/.test(scene)) continue;
      const url = browser.origin + '/shell.html?scene=' + scene + '&view=frame';
      await browser.tab('Page.navigate', {url});
      await browser.wait('location.href === ' + JSON.stringify(url) + ' && document.querySelector(".bars") !== null');
      await browser.settle();
      const faults = await browser.evaluate('(' + crowded.toString() + ')()');
      for (const fault of faults) failed.push([width, scene, fault].join(' '));
    }
  }
  console.log('Rows of tabs at ' + widths.length + ' widths');
}, flags);
assert.equal(failed.length, 0, failed.join('\n') + '\nSee the before and after frames in ' + comparisons);
