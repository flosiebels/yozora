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
  await go('archive', '.archive-open');
  await click('Settings');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['open', 'appearance']);
  await evaluate('document.querySelector(".archive-open").click()');
  await wait('document.body.innerText.includes("Nothing has been archived")');
  await size(1140);
  await go('downloads', '.downloads-row');
  const text = selector => evaluate('Array.from(document.querySelectorAll(' + JSON.stringify(selector) +
      ')).map(el => el.textContent)');
  assert.deepEqual(await text('h2'), ['Today', 'Yesterday', 'December']);
  // Names are text, whatever is in them.
  assert.deepEqual(await text('.downloads-name'), ['Installer.dmg', 'setup.exe', 'Résumé.pdf',
    'archive.tar', 'Photos', '<b>bold</b>.txt']);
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
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['open', 'Résumé.pdf']);
  await press(2, '[aria-label="Show in Finder"]');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['show', 'Résumé.pdf']);
  await evaluate('window.rejectAct = true');
  await press(3, '[aria-label="Move to Trash"]');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['trash', 'archive.tar']);
  await wait('document.querySelector("#status").textContent === "This could not be moved to the Trash"');
  await click('Open in Finder');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['folder', '']);
  // What is gone from the folder is gone from the list. The rest keeps its
  // place, and the keyboard.
  await evaluate('window.kept = document.querySelectorAll(".downloads-row")[4]; kept.querySelector("button").focus();' +
      'testFiles.files.splice(1, 1); testFiles.running = []; testSend(testFiles)');
  assert.deepEqual(await text('.downloads-name'), ['Résumé.pdf', 'Photos', '<b>bold</b>.txt']);
  assert.equal(await evaluate('kept.isConnected && kept.contains(document.activeElement)'), true);
  const find = words => evaluate('(() => {const el = document.querySelector(".downloads-search input");' +
      'el.value = ' + JSON.stringify(words) + '; el.dispatchEvent(new Event("input"));})()');
  await find('résumé'.normalize('NFD'));
  assert.deepEqual(await text('.downloads-name'), ['Résumé.pdf']);
  await find('nowhere');
  await wait('document.body.innerText.includes("Nothing found.")');
  await find('');
  await evaluate('testSend({allowed: true, files: [], running: []})');
  await wait('document.body.innerText.includes("No downloads.")');
  await size(390);
  await wait('document.documentElement.scrollWidth <= innerWidth');
  await go('downloads&denied&theme=dark-blue', '.downloads-unseen');
  await click('Allow in System Settings');
  assert.deepEqual(await evaluate('testWrites.at(-1)'), ['access', '']);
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
    'Notebook', '· Personal', 'example.com', 'https://example.com/', 'Reading',
    '⌘T', '⌘L', '⌘S', '⌘D', 'Untitled Whiteboard', 'A',
    // What the browser says about the files, which it does in the language itself.
    'Installer.dmg', 'Installer', '.dmg', 'setup.exe', 'setup', '.exe', 'Résumé.pdf', 'Résumé', '.pdf',
    'archive.tar', 'archive', '.tar', 'Photos', '<b>bold</b>.txt', '<b>bold</b>', '.txt', 'Today', 'Yesterday',
    'December', 'Dec 2', '2.4 MB', '64% · 269 of 420 MB', 'Blocked. Click to review'];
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
    'archive': ['.archive-open'],
    'downloads': ['.downloads-row'],
    'downloads&denied': ['.downloads-unseen'],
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
      await go(name + '&lang=' + language, selector);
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
  await go('archive&lang=de', '.archive-open');
  await wait('document.body.innerText.includes("Ein Tab, den du einen Tag nicht angesehen hast")');
  // Texts are longer in many languages, and have to fit as well. In some the
  // page is mirrored.
  await size(390);
  for (const language of languages) {
    for (const name of ['welcome', 'archive', 'downloads', 'changelog']) {
      await go(name + '&lang=' + language, '.own-page-column');
      await wait('document.documentElement.scrollWidth <= innerWidth');
    }
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".own-page-column")).direction'),
        ['ar', 'fa', 'he', 'ur'].includes(language) ? 'rtl' : 'ltr');
    await screenshot('changelog-' + language);
    await go('downloads&lang=' + language, '.downloads-row');
    await screenshot('downloads-' + language);
  }
  assert.deepEqual(errors, []);
  console.log('Passed settings shortcuts, themes, narrow layout, private mode, archive, changelog, welcome, board editing and every language.');
});
