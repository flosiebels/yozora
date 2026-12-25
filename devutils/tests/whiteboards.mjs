// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Draws, types and drags on the whiteboards as a person does, in the real
// page with a fixture instead of a profile. `node whiteboards.mjs 'text|note'`
// runs only the parts whose names have one of the words in them.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {browse, resource} from './webui.mjs';

const [ALT, META, SHIFT] = [1, 4, 8];
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8DwnwEJMDGgAcICAGYxAgLXlZZEAAAAAElFTkSuQmCC';

const box = (id, x, y, width, height, more = {}) =>
  ({id, kind: 'rect', x, y, width, height, color: 'ink', size: 4, fill: 'none', ...more});
const note = (id, x, y, more = {}) => ({id, kind: 'note', x, y, width: 200, height: 160, text: '', color: '#f5d547', ...more});
const words = (id, x, y, text, more = {}) =>
  ({id, kind: 'text', x, y, width: 100, height: 25, text, color: 'ink', scale: 'm', hug: 600, ...more});
const card = (id, x, y) => ({id, kind: 'link', x, y, width: 280, url: 'https://example.com/', title: 'Card'});
const line = (id, x1, y1, x2, y2, more = {}) => ({id, kind: 'line', x1, y1, x2, y2, color: 'ink', size: 4, arrow: false, ...more});
const near = (value, wanted, by, what) => assert.ok(Math.abs(value - wanted) <= by, `${what}: ${value}, not ${wanted}`);

await browse(resource, async ({tab, evaluate, wait, errors, origin}) => {
  // ── The hands ──

  const mouse = (type, [x, y], more = {}) => tab('Input.dispatchMouseEvent', {
    type, x, y, button: type === 'mouseMoved' && !more.buttons ? 'none' : 'left',
    buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, ...more,
  });
  const drag = async (points, modifiers = 0, hold = false) => {
    await mouse('mouseMoved', points[0], {modifiers});
    await mouse('mousePressed', points[0], {modifiers});
    for (const [index, point] of points.slice(1).entries()) {
      const [x, y] = points[index];
      // On the way, and there.
      await mouse('mouseMoved', [(x + point[0]) / 2, (y + point[1]) / 2], {buttons: 1, modifiers});
      await mouse('mouseMoved', point, {buttons: 1, modifiers});
    }
    if (!hold) await mouse('mouseReleased', points.at(-1), {modifiers});
    await settle();
  };
  const click = async (point, more = {}) => {
    await mouse('mouseMoved', point);
    for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, point, more);
    await settle();
  };
  const twice = async point => {
    await click(point);
    await click(point, {clickCount: 2});
  };
  const CODES = {Escape: 27, Enter: 13, Backspace: 8, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40};
  const key = async (name, modifiers = 0) => {
    const code = CODES[name] ?? name.toUpperCase().charCodeAt(0);
    const text = name.length === 1 && !(modifiers & META) ? name : undefined;
    for (const type of ['keyDown', 'keyUp']) {
      await tab('Input.dispatchKeyEvent', {type, key: name, windowsVirtualKeyCode: code, modifiers, ...(type === 'keyDown' && {text})});
    }
    await settle();
  };
  const type = async text => {
    await tab('Input.insertText', {text});
    await settle();
  };
  const wheel = async (point, deltaX, deltaY, modifiers = 0) => {
    await tab('Input.dispatchMouseEvent', {type: 'mouseWheel', x: point[0], y: point[1], deltaX, deltaY, modifiers});
    await settle();
  };
  /** Until what was done is drawn. */
  const settle = () => evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');

  // ── The eyes ──

  const url = origin + '/tab.html?page=whiteboards';
  /** Shows boards that are on disk; the last changed one is open. */
  const open = async (...boards) => {
    await tab('Page.navigate', {url: origin + '/ready.html'});
    await wait('document.title === "Test window"');
    const files = boards.map((items, index) => JSON.stringify({
      id: 'b' + (index + 1), profileId: 'default', name: 'Board ' + (index + 1), items, createdAt: index + 1, updatedAt: index + 1,
    }));
    await evaluate('localStorage.setItem("boards", ' + JSON.stringify(JSON.stringify(files)) + ')');
    await tab('Page.navigate', {url});
    await wait('location.href.startsWith(' + JSON.stringify(url) + ') && !!document.querySelector(".wb-board")');
    await settle();
  };
  const file = (id = 'b1') => evaluate(`(localStorage.boards ? JSON.parse(localStorage.boards) : []).map(text => JSON.parse(text)).find(({id}) => id === ${JSON.stringify(id)}) ?? null`);
  /** The things on the board that is open, as they are on disk. */
  const items = async () => (await file(await evaluate('location.hash.slice(1)'))).items;
  const item = async id => (await items()).find(one => one.id === id);
  /** Waits until something holds of the things on disk. */
  const until = async (test, what) => {
    let found;
    for (let tries = 0; tries < 160; ++tries) {
      found = await items();
      if (test(found)) return found;
      await delay(25);
    }
    assert.fail(what + ': ' + JSON.stringify(found));
  };
  /** Where a place on the board is in the window. */
  const on = async (x, y) => {
    const [left, top, zoom] = await evaluate(`(() => {
      const view = document.querySelector('.wb-view').getBoundingClientRect();
      const camera = new DOMMatrix(getComputedStyle(document.querySelector('.wb-camera')).transform);
      return [view.x + camera.e, view.y + camera.f, new DOMMatrix(getComputedStyle(document.querySelector('.wb-board')).transform).a];
    })()`);
    return [left + x * zoom, top + y * zoom];
  };
  const rect = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect().toJSON() ?? null`);
  const count = selector => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const hidden = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).hidden`);
  const press = label => evaluate(`Array.from(document.querySelectorAll('button')).find(b => [b.textContent.trim(), b.getAttribute('aria-label')].includes(${JSON.stringify(label)})).click()`).then(settle);
  const sent = kind => evaluate(`testWrites.filter(([name]) => name === ${JSON.stringify(kind)}).length`);
  /** As the Edit menu does it. A browser without windows has a clipboard of its own. */
  const edit = async command => {
    await tab('Input.dispatchKeyEvent', {type: 'keyDown', key: '', commands: [command]});
    await settle();
  };
  /** Pastes what another program could have put on the clipboard. */
  const picture = (name = 'x.png') => `
    const bytes = Uint8Array.from(atob('${PNG}'), c => c.charCodeAt(0));
    clip.items.add(new File([bytes], '${name}', {type: 'image/png'}));`;
  const paste = fill => evaluate(`(() => {
    const clip = new DataTransfer();
    ${fill}
    document.body.dispatchEvent(new ClipboardEvent('paste', {clipboardData: clip, bubbles: true, cancelable: true}));
  })()`).then(settle);

  /** Pastes a picture that takes until `develop()` is called to be read. */
  const slowly = async (fill = picture()) => {
    await evaluate(`{
      delete globalThis.develop;
      const {decode} = HTMLImageElement.prototype;
      HTMLImageElement.prototype.decode = function() {
        HTMLImageElement.prototype.decode = decode;
        return new Promise(done => { globalThis.develop = done; }).then(() => decode.call(this));
      };
    }`);
    await mouse('mouseMoved', await on(4300, 3200));
    await paste(fill);
    await wait('!!globalThis.develop');
  };

  /** Changes a board as another window does, and what puts something on it. */
  const changed = (change, id = 'b1') => `{
    const boards = JSON.parse(localStorage.boards).map(text => JSON.parse(text));
    const board = boards.find(({id}) => id === '${id}');
    (${change})(board);
    board.updatedAt += 1;
    localStorage.boards = JSON.stringify(boards.map(one => JSON.stringify(one)));
  }`;
  const elsewhere = (change, id) => evaluate(changed(change, id));
  const put = item => `board => board.items.push(${JSON.stringify(item)})`;
  const comeBack = () => evaluate('window.dispatchEvent(new Event("focus"))').then(() => delay(60)).then(settle);

  // ── The tabs ──

  const tabs = () => evaluate('Array.from(document.querySelectorAll(".wb-tab-button"), tab => tab.textContent)');
  const current = () => evaluate('document.querySelector("[data-current] .wb-tab-button")?.textContent');
  /** The middle of a tab, or of something else that is there more than once. */
  const middle = async (index, selector = '.wb-tab') => {
    const {x, y, width, height} = await evaluate(`document.querySelectorAll('${selector}')[${index}].getBoundingClientRect().toJSON()`);
    return [x + width / 2, y + height / 2];
  };
  const choose = async (index, label) => {
    await click(await middle(index, '.wb-tab-menu'));
    await chooseFrom(label);
  };
  const chooseFrom = label => evaluate(`Array.from(document.querySelectorAll('.wb-menu button')).find(b => b.textContent === ${JSON.stringify(label)}).click()`).then(settle);

  // ── What is done on a board ──

  const parts = {
    async 'a text is as wide as its words'() {
      await open([]);
      await key('t');
      await click(await on(3700, 2800));
      const empty = await rect('.wb-frame');
      assert.ok(empty.width < 30, 'the frame of an empty text: ' + empty.width);
      await type('Hello');
      const short = await rect('.wb-frame');
      assert.ok(short.width > 30 && short.width < 80, 'the frame of a short text: ' + short.width);
      await type(' to the world');
      assert.ok((await rect('.wb-frame')).width > short.width * 2);
      await key('Escape');
      const [text] = await until(all => all[0]?.text === 'Hello to the world', 'the text');
      const seen = await rect('.wb-text');
      near(seen.width, text.width, 1.5, 'the width that is kept');
      near(seen.height, text.height, 1, 'the height that is kept');
      // It can be taken anywhere to be moved.
      await drag([await on(text.x + text.width / 2, text.y + 12), await on(text.x + text.width / 2 + 100, text.y + 52)]);
      assert.partialDeepStrictEqual((await items())[0], {x: text.x + 100, y: text.y + 40, width: text.width});
      // An empty text is nothing, and nothing to undo.
      await key('t');
      await click(await on(3700, 3100));
      await key('Escape');
      assert.equal((await items()).length, 1);
      await key('z', META);
      assert.equal((await items())[0].x, text.x);
    },

    async 'a long text breaks, and its sides and corners are dragged'() {
      await open([]);
      await key('t');
      await click(await on(3700, 2800));
      await type('Many words that somebody types without an end to the line, so that it has to break somewhere all the same.');
      await key('Escape');
      const [text] = await until(all => all.length === 1, 'the text');
      assert.ok(text.width <= 600 && text.height > 40, JSON.stringify(text));
      let frame = await rect('.wb-frame');
      const side = [frame.right, frame.y + frame.height / 2];
      await drag([side, [side[0] - 350, side[1]]]);
      const [narrow] = await items();
      near(narrow.width, text.width - 350, 2, 'the width it was given');
      assert.ok(narrow.height > text.height && narrow.hug === undefined && narrow.x === text.x);
      frame = await rect('.wb-frame');
      await twice([frame.right, frame.y + frame.height / 2]);
      assert.partialDeepStrictEqual((await items())[0], {width: text.width, height: text.height, hug: 600});
      // A corner makes the letters larger, and stays under the pointer.
      frame = await rect('.wb-frame');
      await drag([[frame.right, frame.bottom], [frame.right - frame.width * 0.4, frame.bottom - frame.height * 0.4]]);
      const [smaller] = await items();
      const corner = await rect('.wb-frame');
      near(smaller.font, 18 * (corner.width - 10) / (frame.width - 10), 0.2, 'the size of the letters');
      near(corner.bottom, frame.bottom - frame.height * 0.4, 3, 'the corner');
      assert.partialDeepStrictEqual(smaller, {x: text.x, y: text.y});
    },

    async 'a shape that is picked out is dragged from anywhere in it'() {
      await open([]);
      await key('r');
      await click(await on(4000, 3000));
      await until(all => all.length === 1, 'the rectangle');
      assert.partialDeepStrictEqual((await items())[0], {x: 3920, y: 2945, width: 160, height: 110});
      assert.equal(await count('.wb-handle'), 4);
      await drag([await on(3990, 2990), await on(4090, 3040)]);
      assert.partialDeepStrictEqual((await items())[0], {x: 4020, y: 2995, width: 160, height: 110});
      // And one that is not, if nothing else is in it.
      await click(await on(3700, 2800));
      assert.equal(await hidden('.wb-frame'), true);
      await drag([await on(4100, 3050), await on(4000, 3000)]);
      assert.partialDeepStrictEqual((await items())[0], {x: 3920, y: 2945});
      assert.equal(await hidden('.wb-frame'), false);
      // Its sides are taken hold of anywhere.
      const frame = await rect('.wb-frame');
      await drag([[frame.right, frame.y + 30], [frame.right + 60, frame.y + 30]]);
      assert.partialDeepStrictEqual((await items())[0], {x: 3920, y: 2945, width: 220, height: 110});
    },

    async 'a frame around things leaves them within reach'() {
      await open([box('frame', 3700, 2700, 600, 500), note('n', 3800, 2800)]);
      // Within it a press begins to pick out things.
      await drag([await on(3750, 2750), await on(3900, 2900)]);
      assert.deepEqual((await items()).map(({x}) => x), [3700, 3800]);
      await key('Backspace');
      assert.deepEqual((await until(all => all.length === 1, 'the frame alone')).map(({id}) => id), ['frame']);
      await key('z', META);
      // A click picks it out, and from then on it is dragged from anywhere.
      await click(await on(4200, 3100));
      await drag([await on(4200, 3100), await on(4250, 3100)], META);
      assert.deepEqual((await items()).map(({x}) => x), [3750, 3800]);
      // But for the note, which is meant when it is pressed on.
      await drag([await on(3900, 2900), await on(3900, 2950)], META);
      assert.deepEqual((await items()).map(({x, y}) => [x, y]), [[3750, 2700], [3800, 2850]]);
    },

    async 'text in a shape stays in it'() {
      await open([box('a', 3900, 2900, 160, 110), box('d', 3600, 2900, 160, 110, {kind: 'diamond'})]);
      await twice(await on(3980, 2955));
      await type('Yes');
      await key('Escape');
      assert.partialDeepStrictEqual(await item('a'), {text: 'Yes', x: 3900, y: 2900, width: 160, height: 110});
      // It gets larger around its middle when there is no room for more.
      await key('Enter');
      await type(', and quite a few more words than there is room for in a shape of this size at first');
      await key('Escape');
      const {x, y, width, height, text} = await item('a');
      assert.ok(text.startsWith('Yes, and') && height > 110, text + ' ' + height);
      assert.deepEqual([x + width / 2, y + height / 2], [3980, 2955]);
      await click(await on(3680, 2955));
      await key('Enter');
      await type('Donaudampfschifffahrt?');
      const seen = await evaluate(`(() => {
        const field = document.querySelector('.wb-field').getBoundingClientRect();
        const shape = document.querySelector('.wb-shape[data-typing]').getBoundingClientRect();
        return [field.height, field.left - shape.left, shape.right - field.right, shape.width];
      })()`);
      assert.ok(seen[0] < 40 && seen[1] > 0 && seen[2] > 0 && seen[3] > 160, 'one line, in the diamond: ' + seen);
      await key('Escape');
      // All of its text taken away, it is a shape without any.
      await twice(await on(3680, 2955));
      await key('a', META);
      await evaluate('document.querySelector(".wb-field").select()');
      await key('Backspace');
      await key('Escape');
      assert.equal('text' in await item('d'), false);
    },

    async 'a note grows with its text, and gets smaller again'() {
      await open([]);
      await key('n');
      await click(await on(4000, 3000));
      await type('word '.repeat(80));
      await key('Escape');
      const [{height, text, x, y}] = await until(all => all.length === 1, 'the note');
      assert.ok(height > 200 && text.length > 300, height + ' ' + text.length);
      assert.deepEqual([x, y], [3900, 2920]);
      await twice(await on(4000, 2960));
      await evaluate('document.querySelector(".wb-field").select()');
      await type('short');
      await key('Escape');
      assert.partialDeepStrictEqual((await items())[0], {text: 'short', height: 160, y: 2920});
    },

    async 'an arrow holds on to what it points at'() {
      await open([box('a', 3600, 2900, 160, 110), box('b', 4100, 2900, 160, 110), note('n', 4100, 3150)]);
      await key('a');
      await drag([await on(3750, 2950), await on(3900, 2960), await on(4120, 2950)]);
      const arrow = (await items()).at(-1);
      assert.partialDeepStrictEqual(arrow, {kind: 'line', arrow: true, from: {id: 'a'}, to: {id: 'b'}, y1: 2955, y2: 2955});
      assert.ok(arrow.x1 > 3762 && arrow.x1 < 3776 && arrow.x2 > 4084 && arrow.x2 < 4098, 'from edge to edge: ' + JSON.stringify(arrow));
      // It goes where they go.
      await click(await on(4180, 2955));
      await drag([await on(4180, 2955), await on(4180, 3055)], META);
      assert.ok((await item(arrow.id)).y2 > 2990);
      // An end is taken off, and put on something else.
      const {x1, y1, x2, y2} = await item(arrow.id);
      await click(await on((x1 + x2) / 2, (y1 + y2) / 2));
      assert.equal(await count('.wb-handle'), 2);
      await drag([await on(x2, y2), await on(4110, 3240)]);
      assert.equal((await item(arrow.id)).to.id, 'n');
      await drag([await on((await item(arrow.id)).x2, (await item(arrow.id)).y2), await on(3950, 3300)]);
      assert.partialDeepStrictEqual(await item(arrow.id), {x2: 3950, y2: 3300});
      assert.equal('to' in await item(arrow.id), false);
      // What held it is gone, and it stays where it was.
      const before = await item(arrow.id);
      await click(await on(3680, 2955));
      await key('Backspace');
      const after = await item(arrow.id);
      assert.equal('from' in after, false);
      assert.deepEqual([after.x1, after.y1], [before.x1, before.y1]);
    },

    async 'things line up'() {
      await open([box('a', 3600, 2800, 160, 110), box('b', 3700, 3100, 160, 110)]);
      await drag([await on(3780, 3155), await on(3740, 3160), await on(3684, 3163)], 0, true);
      assert.ok((await evaluate('document.querySelector(".wb-guide").getAttribute("d")')).startsWith('M3600'));
      await mouse('mouseReleased', await on(3684, 3163));
      await settle();
      assert.partialDeepStrictEqual(await item('b'), {x: 3600, y: 3108});
      assert.equal(await evaluate('document.querySelector(".wb-guide").getAttribute("d")'), '');
      // With ⌘ they do not, with ⇧ they go straight, and with ⌥ a copy goes.
      await drag([await on(3680, 3163), await on(3684, 3163)], META);
      assert.equal((await item('b')).x, 3604);
      await drag([await on(3680, 3163), await on(3900, 3180)], SHIFT);
      assert.partialDeepStrictEqual(await item('b'), {y: 3108});
      await drag([await on(3900, 3163), await on(3900, 3400)], ALT);
      assert.equal((await items()).length, 3);
      assert.equal((await item('b')).y, 3108);
    },

    async 'several things are picked out, moved and made larger together'() {
      await open([box('a', 3700, 2800, 100, 100, {fill: 'solid'}), note('n', 3900, 2800), words('t', 3700, 3050, 'Some words'), line('l', 4300, 2800, 4300, 3000)]);
      await drag([await on(3650, 2750), await on(3950, 2850)]);
      assert.equal(await count('.wb-handle'), 4);
      // One more with ⇧, and one less.
      await click(await on(3730, 3062), {modifiers: SHIFT});
      await click(await on(4000, 2900), {modifiers: SHIFT});
      await drag([await on(3750, 2850), await on(3750, 2870)], META);
      const [a, n, t] = await items();
      assert.deepEqual([a.y, n.y, t.y], [2820, 2800, 3070]);
      await key('a', META);
      const frame = await rect('.wb-frame');
      await drag([[frame.right, frame.bottom], [frame.right + frame.width / 2, frame.bottom + frame.height / 2]]);
      const large = await items();
      near(large[0].width, 150, 5, 'the width of the square');
      near(large[1].width, 300, 8, 'the width of the note');
      near(large[2].font, 27, 1, 'the letters of the text');
      near(large[1].font, 22.5, 1, 'the letters on the note');
      await key('z', META);
      assert.equal((await items())[0].width, 100);
    },

    async 'things are copied, cut and pasted'() {
      await open([box('a', 3700, 2800, 100, 100, {fill: 'solid', text: 'Copied'}), note('n', 3900, 2800, {text: 'Note'}), line('l', 3800, 2850, 3900, 2850, {arrow: true, from: {id: 'a', x: 1, y: 0.5}, to: {id: 'n', x: 0, y: 0.5}})], []);
      await press('Board 1');
      await key('a', META);
      await evaluate('addEventListener("paste", e => { window.words = e.clipboardData.getData("text/plain"); })');
      await edit('copy');
      await mouse('mouseMoved', await on(4000, 3050));
      await edit('paste');
      const all = await until(found => found.length === 6, 'pasted');
      assert.equal(await evaluate('words'), 'Copied\nNote');
      const [a, n, l] = all.slice(3);
      near(a.x + (n.x + n.width - a.x) / 2, 4000, 2, 'the middle of what was pasted');
      assert.deepEqual([l.from.id, l.to.id], [a.id, n.id]);
      // What was pasted is picked out.
      await edit('cut');
      assert.equal((await items()).length, 3);
      // On another board.
      await press('Board 2');
      await mouse('mouseMoved', await on(4000, 3000));
      await edit('paste');
      assert.equal((await until(found => found.length === 3, 'pasted on another board'))[0].text, 'Copied');
      // The same twice is not one on top of the other.
      await edit('paste');
      const twiceNow = await until(found => found.length === 6, 'pasted twice');
      assert.notDeepEqual([twiceNow[0].x, twiceNow[0].y], [twiceNow[3].x, twiceNow[3].y]);
      await key('d', META);
      assert.equal((await items()).length, 9);
    },

    async 'text, addresses and pictures are pasted and dropped'() {
      await open([]);
      await mouse('mouseMoved', await on(4000, 3000));
      await paste('clip.setData("text/plain", "Two lines\\r\\nof text\\n")');
      assert.partialDeepStrictEqual((await until(all => all.length === 1, 'text'))[0], {kind: 'text', text: 'Two lines\nof text'});
      await paste('clip.setData("text/plain", " https://www.example.com/a/page ")');
      assert.partialDeepStrictEqual((await until(all => all.length === 2, 'an address'))[1],
          {kind: 'link', url: 'https://www.example.com/a/page', title: 'example.com/a/page'});
      await paste(picture());
      const [, , shot] = await until(all => all.length === 3, 'a picture');
      assert.partialDeepStrictEqual(shot, {kind: 'capture', url: '', width: 4, height: 4});
      await wait('Array.from(document.images).some(image => image.src.endsWith(' + JSON.stringify(shot.image) + ') && image.naturalWidth === 2)');
      // What is no web address is only text, and a page cannot bring in just anything.
      await paste('clip.setData("text/plain", "javascript:alert(1)")');
      assert.equal((await until(all => all.length === 4, 'text again'))[3].kind, 'text');
      await paste('clip.setData("application/x-yozora-board", JSON.stringify({board: "../up", items: [{id: "x", kind: "link", x: 0, y: 0, url: "file:///etc"}]}))');
      assert.equal((await items()).length, 4);
      const [x, y] = await on(3700, 2700);
      await evaluate(`(() => {
        const dataTransfer = new DataTransfer();
        dataTransfer.setData('text/uri-list', 'https://example.org/');
        document.querySelector('.wb-view').dispatchEvent(new DragEvent('drop', {dataTransfer, clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true}));
      })()`);
      const dropped = (await until(all => all.length === 5, 'dropped'))[4];
      assert.equal(dropped.url, 'https://example.org/');
      near(dropped.x + dropped.width / 2, 3700, 1, 'where it was dropped');
      // The Finder copies a picture with its name. A spreadsheet copies words with a picture of them.
      await paste('clip.setData("text/plain", "Holiday 1.png");' + picture('Holiday 1.png'));
      await paste('clip.setData("text/plain", "One\\tTwo");' + picture());
      const last = (await until(all => all.length === 7, 'both')).slice(-2);
      assert.partialDeepStrictEqual(last, [{kind: 'capture', width: 4}, {kind: 'text', text: 'One\tTwo'}]);
    },

    async 'an emoji that is cut in two does not keep a board from being saved'() {
      await open([]);
      await mouse('mouseMoved', await on(4000, 3000));
      const long = 'a'.repeat(19_999);
      await paste(`clip.setData('text/plain', '${long}😀')`);
      assert.equal((await until(all => all.length === 1, 'the text'))[0].text, long);
      await paste(`clip.setData('text/plain', 'https://example.com/${'a'.repeat(287)}😀')`);
      assert.equal((await until(all => all.length === 2, 'the address'))[1].title, 'example.com/' + 'a'.repeat(287));
      await twice(await middle(0));
      await type('x'.repeat(75) + '😀y');
      await key('Enter');
      await choose(0, 'Duplicate');
      await wait('document.querySelectorAll(".wb-tab").length === 2');
      await until(all => all?.length === 2, 'its copy');
      assert.deepEqual(await tabs(), ['x'.repeat(75) + '😀y', 'x'.repeat(75) + ' 2']);
      assert.equal(await count('.wb-unsaved'), 0);
    },

    async 'a picture that takes a moment does not get in the way'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const develop = async () => {
        await evaluate('develop()');
        await until(all => all.some(({kind}) => kind === 'capture'), 'the picture');
        await settle();
      };
      await slowly();
      await twice(await on(3980, 2955));
      await type('One');
      await develop();
      await type(' two');
      await key('Escape');
      assert.partialDeepStrictEqual(await until(all => all[0].text === 'One two', 'the text'), [{id: 'a'}, {kind: 'capture'}]);
      // They are two steps, and what was typed was the last of them.
      await key('z', META);
      assert.deepEqual((await items()).map(({kind, text}) => [kind, text]), [['rect', undefined], ['capture', undefined]]);
      await key('z', META);
      assert.equal((await items()).length, 1);
      await slowly();
      await drag([await on(3980, 2955), await on(4080, 2955)], META, true);
      await develop();
      await mouse('mouseMoved', await on(4100, 3005), {buttons: 1, modifiers: META});
      await mouse('mouseReleased', await on(4100, 3005), {modifiers: META});
      await settle();
      assert.partialDeepStrictEqual(await items(), [{x: 4020, y: 2950}, {kind: 'capture'}]);
      await key('z', META);
      assert.partialDeepStrictEqual(await items(), [{x: 3900, y: 2900}, {kind: 'capture'}]);
      await key('z', META);
      assert.equal((await items()).length, 1);
    },

    async 'a picture that takes a moment gets onto its board, whatever is open by then'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      const go = async index => {
        await click(await middle(index, '.wb-tab-button'));
        await wait(`location.hash === '#b${index + 1}'`);
      };
      const arrived = async count => {
        for (let tries = 0; tries < 80; ++tries) {
          if ((await file()).items.filter(({kind}) => kind === 'capture').length === count) return settle();
          await delay(25);
        }
        assert.fail('the picture is not on its board: ' + JSON.stringify((await file()).items));
      };
      // The board was left and opened again: the picture is seen at once, and can be undone.
      await go(0);
      await slowly();
      await go(1);
      await go(0);
      await evaluate('develop()');
      await arrived(1);
      assert.equal(await count('.wb-picture'), 1);
      assert.equal(await hidden('.wb-frame'), false);
      await key('z', META);
      assert.deepEqual([(await items()).length, await count('.wb-picture')], [1, 0]);
      // The board is closed, and was changed in another window.
      await slowly();
      await go(1);
      await elsewhere('board => { board.items[0].y = 2700; }');
      await comeBack();
      await evaluate('develop()');
      await arrived(1);
      assert.equal((await file()).items[0].y, 2700);
      await go(0);
      assert.equal(await count('.wb-picture'), 1);
      // One that cannot be read: that is said where it can be seen.
      await slowly(`clip.items.add(new File([new Uint8Array(8)], 'x.png', {type: 'image/png'}));`);
      await go(1);
      await evaluate('develop()');
      await wait('document.querySelector(".wb-said")?.textContent === "It could not be copied"');
      // The board is gone. Nothing is left behind of the picture either.
      await go(0);
      await slowly();
      const before = await sent('picture');
      await evaluate('window.confirm = () => true');
      await choose(0, 'Delete');
      await wait('document.querySelectorAll(".wb-tab").length === 1');
      await evaluate('develop()');
      await delay(150);
      assert.equal(await sent('picture'), before);
      assert.equal(await file(), null);
    },

    async 'a long picture is kept, and as sharp as there is room for'() {
      const long = (width, height) => paste(`
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [${width}, ${height}];
        canvas.getContext('2d').fillRect(0, 0, ${width}, ${height});
        const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0));
        clip.items.add(new File([bytes], 'long.png', {type: 'image/png'}));`);
      const sizes = 'JSON.stringify(Array.from(document.querySelectorAll(".wb-picture"), img => [img.naturalWidth, img.naturalHeight]))';
      await open([]);
      // A page from top to bottom: its words can still be read.
      await long(1200, 8000);
      await wait(sizes + ' === "[[1162,7746]]"');
      await long(100, 60_000);
      await wait(sizes + ' === "[[1162,7746],[27,16000]]"');
      assert.equal(await count('.wb-said'), 0);
    },

    async 'every step is undone, and typing is one'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const first = await items();
      await twice(await on(3980, 2955));
      for (const letter of 'Label') await type(letter);
      await until(all => all[0].text === 'Label', 'what is typed is kept while it is typed');
      await key('Escape');
      for (let i = 0; i < 5; ++i) await key('ArrowRight');
      await key('ArrowDown', SHIFT);
      assert.partialDeepStrictEqual(await item('a'), {x: 3905, y: 2910});
      await key('z', META);
      assert.partialDeepStrictEqual(await item('a'), {x: 3900, y: 2900, text: 'Label'});
      await key('z', META);
      assert.deepEqual(await items(), first);
      await key('z', META | SHIFT);
      await key('z', META | SHIFT);
      assert.partialDeepStrictEqual(await item('a'), {x: 3905, y: 2910, text: 'Label'});
      await key('z', META | SHIFT);
      assert.partialDeepStrictEqual(await item('a'), {x: 3905});
      // Given up half way, a drag never was.
      await drag([await on(3980, 2965), await on(4100, 3100)], 0, true);
      await key('Escape');
      await mouse('mouseReleased', await on(4100, 3100));
      await settle();
      assert.partialDeepStrictEqual(await item('a'), {x: 3905, y: 2910});
      assert.equal(await evaluate('document.querySelector("button[aria-label^=Redo]").disabled'), true);
    },

    async 'lines are drawn and rubbed out'() {
      await open([]);
      await key('p');
      const wave = Array.from({length: 24}, (_, i) => [300 + i * 13, 300 + Math.sin(i / 2.5) * 40]);
      await drag(wave);
      await drag(wave.map(([x, y]) => [x, y + 150]));
      const [stroke] = await until(all => all.length === 2, 'two lines');
      assert.equal(stroke.widths.length * 2, stroke.points.length);
      assert.ok(stroke.points.length > 30, 'its points: ' + stroke.points.length);
      // The pen stays in the hand, until another tool is taken.
      assert.equal(await evaluate('document.querySelector("button[title$=\'(P)\']").getAttribute("aria-pressed")'), 'true');
      await key('e');
      await drag([[400, 200], [400, 370]], 0, true);
      assert.equal(await count('[data-fading]'), 1);
      await mouse('mouseReleased', [400, 370]);
      await until(all => all.length === 1, 'one line left');
      await key('Escape');
      assert.equal(await evaluate('document.querySelector("button[title$=\'(V)\']").getAttribute("aria-pressed")'), 'true');
    },

    async 'a line drawn by hand is whole, however long it gets'() {
      await open([]);
      await key('p');
      await mouse('mouseMoved', [300, 300]);
      await mouse('mousePressed', [300, 300]);
      // More places than one line can have, as many at a time as a busy page gets.
      await evaluate(`{
        const move = (index, more) => new PointerEvent('pointermove', {
          pointerId: 1, buttons: 1, bubbles: true, clientX: 300 + index / 48, clientY: 400 + 90 * Math.sin(index / 4), ...more});
        for (let from = 0; from < 24_000; from += 3000) {
          document.querySelector('.wb-view').dispatchEvent(move(from + 2999, {coalescedEvents: Array.from({length: 3000}, (_, index) => move(from + index))}));
        }
      }`);
      await mouse('mouseMoved', [820, 400], {buttons: 1});
      await mouse('mouseReleased', [820, 400]);
      const [{points, widths}] = await until(all => all.length === 1, 'the line');
      assert.ok(points.length > 8000 && widths.length === points.length / 2, 'its places: ' + points.length / 2);
      const [start, end] = [await on(points[0], points[1]), await on(points.at(-2), points.at(-1))];
      assert.deepEqual([start.map(Math.round), end.map(Math.round)], [[300, 300], [820, 400]]);
    },

    async 'what is drawn far out comes back as it was drawn'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const view = await rect('.wb-view');
      const center = [view.x + view.width / 2, view.y + view.height / 2];
      for (let i = 0; i < 8; ++i) await wheel(center, 0, 500, 2);
      for (let i = 0; i < 12; ++i) await wheel(center, 9000, 9000);
      // The view goes as far as the board does, and what is drawn no farther.
      assert.deepEqual((await on(54_000, 53_000)).map(Math.round), center.map(Math.round));
      const from = center.map(at => at - 200);
      for (const [name, by] of [['p', 300], ['r', 330], ['a', 360]]) {
        await key(name);
        await drag([from, center, center.map(at => at + by)]);
        await key('v');
      }
      const [, stroke, shape, arrow] = await until(all => all.length === 4, 'what was drawn');
      assert.deepEqual([Math.max(...stroke.points), arrow.x2, arrow.y2], [54_000, 54_000, 53_000]);
      assert.deepEqual([shape.x + shape.width, shape.y + shape.height], [54_000, 53_000]);
      // Something put down at the end of the board is all on it.
      await key('n');
      await click(center);
      await type('Far out');
      await key('Escape');
      assert.partialDeepStrictEqual((await until(all => all.length === 5, 'the note'))[4], {x: 53_800, y: 52_840});
    },

    async 'what is drawn from near is kept with no finer numbers than are read again'() {
      await open([box('a', 3900, 2900, 160, 110), note('n', 4200, 2900)]);
      await wheel(await on(3950, 2950), 0, -37, 2);
      let count = 2;
      for (const [name, from, to] of [['l', [310, 610], [477, 703]], ['a', [711, 201], await on(3911, 2923)], ['r', [205, 205], [303, 377]], ['p', [900, 600], [1001, 655]]]) {
        await key(name);
        await drag([from, to]);
        ++count;
        await until(all => all.length === count, 'what was drawn with ' + name);
        await key('v');
      }
      const {to} = (await items()).find(one => one.arrow);
      assert.equal(to.id, 'a');
      assert.notEqual(to.x, 0.5);
      // Made far smaller together, a note is as small as one can be.
      await key('a', META);
      const frame = await rect('.wb-frame');
      const corner = [frame.x + frame.width, frame.y + frame.height];
      await drag([corner, [frame.x + 40, frame.y + 40]]);
      assert.equal((await until(all => all.find(({id}) => id === 'n').width < 200, 'the smaller note')).find(({id}) => id === 'n').width, 40);
    },

    async 'the board is moved, and looked at from near and far'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const at = await on(3900, 2900);
      await wheel(at, 0, -30, 2);
      assert.deepEqual((await on(3900, 2900)).map(Math.round), at.map(Math.round));
      assert.notEqual(await evaluate('document.querySelector(".wb-zoom").textContent'), '100%');
      await press('Actual size');
      const [x, y] = await on(3900, 2900);
      await wheel([500, 400], 40, 60);
      assert.deepEqual((await on(3900, 2900)).map(Math.round), [x - 40, y - 60].map(Math.round));
      // Over a bar as well, where a pinch would enlarge the page otherwise.
      const bar = await rect('.wb-tools');
      const over = [bar.x + 40, bar.y + bar.height / 2];
      await wheel(over, -40, -60);
      assert.deepEqual((await on(3900, 2900)).map(Math.round), [x, y].map(Math.round));
      await wheel(over, 0, -30, 2);
      assert.equal(await evaluate('document.querySelector(".wb-zoom").textContent'), '135%');
      assert.equal(await evaluate('visualViewport.scale'), 1);
      await wheel([500, 400], 4000, 0);
      assert.equal(await hidden('.wb-lost'), false);
      await press('Show everything');
      assert.equal(await hidden('.wb-lost'), true);
      assert.equal((await items()).length, 1);
      assert.equal(await sent('board'), 0, 'nothing was changed by looking');
    },

    async 'boards from earlier versions come up as they were'() {
      const old = [
        {id: 't', kind: 'text', x: 3700, y: 2800, width: 260, height: 25, text: 'Short', color: 'ink', scale: 'm'},
        {id: 'w', kind: 'text', x: 3700, y: 2900, width: 180, height: 50, text: 'A width that it was given by hand', color: 'ink', scale: 'm'},
        {id: 's', kind: 'stroke', points: [3700, 3000, 3750, 3040, 3800, 3000], color: '#ff6b6b', size: 4},
        box('r', 3900, 2800, 160, 110), note('n', 3900, 2950, {text: 'Old'}), line('l', 3700, 3100, 3900, 3150, {arrow: true}),
      ];
      await open(old);
      assert.equal(await count('.wb-item'), 6);
      assert.ok((await rect('.wb-text')).width < 80, 'a text nobody gave a width is as wide as its words');
      assert.equal(await sent('board'), 0, 'opening it changes nothing on disk');
      await click(await on(3980, 3000));
      await key('ArrowRight');
      const now = await until(all => all.find(({id}) => id === 'n').x === 3901, 'the note moved');
      assert.deepEqual(now.filter(({id}) => 'srl'.includes(id)), old.filter(({id}) => 'srl'.includes(id)));
      assert.equal(now.find(({id}) => id === 'w').width, 180);
    },

    async 'what is put on a board from elsewhere is kept with what is typed'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      await twice(await on(3980, 2955));
      await type('One');
      await until(all => all[0].text === 'One', 'the first word');
      await elsewhere(put(card('card', 4200, 2900)));
      await type(' two');
      const both = await until(all => all.length === 2 && all[0].text === 'One two', 'the card and the words');
      assert.equal(both[1].id, 'card');
      assert.equal(await count('.wb-field'), 1);
      assert.equal(await count('.wb-unsaved'), 0);
      await key('Escape');
      assert.equal(await count('.wb-item'), 2);
      // The page is looked at again after something came: it is there, and nothing else has moved.
      const place = await on(3900, 2900);
      await elsewhere(put(card('more', 4200, 3000)));
      await evaluate('window.dispatchEvent(new Event("focus"))');
      await wait('document.querySelectorAll(".wb-item").length === 3');
      assert.deepEqual(await on(3900, 2900), place);
      // Something that was changed there and here is never written over.
      const disk = await evaluate('localStorage.boards');
      await elsewhere('board => board.items[0].x = 3000');
      await key('a', META);
      await key('ArrowRight');
      await wait('!!document.querySelector(".wb-unsaved[role=alert]")');
      assert.equal((await item('a')).x, 3000);
      // The warning goes once it can be saved again.
      await evaluate('localStorage.boards = ' + JSON.stringify(disk));
      await key('ArrowRight');
      await wait('!document.querySelector(".wb-unsaved")');
      assert.equal((await item('a')).x, 3902);
    },

    async 'typing goes on after the board was changed in another window'() {
      await open([box('a', 3900, 2900, 160, 110), box('b', 4200, 2900, 160, 110)]);
      await twice(await on(3980, 2955));
      await type('One');
      await until(all => all[0].text === 'One', 'the first word');
      // A page that was put on the board is there at once.
      await elsewhere(put(card('card', 4200, 3200)));
      await comeBack();
      assert.equal(await count('.wb-item'), 3, 'what is shown with a page');
      assert.equal(await count('.wb-field'), 1);
      // What was moved is where it was moved to, and nothing of it is lost.
      await elsewhere('board => { board.items[1].x = 4300; board.items[0].y = 2950; }');
      await comeBack();
      await type(' two');
      const now = await until(all => all.find(({id}) => id === 'a').text === 'One two', 'the second word');
      assert.deepEqual(now.map(({id, x, y}) => [id, x, y]), [['a', 3900, 2950], ['b', 4300, 2900], ['card', 4200, 3200]]);
      assert.equal(await count('.wb-unsaved'), 0);
      // Nor what was typed only a moment ago.
      await evaluate(`{
        document.execCommand('insertText', false, ', three');
        ${changed('board => { board.items[1].x = 4400; }')}
        window.dispatchEvent(new Event('focus'));
      }`);
      await type('!');
      const last = await until(all => all.find(({id}) => id === 'a').text === 'One two, three!', 'the third word');
      assert.equal(last.find(({id}) => id === 'b').x, 4400);
      assert.equal(await count('.wb-unsaved'), 0);
      // What was typed there, or taken away, is not written over by what is typed here.
      await elsewhere('board => { board.items[0].text = "Three"; }');
      await comeBack();
      assert.equal(await count('.wb-field'), 0);
      await twice(await on(3980, 3005));
      await type('Four');
      await until(all => /^T.*Four/.test(all[0].text), 'the words from there and from here');
      await elsewhere('board => board.items.shift()');
      await comeBack();
      assert.equal(await count('.wb-field'), 0);
      await delay(400);
      assert.deepEqual((await items()).map(({id}) => id), ['b', 'card']);
      assert.equal(await count('.wb-unsaved'), 0);
      assert.equal(await count('.wb-item'), 2);
    },

    async 'undoing takes away nothing that came from elsewhere'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      await press('Board 1');
      await click(await on(3980, 2955));
      await key('ArrowRight');
      await until(all => all[0].x === 3901, 'the move');
      // It comes while another board is open, and while this one is.
      await press('Board 2');
      await elsewhere(put(card('first', 4200, 2900)));
      await comeBack();
      await press('Board 1');
      assert.equal(await count('.wb-item'), 2);
      await elsewhere(put(card('second', 4200, 3000)));
      await comeBack();
      for (const [modifiers, x] of [[META, 3900], [META | SHIFT, 3901]]) {
        await key('z', modifiers);
        assert.deepEqual((await until(all => all[0].x === x, 'the step')).map(({id}) => id), ['a', 'first', 'second']);
      }
    },

    async 'what could not be saved is saved as soon as it can be'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const full = on => evaluate('globalThis.rejectWrite = ' + on);
      const unsaved = () => wait('!!document.querySelector(".wb-unsaved")');
      // Something came from elsewhere, and there is no room on the disk just when both are put together.
      await elsewhere(put(card('card', 4200, 2900)));
      await full(true);
      await click(await on(3980, 2955));
      await key('ArrowRight');
      await unsaved();
      await full(false);
      await key('ArrowRight');
      assert.deepEqual((await until(all => all[0].x === 3902, 'the next change')).map(({id}) => id), ['a', 'card']);
      assert.equal(await count('.wb-unsaved'), 0);
      // Without another change it is when the page is looked at again.
      await full(true);
      await key('ArrowRight');
      await unsaved();
      await full(false);
      await comeBack();
      await until(all => all[0].x === 3903, 'the last change');
      assert.equal(await count('.wb-unsaved'), 0);
    },

    async 'a board that got too full in two places is saved once something is taken off it'() {
      await open(Array.from({length: 1999}, (_, index) =>
        box('b' + index, 3000 + index % 50 * 40, 2000 + Math.floor(index / 50) * 40, 30, 30)));
      await elsewhere(put(card('card', 5200, 2000)));
      await key('n');
      await click([300, 300]);
      await key('Escape');
      await wait('!!document.querySelector(".wb-unsaved")');
      assert.equal((await items()).at(-1).id, 'card');
      await key('Backspace');
      const all = await until(all => all.length === 2000, 'the board');
      assert.equal(all.at(-1).id, 'card');
      assert.equal(await count('.wb-item'), 2000);
      await wait('!document.querySelector(".wb-unsaved")');
    },

    async 'nothing on a full board is lost to what is put on it from elsewhere'() {
      const many = count => Array.from({length: count}, (_, index) =>
        box('b' + index, 3000 + index % 50 * 40, 2000 + Math.floor(index / 50) * 40, 30, 30));
      // What was taken off it comes back.
      await open(many(2000));
      await click(await on(4000, 2815));
      await key('Backspace');
      await until(all => all.length === 1999, 'one less');
      await elsewhere(put(card('card', 5200, 2000)));
      await comeBack();
      await key('z', META);
      assert.equal((await until(all => all.length === 2001, 'all of them and one more')).at(-1).id, 'card');
      assert.equal(await count('.wb-item'), 2001);
      // The last that it has room for is still being typed.
      await open(many(1999));
      await key('t');
      await click([300, 300]);
      await elsewhere(put(card('card', 5200, 2000)));
      await comeBack();
      await type('The last');
      await key('Escape');
      assert.partialDeepStrictEqual((await until(all => all.length === 2001, 'both')).slice(-2), [{id: 'card'}, {text: 'The last'}]);
      // That is all: nothing more is put on it here.
      await key('n');
      await click([500, 300]);
      await wait('document.body.innerText.includes("Nothing more fits on it.")');
      // And all of it is there when the board is opened again.
      await open(await items());
      assert.equal(await count('.wb-item'), 2001);
    },

    async 'a text that is written anew stays where it is among the others'() {
      await open([words('t', 3800, 2900, 'Before'), box('b', 3700, 3000, 160, 110)]);
      await twice(await on(3820, 2912));
      await evaluate('document.querySelector(".wb-field").select()');
      await key('Backspace');
      await until(all => all.length === 1, 'nothing is kept of an empty text');
      await type('After');
      assert.deepEqual((await until(all => all.length === 2, 'the text')).map(({id}) => id), ['t', 'b']);
      await key('Escape');
      assert.partialDeepStrictEqual(await items(), [{id: 't', text: 'After'}, {id: 'b'}]);
      await key('z', META);
      assert.partialDeepStrictEqual(await items(), [{id: 't', text: 'Before'}, {id: 'b'}]);
    },

    async 'boards are named, copied and deleted from their tabs'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      assert.deepEqual(await tabs(), ['Board 1', 'Board 2']);
      await choose(0, 'Duplicate');
      await wait('document.querySelectorAll(".wb-tab").length === 3');
      assert.deepEqual(await tabs(), ['Board 1', 'Board 2', 'Board 3']);
      assert.equal((await until(all => all.length === 1, 'its copy')).length, 1);
      await choose(2, 'Rename…');
      await type('  My   plan ');
      await key('Enter');
      assert.equal(await current(), 'My plan');
      // One with nothing on it goes without a question.
      await choose(1, 'Delete');
      await wait('document.querySelectorAll(".wb-tab").length === 2');
      assert.deepEqual(await tabs(), ['Board 1', 'My plan']);
      assert.equal(await file('b2'), null);
      await evaluate('window.confirm = question => { window.asked = question; return true; }');
      await choose(1, 'Delete');
      await wait('document.querySelectorAll(".wb-tab").length === 1');
      assert.match(await evaluate('asked'), /My plan/);
      assert.equal(await current(), 'Board 1');
      assert.equal(await count('.wb-item'), 1);
      // One that never could be written is only here, and goes as well.
      await evaluate('globalThis.rejectWrite = true');
      await click(await middle(0, '.wb-tab-new'));
      await wait('!!document.querySelector(".wb-unsaved")');
      await evaluate('globalThis.rejectWrite = false');
      await choose(1, 'Delete');
      await wait('document.querySelectorAll(".wb-tab").length === 1');
      assert.equal(await count('.wb-unsaved'), 0);
    },

    async 'a board that is deleted does not come back with what was still to be written'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      await evaluate('window.confirm = () => true');
      const gone = async index => {
        await evaluate('globalThis.holdWrite = new Promise(done => { globalThis.letGo = done; }); 0');
        await key('ArrowRight');
        await choose(index, 'Delete');
        await key('ArrowRight');
        await evaluate('{ delete globalThis.holdWrite; letGo(false); }');
        await wait('document.querySelectorAll(".wb-tab").length === 1');
        await delay(60);
        assert.deepEqual(await evaluate('JSON.parse(localStorage.boards).map(text => JSON.parse(text).id)'), ['b2']);
        // Nor is there anything to ask about when the window is closed.
        assert.equal(await evaluate('window.dispatchEvent(new Event("beforeunload", {cancelable: true}))'), true);
      };
      await press('Board 1');
      await click(await on(3980, 2955));
      await gone(0);
      // One that could never be written before.
      await evaluate('globalThis.rejectWrite = true');
      await click(await middle(0, '.wb-tab-new'));
      await key('r');
      await click([500, 400]);
      await wait('!!document.querySelector(".wb-unsaved")');
      await evaluate('globalThis.rejectWrite = false');
      await gone(1);
    },

    async 'nothing gets in the way of a name that is typed, nor that in the way of anything'() {
      await open([], [], []);
      const wide = () => evaluate('Array.from(document.querySelectorAll(".wb-tab, .wb-tab-new"), tab => Math.round(tab.getBoundingClientRect().right))');
      const places = await wide();
      await twice(await middle(1));
      assert.equal(await count('.wb-tab-name'), 1);
      assert.deepEqual(await wide(), places);
      // What is clicked while a name is typed is done, and the name is kept.
      await type('Plans');
      await click(await middle(2));
      assert.deepEqual([await count('.wb-tab-name'), await current()], [0, 'Board 3']);
      assert.deepEqual(await tabs(), ['Board 1', 'Plans', 'Board 3']);
      await twice(await middle(0));
      await type('Ideas');
      await click(await middle(0, '.wb-tab-new'));
      assert.deepEqual(await tabs(), ['Ideas', 'Plans', 'Board 3', 'Untitled Whiteboard']);
      assert.equal(await current(), 'Untitled Whiteboard');
      // Given up, nothing of it is kept.
      await twice(await middle(2));
      await type('Nothing');
      await key('Escape');
      assert.equal((await tabs())[2], 'Board 3');
      // A menu is still good when something was changed while it was open.
      await click(await middle(2, '.wb-tab-menu'));
      await elsewhere('board => { board.name = "Trips"; }', 'b3');
      await comeBack();
      await chooseFrom('Rename…');
      assert.equal(await evaluate('document.querySelector(".wb-tab-name").value'), 'Trips');
      await key('Enter');
      // The keyboard is the board's after all this.
      await key('r');
      assert.equal(await evaluate('document.querySelector(".wb-view").dataset.tool'), 'rect');
    },

    async 'a menu opens where the pointer is'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const right = async point => {
        for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, point, {button: 'right', buttons: type === 'mousePressed' ? 2 : 0});
        await settle();
      };
      const choices = () => evaluate('Array.from(document.querySelectorAll(".wb-menu button"), b => b.textContent)');
      const point = await on(3980, 2955);
      await right(point);
      assert.deepEqual(await choices(), ['Cut', 'Copy', 'Paste', 'Duplicate', 'Bring to front', 'Send to back', 'Delete']);
      const menu = await rect('.wb-menu');
      near(menu.x, point[0], 1, 'its left edge');
      near(menu.y, point[1], 1, 'its top edge');
      await chooseFrom('Duplicate');
      assert.equal((await items()).length, 2);
      assert.equal(await count('.wb-menu'), 0);
      const [, copy] = await items();
      await right(await on(copy.x + 80, copy.y + 55));
      await chooseFrom('Cut');
      assert.equal((await items()).length, 1);
      await edit('paste');
      await until(all => all.length === 2 && all[1].width === 160, 'what was cut is on the clipboard');
      await right(await on(3600, 2600));
      assert.deepEqual(await choices(), ['Paste', 'Select all', 'Show everything']);
      await chooseFrom('Paste');
      assert.equal(await sent('paste'), 1);
      await key('Escape');
    },

    async 'a picture of the board has the lines that are on the board'() {
      await open([
        words('t', 3700, 2800, 'abc\tx\na\tx'),
        words('r', 3700, 2900, 'שלום עולם וכל השאר', {width: 90, hug: undefined}),
        words('w', 3700, 3100, 'Many words in a text that was given a width.', {width: 120, hug: undefined}),
      ]);
      const texts = await evaluate(`import('./board_export.js').then(async ({lookOf, pictureOf}) => {
        const {items} = JSON.parse(JSON.parse(localStorage.boards)[0]);
        const {svg} = await pictureOf('b1', items, lookOf(document.querySelector('.wb')));
        return Array.from(svg.matchAll(/<text x="([\\d.]+)".*?<\\/text>/g), ([text, x]) =>
          ({x: Number(x), lines: Array.from(text.matchAll(/>([^<>]+)<\\/tspan>/g), ([, line]) => line)}));
      })`);
      // A drawing has no tabs. With spaces for them what is below each other stays so.
      const [first, second] = texts[0].lines.map(line => line.match(/^\w+( +)x$/)[1].length);
      assert.ok(second > first, first + ' and ' + second);
      const shown = await evaluate('Array.from(document.querySelectorAll(".wb-text"), text => Math.round(text.offsetHeight / 25.2))');
      assert.deepEqual(texts.map(({lines}) => lines.length), shown);
      assert.deepEqual(texts.slice(1).map(({lines}) => lines.join(' ')), ['שלום עולם וכל השאר', 'Many words in a text that was given a width.']);
      assert.deepEqual(texts.map(({x}) => x), [32, 122, 32]);
    },

    async 'the look of things is changed'() {
      await open([box('a', 3900, 2900, 160, 110), note('n', 3600, 2900, {text: 'Note'})]);
      await click(await on(3980, 2955));
      await press('Red');
      await press('Solid fill');
      await press('Bold line');
      assert.partialDeepStrictEqual(await item('a'), {color: '#ff6b6b', fill: 'solid', size: 8});
      await click(await on(3700, 2980));
      await press('Blue');
      await press('Large text');
      assert.partialDeepStrictEqual(await item('n'), {color: '#5aa9ff', scale: 'l'});
      // The next shape looks like the last, and the next note like the last note.
      await key('o');
      await click(await on(4000, 3200));
      await key('n');
      await click(await on(3700, 3200));
      await type('New');
      await key('Escape');
      const [, , ellipse, second] = await until(all => all.length === 4, 'two more');
      assert.partialDeepStrictEqual(ellipse, {kind: 'ellipse', color: '#ff6b6b', fill: 'solid', size: 8});
      assert.partialDeepStrictEqual(second, {kind: 'note', color: '#5aa9ff'});
      // While something is typed as well, and typing goes on.
      await twice(await on(4000, 3200));
      await type('Round');
      await press('Small text');
      await type(' one');
      await key('Escape');
      assert.partialDeepStrictEqual((await items())[2], {text: 'Round one', scale: 's'});
    },

    async 'a board in a tab that was not in front yet is seen as a whole'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      const page = display => evaluate(`document.querySelector('.wb-page').style.display = '${display}'`);
      // Such a tab has no size.
      await page('none');
      await press('Board 1');
      await page('');
      await settle();
      await settle();
      const [view, middle] = [await rect('.wb-view'), await on(3980, 2955)];
      near(middle[0], view.x + view.width / 2, 1, 'its middle, across');
      near(middle[1], view.y + (view.height - 30) / 2, 1, 'its middle, down');
      assert.equal(await evaluate('document.querySelector(".wb-zoom").textContent'), '100%');
      assert.equal(await hidden('.wb-lost'), true);
    },

    async 'the bars fit in a narrow window'() {
      await open([box('a', 3900, 2900, 160, 110, {text: 'Label'})]);
      for (const width of [700, 390]) {
        await tab('Emulation.setDeviceMetricsOverride', {width, height: 700, deviceScaleFactor: 1, mobile: false});
        await press('Show everything');
        await key('a', META);
        await wait('document.documentElement.scrollWidth <= innerWidth');
        const outside = await evaluate(`Array.from(document.querySelectorAll('.wb-bar button')).filter(button => {
          const {left, right, bottom} = button.getBoundingClientRect();
          return left < 0 || right > innerWidth || bottom > innerHeight;
        }).map(button => button.title || button.textContent)`);
        assert.deepEqual(outside, [], 'in a window ' + width + ' wide');
      }
      // With less room than that the tools are scrolled, and the board is not.
      await tab('Emulation.setDeviceMetricsOverride', {width: 260, height: 700, deviceScaleFactor: 1, mobile: false});
      await settle();
      const [bar, before] = [await rect('.wb-tools'), await on(3900, 2900)];
      await wheel([bar.x + bar.width / 2, bar.y + bar.height / 2], 80, 0);
      await wait('document.querySelector(".wb-tools").scrollLeft > 0');
      assert.deepEqual(await on(3900, 2900), before);
    },
  };

  await tab('Runtime.enable');
  // How high the tabs are depends on the font. With an even height the middle
  // of the view is on a whole point of the board.
  let height = 820;
  const size = () => tab('Emulation.setDeviceMetricsOverride', {width: 1280, height, deviceScaleFactor: 1, mobile: false});
  await size();
  await open([]);
  height += await evaluate('document.querySelector(".wb-view").clientHeight % 2');
  const only = new RegExp(process.argv[2] ?? '');
  let done = 0;
  const times = [];
  for (const [name, run] of Object.entries(parts)) {
    if (!only.test(name)) continue;
    await size();
    const from = performance.now();
    try {
      await run();
      assert.deepEqual(errors, []);
      // What the page has written is read again just as it is.
      const written = await evaluate(`import('./whiteboard.js').then(({readWhiteboard}) => JSON.parse(localStorage.boards ?? '[]')
        .map(text => JSON.parse(text)).filter(({updatedAt}) => updatedAt > 1e6).map(board => [readWhiteboard(board), board]))`);
      for (const [again, board] of written) assert.deepEqual(again, board);
      ++done;
      times.push(Math.round(performance.now() - from) + ' ' + name.slice(0, 30));
    } catch (error) {
      error.message = name + ': ' + error.message;
      if (!process.env.YOZORA_ALL) throw error;
      // To see all that is wrong at once.
      console.log('FAILED ' + error.message.slice(0, 900) + '\n  ' + error.stack.split('\n').filter(at => at.includes('whiteboards.mjs')).slice(0, 2).join('\n  '));
      errors.length = 0;
      process.exitCode = 1;
    }
  }
  if (process.env.YOZORA_ALL) console.log(times.join('\n'));
  console.log('Passed ' + done + ' parts of drawing, typing and dragging on whiteboards.');
});
