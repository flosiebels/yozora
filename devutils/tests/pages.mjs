// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Render the standard WebUI modules with a fixture instead of a browser
// profile. Node 24 supplies the same type erasure for the Linux CI job.
import assert from 'node:assert/strict';
import {readdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browse, resource} from './webui.mjs';

const languages = readdirSync(new URL('../../chromium/chrome/browser/ui/yozora/translations', import.meta.url))
    .map(name => name.replace('.json', ''));

await browse(resource, async ({tab, evaluate, wait, errors, origin}) => {
  // Each visit gets a unique URL. Otherwise the page would not reload if only
  // the fragment differs.
  let visits = 0;
  const go = async (page, selector) => {
    const [query, part] = page.split('#');
    const search = '?page=' + query + '&visit=' + ++visits;
    await tab('Page.navigate', {url: origin + '/tab.html' + search + (part ? '#' + part : '')});
    await wait('location.search === ' + JSON.stringify(search) +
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
  // The actual Settings views and their native preference writes are exercised
  // by yozora/check.mjs against the browser, outside this HTTP fixture.
  await go('welcome', '[data-item=suggestions]');
  await screenshot('welcome');
  await pick('Suggest searches while typing');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['suggestions', true]);
  await pick('Keep Yozora up to date');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['updates', false]);
  await click('Open…');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['open', 'settings']);
  await size(390);
  await wait('document.documentElement.scrollWidth <= innerWidth');
  await screenshot('mobile');
  // The chosen theme colours these pages as well, and one that is already open
  // takes on another when it is looked at again.
  await go('welcome&theme=dark-blue', '[data-item=pin]');
  const themed = name => evaluate('getComputedStyle(document.documentElement)' +
      '.getPropertyValue(' + JSON.stringify(name) + ')');
  assert.equal(await themed('color-scheme'), 'dark');
  const blue = await themed('--yz-primary');
  await evaluate('testState.theme = "light-pink"; document.dispatchEvent(new Event("visibilitychange"))');
  await wait('getComputedStyle(document.documentElement).colorScheme === "light"');
  assert.notEqual(await themed('--yz-primary'), blue);
  await go('changelog&version=0.1.2', '.changelog-version');
  await screenshot('changelog');
  assert.deepEqual(await evaluate(
      'Array.from(document.querySelectorAll(".changelog-version")).map(el => el.innerText.split("\\n"))'),
  [['Yozora 0.1.2', 'November 19, 2026'], ['Yozora 0.1.1', 'November 18, 2026'],
    ['Yozora 0.1.0', 'November 17, 2026']]);
  await wait('document.documentElement.scrollWidth <= innerWidth');
  await go('library#archive', '.archive-open');
  await click('Settings');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['open', 'appearance']);
  await evaluate('document.querySelector(".archive-open").click()');
  await wait('document.body.innerText.includes("Nothing has been archived")');
  await size(1140);
  await go('library#downloads', '.downloads-row');
  const text = selector => evaluate('Array.from(document.querySelectorAll(' + JSON.stringify(selector) +
      ')).map(el => el.textContent)');
  assert.deepEqual(await text('h2'), ['Today', 'Yesterday', 'December']);
  // Names are text, whatever is in them.
  assert.deepEqual(await text('.downloads-name'), ['Installer.dmg', 'setup.exe', 'guide.pdf', 'Résumé.pdf',
    'archive.tar', 'photos.zip', '<b>bold</b>.txt']);
  await wait('document.querySelectorAll("svg.downloads-icon").length === 1');
  await screenshot('downloads');
  const press = (n, selector) => evaluate('document.querySelectorAll(".downloads-row")[' + n +
      '].querySelector(' + JSON.stringify(selector) + ').click()');
  await press(0, '[aria-label="Cancel download"]');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['cancel', 'r1']);
  assert.equal(await evaluate('document.querySelector(".downloads-row button.downloads-open") ===' +
      'document.querySelectorAll(".downloads-row")[1].querySelector(".downloads-open")'), true);
  await press(1, '.downloads-open');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['open', 'blocked-downloads']);
  await press(2, '.downloads-open');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['retry', 'r3']);
  await press(3, '.downloads-open');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['open', 'd1']);
  await press(3, '[aria-label="Show in Finder"]');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['show', 'd1']);
  await evaluate('window.rejectAct = true; testWrites.length = 0');
  await press(4, '.downloads-open');
  await wait('document.querySelector("#status").textContent === "That is not there any more"');
  await evaluate('window.rejectAct = false');
  // Files can only be taken off the list, not deleted.
  assert.equal(await evaluate('/trash|delete/i.test(document.querySelector(".library").innerHTML)'), false);
  await press(4, '[aria-label="Remove from list"]');
  assert.deepEqual(await evaluate('testWrites'), [['open', 'd2'], ['remove', 'd2']]);
  // A file that is no longer on the disk stays in the list.
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("[data-missing]")).map(el =>' +
      ' [el.querySelector(".downloads-name").textContent, el.querySelector(".downloads-open").title,' +
      ' ...Array.from(el.querySelectorAll(".downloads-act")).map(act => act.title)])'),
  [['photos.zip', 'That is not there any more', 'Remove from list']]);
  await click('Open in Finder');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['folder', '']);
  // The other rows keep their place, and the keyboard focus.
  await evaluate('window.kept = document.querySelectorAll(".downloads-row")[5]; kept.querySelector("button").focus();' +
      'testFiles.files.splice(1, 1); testFiles.running = []; testSend(testFiles)');
  assert.deepEqual(await text('.downloads-name'), ['Résumé.pdf', 'photos.zip', '<b>bold</b>.txt']);
  assert.equal(await evaluate('kept.isConnected && kept.contains(document.activeElement)'), true);
  const find = words => evaluate('(() => {const el = document.querySelector(".library-search input");' +
      'el.value = ' + JSON.stringify(words) + '; el.dispatchEvent(new Event("input"));})()');
  await find('résumé'.normalize('NFD'));
  assert.deepEqual(await text('.downloads-name'), ['Résumé.pdf']);
  await find('nowhere');
  await wait('document.body.innerText.includes("Nothing found.")');
  await find('');
  await evaluate('testSend({files: [], running: []})');
  await wait('document.body.innerText.includes("No downloads.")');
  await size(390);
  await wait('document.documentElement.scrollWidth <= innerWidth');
  // The overview shows the newest items of each kind, and the search covers all
  // of them.
  await size(1140);
  await go('library&scene=boards', '.library-tile');
  const tiles = ['Trip to Málaga', 'Untitled Whiteboard', 'example.org', 'Alcazaba'];
  assert.deepEqual(await text('h2'), ['Downloads', 'Whiteboards', 'Captures', 'Archived Tabs']);
  assert.deepEqual(await text('.downloads-name'), ['Installer.dmg', 'setup.exe', 'guide.pdf', 'Résumé.pdf']);
  assert.deepEqual(await text('.library-name'), tiles);
  // Only the whiteboard that is not empty gets a thumbnail.
  await wait('document.querySelectorAll(\'.library-tile img[src^="data:image/svg"]\').length === 1');
  await screenshot('library');
  // Thumbnails have the colours of the page, also after the system switches to
  // light or dark while the page is open.
  for (const [scheme, page] of [['dark', '#202020'], ['light', '#ffffff'], ['dark', '#202020']]) {
    await tab('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: scheme}]});
    await wait('decodeURIComponent(document.querySelector(\'.library-tile img[src^="data:image/svg"]\').src)' +
        '.includes(\'fill="' + page + '"/>\')');
  }
  await tab('Emulation.setEmulatedMedia', {features: []});
  for (const n of [0, 3]) {
    await evaluate('document.querySelectorAll(".library-tile")[' + n + '].click()');
    assert.deepEqual(await evaluate('testWrites.at(-1)'), ['whiteboard', 'trip']);
  }
  await find('museum');
  assert.deepEqual([await text('h2'), await text('.library-name')], [['Whiteboards'], [tiles[0]]]);
  await find('málaga'.normalize('NFD'));
  assert.deepEqual(await text('.library-name'), [tiles[0], tiles[2], tiles[3]]);
  await find('example');
  assert.deepEqual(await text('h2'), ['Whiteboards', 'Captures', 'Archived Tabs']);
  await evaluate('document.querySelector(".library-search input")' +
      '.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}))');
  assert.deepEqual(await text('.library-name'), tiles);
  const shown = () => evaluate('[location.hash, document.querySelector(".library-kind[aria-pressed=true]").textContent,' +
      ' document.querySelectorAll(".library-tile").length, document.querySelectorAll(".downloads-row").length]');
  await click('Captures');
  assert.deepEqual(await shown(), ['#captures', 'Captures', 2, 0]);
  await click('All');
  // A heading opens the full list and moves the focus to its button.
  await evaluate('document.querySelectorAll(".library-more")[1].click()');
  assert.deepEqual(await shown(), ['#whiteboards', 'Whiteboards', 2, 0]);
  assert.equal(await evaluate('document.activeElement.textContent'), 'Whiteboards');
  // New items stay highlighted until the page is left. They are only marked as
  // seen in a section that shows them.
  const tinted = () => evaluate('Array.from(document.querySelectorAll("[data-new]")).map(el => el.title ||' +
      ' el.querySelector("[title]").title)');
  const seen = () => evaluate('testWrites.filter(([name]) => name === "seen").map(([, names]) => names)');
  await evaluate('testAdd(["d1"], ["one.png"])');
  assert.deepEqual([await tinted(), await seen()], [[], []]);
  await click('Captures');
  assert.deepEqual([await tinted(), await seen()], [['On “Trip to Málaga”'], [['one.png']]]);
  await find('alcazaba');
  await evaluate('location.hash = "#new"');
  await wait('document.querySelectorAll(".downloads-row").length === 4');
  assert.deepEqual([await tinted(), await seen()],
      [['Résumé.pdf', 'On “Trip to Málaga”'], [['one.png'], ['d1']]]);
  assert.deepEqual(await shown(), ['', 'All', 4, 4]);
  // The overview shows every new item, even beyond its limit. A file is not
  // marked as seen before it is listed, and a deleted capture does not stay new.
  const added = () => text('.downloads-row[data-new] .downloads-name');
  await evaluate('testAdd(["d3", "later", "d4"], [])');
  assert.deepEqual([await added(), (await seen()).at(-1)],
      [['Résumé.pdf', 'photos.zip', '<b>bold</b>.txt'], ['d3', 'd4']]);
  await evaluate('testFiles.files.unshift({...testFiles.files[0], id: "later", name: "later.txt"}); testSend(testFiles)');
  assert.deepEqual([await added(), (await seen()).at(-1)],
      [['later.txt', 'Résumé.pdf', 'photos.zip', '<b>bold</b>.txt'], ['later']]);
  await evaluate('testAdd([], ["gone.png"])');
  await wait('JSON.stringify(testWrites.at(-1)) === \'["seen",["gone.png"]]\'');
  await evaluate('testAdd([], []); Object.defineProperty(document, "hidden", {value: true, configurable: true});' +
      'document.dispatchEvent(new Event("visibilitychange"))');
  assert.deepEqual(await tinted(), []);
  await evaluate('delete document.hidden');
  await click('New Whiteboard');
  await wait('testWrites.at(-1)[0] === "whiteboard" && testWrites.at(-2)[0] === "board" &&' +
      ' testWrites.at(-1)[1] === testWrites.at(-2)[1]');
  // Six new captures, and a new download before the browser has sent the list.
  const items = ['1', '2', '3', '4', '5', '6'].map(id => ({kind: 'capture', id, image: id + '.png', title: id,
    url: 'https://example.org/', x: 0, y: 0, width: 320, height: 200}));
  const images = items.map(({image}) => image);
  const board = {id: 'many', profileId: 'default', name: 'Many', items, createdAt: 1, updatedAt: 1};
  await evaluate('localStorage.setItem("boards", ' + JSON.stringify(JSON.stringify([JSON.stringify(board)])) + ')');
  await go('library&reading', '.library-tile');
  assert.deepEqual([await shown(), await seen()], [['', 'All', 5, 0], []]);
  await evaluate('testAdd(["d3"], ' + JSON.stringify(images) + ')');
  assert.deepEqual([await shown(), await seen()], [['', 'All', 7, 0], [images]]);
  await evaluate('testSend(testFiles)');
  assert.deepEqual([await shown(), (await seen()).at(-1)], [['', 'All', 7, 5], ['d3']]);
  await evaluate('localStorage.clear()');
  // The fragment selects a whiteboard, also when the page is already open.
  await go('whiteboards&scene=boards#sample', '.wb-board');
  const active = () => evaluate('document.querySelector(".wb-tab-button[aria-selected=true]").textContent');
  assert.equal(await active(), 'Untitled Whiteboard');
  await evaluate('location.hash = "#trip"');
  await wait('document.querySelectorAll(".wb-item").length === 3');
  assert.equal(await active(), 'Trip to Málaga');
  // The former Downloads and Archive URLs redirect to sections of the Library.
  // Private windows only get the downloads.
  const lead = async (page, address) => {
    await tab('Page.navigate', {url: origin + '/tab.html?page=' + page});
    await wait('location.search + location.hash === ' + JSON.stringify('?page=' + address) +
        ' && document.querySelector(".library-body > *") !== null');
  };
  await lead('downloads', 'library#downloads');
  await lead('archive', 'library#archive');
  await go('downloads&private=1', '.downloads-row');
  assert.deepEqual(await text('h1'), ['Downloads']);
  assert.equal(await evaluate('document.querySelector(".library-kinds").offsetHeight'), 0);
  assert.deepEqual(await text('.own-page-button'), ['New Whiteboard', 'Open in Finder']);
  assert.equal(await evaluate('document.querySelector(".own-page-button").offsetHeight'), 0);
  await size(390);
  await go('welcome&starting', '[data-item=blocker]');
  const lists = 'document.querySelector("[data-item=blocker] [role=switch]")';
  await wait(lists + '.disabled && document.body.innerText.includes("The blocker is still starting")');
  await evaluate('testBlocker.known = true');
  await wait('!' + lists + '.disabled && !document.body.innerText.includes("The blocker is still starting")');
  await evaluate('testBlocker.on = false; window.dispatchEvent(new Event("focus"))');
  await wait(lists + '.getAttribute("aria-checked") === "false"');
  await evaluate('testBlocker.on = true; document.dispatchEvent(new Event("visibilitychange"))');
  await wait(lists + '.getAttribute("aria-checked") === "true"');
  await pick('Keep the block lists up to date');
  await wait('!testBlocker.on && !' + lists + '.disabled');
  await go('welcome', '[data-item=pin]');
  await click('Pin them…');
  await wait('document.querySelector(".welcome-bar input").checked');
  await click('Pin 1 page');
  await wait('document.body.innerText.includes("1 page is pinned")');
  await go('welcome&manual', '[data-item=pin]');
  await wait('document.body.innerText.includes("Never. This build")');
  assert.equal(await evaluate('!!document.querySelector("[data-item=updates] button")'), false);
  await go('welcome&private=1', '[data-item=pin]');
  assert.equal(await evaluate('document.querySelectorAll("input:enabled,[role=switch]").length'), 0);
  await go('settings&private=1', '.own-page-button');
  assert.equal(await evaluate('testWrites.length'), 0);
  await click('Open Settings in a regular window');
  assert.deepEqual(await evaluate('testWrites'), [['open', 'settings']]);
  await go('whiteboards&private=1', '.own-page-column');
  assert.equal(await evaluate('document.querySelectorAll(".wb-tab-new").length'), 0);
  await size(1140);
  await go('whiteboards', '.wb-tabs');
  await click('New Whiteboard');
  await wait('!!document.querySelector(".wb-board")');
  await pick('Rectangle');
  const {x, y} = await evaluate('document.querySelector(".wb-view").getBoundingClientRect().toJSON()');
  for (const [type, dx, dy] of [['mousePressed', 110, 150], ['mouseMoved', 320, 300], ['mouseReleased', 320, 300]]) {
    await tab('Input.dispatchMouseEvent', {type, x: x + dx, y: y + dy,
      button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
  }
  const length = 'JSON.parse(JSON.parse(localStorage.boards)[0]).items.length';
  await wait(length + '=== 1 && document.querySelectorAll(".wb-handle").length === 4');
  // A failed save must leave the document editable and the warning
  // visible until a later write succeeds.
  await evaluate('window.rejectWrite = true');
  await pick('Undo (⌘Z)');
  // Writes may finish before the next animation frame enables Redo.
  await wait('!!document.querySelector(".wb-unsaved[role=alert]") && ' +
      '!document.querySelector(".wb-item") && !!document.querySelector("button[aria-label^=Redo]:enabled")');
  assert.equal(await evaluate(length), 1);
  const savedAt = 'JSON.parse(JSON.parse(localStorage.boards)[0]).updatedAt';
  const previous = await evaluate(savedAt);
  await evaluate('window.rejectWrite = false');
  await pick('Redo (⇧⌘Z)');
  await wait('!document.querySelector(".wb-unsaved") && !!document.querySelector(".wb-item")');
  assert.ok(await evaluate(savedAt) > previous);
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
  await go('welcome', '[data-item=pin]');
  await go('whiteboards', '.wb-item');
  assert.equal(await evaluate(length), 1);
  // In another language nothing may be left in English: a text that stays the
  // same is one that has no translation, unless it is listed here.
  const names = ['Yozora 0.1.2', 'Yozora 0.1.1', 'Yozora 0.1.0', 'Chromium 157',
    'Notebook', '· Personal', 'example.com · Personal', 'example.com', 'https://example.com/', 'Reading',
    '⌘T', '⌘L', '⌘S', '⌘D', 'Untitled Whiteboard', 'A',
    // What the browser says about the files, which it does in the language itself.
    'Installer.dmg', 'Installer', '.dmg', 'setup.exe', 'setup', '.exe', 'Résumé.pdf', 'Résumé', '.pdf', 'guide.pdf', 'guide',
    'archive.tar', 'archive', '.tar', 'photos.zip', 'photos', '.zip', '<b>bold</b>.txt', '<b>bold</b>', '.txt', 'Today', 'Yesterday',
    'December', 'Dec 2', '2.4 MB', '269 of 420 MB', 'Blocked. Click to review', 'Failed. Click to try again',
    // Text from the fixture's whiteboards.
    'Trip to Málaga', 'Alcazaba', 'example.org'];
  const same = {
    de: ['Whiteboards', 'Downloads', 'Ellipse', 'Ellipse (O)', 'Text', 'Text (T)', 'Orange'],
    ja: [],
  };
  const texts = () => evaluate(`(() => {
    const found = new Set([document.title]);
    const walk = document.createTreeWalker(document.body);
    for (let n; (n = walk.nextNode());) {
      if (n.nodeType === Node.TEXT_NODE) found.add(n.data.trim());
      else if (n.nodeType === Node.ELEMENT_NODE) {
        for (const name of ['aria-label', 'title', 'placeholder']) found.add(n.getAttribute(name) ?? '');
      }
    }
    return [...found].filter(text => /[a-z]{2}/i.test(text));
  })()`);
  const open = {
    'welcome': ['[data-item=pin]', async () => {
      await evaluate('document.querySelector("[data-item=pin] button").click()');
      await wait('!!document.querySelector(".welcome-bar input")');
    }],
    'welcome&manual&starting': ['[data-item=pin]'],
    'library&scene=boards': ['.library-tile'],
    'library#archive': ['.archive-open'],
    'library#downloads': ['.downloads-row'],
    'library&empty': ['.library-empty'],
    'library&empty#downloads': ['.library-empty'],
    'library&empty#whiteboards': ['.library-empty'],
    'library&empty#captures': ['.library-empty'],
    'library&empty#archive': ['.library-empty'],
    'downloads&private=1': ['.downloads-row'],
    'changelog&version=0.1.2': ['.changelog-version'],
    'settings&private=1': ['.own-page-button'],
    'whiteboards&private=1': ['.own-page-foot'],
    'whiteboards&scene=board': ['.wb-tools', async () => {
      await evaluate('document.querySelector("button[title$=\'(R)\']").click()');
      await wait('!!document.querySelector(".wb-style")');
      await evaluate('document.querySelector(".wb-tab-menu").click()');
      await wait('document.querySelectorAll(".wb-menu button").length === 3');
    }],
    'whiteboards': ['.wb-item', async () => {
      await evaluate('document.querySelector(".wb-export-button").click()');
      await wait('document.querySelectorAll(".wb-menu button").length === 3');
    }],
  };
  for (const [name, [selector, act]] of Object.entries(open)) {
    let english;
    for (const language of ['en', 'de', 'ja']) {
      await go(name.replace(/#|$/, '&lang=' + language + '$&'), selector);
      await act?.();
      assert.equal(await evaluate('document.documentElement.lang'), language);
      const seen = await texts();
      english ??= seen;
      if (language === 'en') continue;
      await screenshot(language + '-' + name.replace(/\W+/g, '-'));
      const known = [...names, ...same[language]];
      assert.deepEqual(seen.filter(text => english.includes(text) && !known.includes(text)), [], language + ' ' + name);
    }
  }
  await go('changelog&version=0.1.2&lang=de', '.changelog-version');
  assert.equal(await evaluate('document.querySelector(".changelog-version span").textContent'), '19. November 2026');
  await go('library&lang=de#archive', '.archive-open');
  await wait('document.body.innerText.includes("Ein Tab, den du einen Tag nicht angesehen hast")');
  // Texts are longer in many languages, and have to fit as well. In some the
  // page is mirrored.
  await size(390);
  for (const language of languages) {
    for (const [name, selector] of [['welcome', '.own-page-row'], ['library&scene=boards', '.library-tile'],
      ['library#archive', '.archive-row'], ['library#downloads', '.downloads-row'], ['changelog', '.changelog-version']]) {
      await go(name.replace(/#|$/, '&lang=' + language + '$&'), selector);
      await wait('document.documentElement.scrollWidth <= innerWidth &&' +
          ' document.querySelector("#page").scrollWidth <= innerWidth');
    }
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".own-page-column")).direction'),
        ['ar', 'fa', 'he', 'ur'].includes(language) ? 'rtl' : 'ltr');
    await screenshot('changelog-' + language);
    await go('library&scene=boards&lang=' + language, '.library-tile');
    await screenshot('library-' + language);
  }
  assert.deepEqual(errors, []);
  console.log('Passed settings shortcuts, themes, narrow layout, private mode, the Library, changelog, welcome, board editing and every language.');
});
