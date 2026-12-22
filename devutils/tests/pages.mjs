// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Render the standard WebUI modules with a fixture instead of a browser
// profile. Node 24 supplies the same type erasure for the Linux CI job.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browse, resource} from './webui.mjs';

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
  await go('settings&manual', '.own-page-icons');
  await wait('document.body.innerText.includes("This build is 5 weeks old")');
  assert.equal(await evaluate('!!document.querySelector("[data-item=updates]")'), false);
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
  await go('settings', '.own-page-icons');
  await go('whiteboards', '.wb-item');
  assert.equal(await evaluate(length), 1);
  assert.deepEqual(errors, []);
  console.log('Passed settings, routing, narrow layout, private mode, archive, welcome and board editing.');
});
