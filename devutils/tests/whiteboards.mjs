// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Tests the whiteboard page in a real browser with simulated mouse and
// keyboard input. webui.mjs stands in for the browser side of the page.
// `node whiteboards.mjs 'text|note'` runs only the tests whose names match.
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
/** Small squares in rows of 50. */
const many = count => Array.from({length: count}, (_, index) =>
  box('b' + index, 3000 + index % 50 * 40, 2000 + Math.floor(index / 50) * 40, 30, 30));
const near = (value, wanted, by, what) => assert.ok(Math.abs(value - wanted) <= by, `${what}: ${value}, not ${wanted}`);

await browse(resource, async ({tab, evaluate, wait, settle, errors, origin}) => {
  // ── Input ──

  const mouse = (type, [x, y], more = {}) => tab('Input.dispatchMouseEvent', {
    type, x, y, button: type === 'mouseMoved' && !more.buttons ? 'none' : 'left',
    buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, ...more,
  });
  const drag = async (points, modifiers = 0, hold = false) => {
    await mouse('mouseMoved', points[0], {modifiers});
    await mouse('mousePressed', points[0], {modifiers});
    for (const [index, point] of points.slice(1).entries()) {
      const [x, y] = points[index];
      // Move in two steps, so that the page gets more than one event.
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
  const rightClick = async point => {
    for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, point, {button: 'right', buttons: type === 'mousePressed' ? 2 : 0});
    await settle();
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

  // ── State ──

  let height = 820;
  const size = (width = 1280, high = height) =>
    tab('Emulation.setDeviceMetricsOverride', {width, height: high, deviceScaleFactor: 1, mobile: false});
  const url = origin + '/tab.html?page=whiteboards';
  /** Stores a board for each list of items and loads the page, which opens the last one. */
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
  /** The stored items of the open board. */
  const items = async () => (await file(await evaluate('location.hash.slice(1)'))).items;
  const item = async id => (await items()).find(one => one.id === id);
  /** Waits until the stored items pass a test, and returns them. */
  const until = async (test, what, read = items) => {
    let found;
    // A browser that was just started can hold back a request for seconds.
    for (let tries = 0; tries < 400; ++tries) {
      found = await read();
      if (test(found)) return found;
      await delay(25);
    }
    assert.fail(what + ': ' + JSON.stringify(found));
  };
  /** Converts a position on the board to a position in the window. */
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
  /** Runs a command of the Edit menu. A headless browser has a clipboard of its own. */
  const edit = async command => {
    await tab('Input.dispatchKeyEvent', {type: 'keyDown', key: '', commands: [command]});
    await settle();
  };
  /** Code that adds a picture file to `clip`. */
  const picture = (name = 'x.png') => `
    const bytes = Uint8Array.from(atob('${PNG}'), c => c.charCodeAt(0));
    clip.items.add(new File([bytes], '${name}', {type: 'image/png'}));`;
  /** Waits until the page shows a picture file of a board. */
  const shown = (id, image) => until(Boolean, 'the picture on the page', () =>
    evaluate(`Array.from(document.images).some(one => one.src.endsWith('/${id}/${image}') && one.naturalWidth === 2)`));
  /** Pastes what the code in `fill` adds to `clip`, as if it came from another program. */
  const paste = fill => evaluate(`(() => {
    const clip = new DataTransfer();
    ${fill}
    document.body.dispatchEvent(new ClipboardEvent('paste', {clipboardData: clip, bubbles: true, cancelable: true}));
  })()`).then(settle);

  /** Pastes a picture that is not decoded before `develop()` is called. */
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

  /** Code that changes a stored board, as another window does. */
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

  // ── Tabs ──

  const tabs = () => evaluate('Array.from(document.querySelectorAll(".wb-tab-button"), tab => tab.textContent)');
  const current = () => evaluate('document.querySelector("[data-current] .wb-tab-button")?.textContent');
  /** The centre of a tab, or of an element that another selector finds. */
  const middle = async (index, selector = '.wb-tab') => {
    const {x, y, width, height} = await evaluate(`document.querySelectorAll('${selector}')[${index}].getBoundingClientRect().toJSON()`);
    return [x + width / 2, y + height / 2];
  };
  const choose = async (index, label) => {
    await click(await middle(index, '.wb-tab-menu'));
    await chooseFrom(label);
  };
  const chooseFrom = label => evaluate(`Array.from(document.querySelectorAll('.wb-menu button')).find(b => b.textContent === ${JSON.stringify(label)}).click()`).then(settle);

  // ── Tests ──

  const tests = {
    async 'the box of a text is as wide as the text'() {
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
      // It is dragged from anywhere inside its box.
      await drag([await on(text.x + text.width / 2, text.y + 12), await on(text.x + text.width / 2 + 100, text.y + 52)]);
      assert.partialDeepStrictEqual((await items())[0], {x: text.x + 100, y: text.y + 40, width: text.width});
      // An empty text is not stored and adds no undo step.
      await key('t');
      await click(await on(3700, 3100));
      await key('Escape');
      assert.equal((await items()).length, 1);
      await key('z', META);
      assert.equal((await items())[0].x, text.x);
    },

    async 'a long text wraps and is resized by its sides and corners'() {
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
      // A corner scales the font and stays under the pointer.
      frame = await rect('.wb-frame');
      await drag([[frame.right, frame.bottom], [frame.right - frame.width * 0.4, frame.bottom - frame.height * 0.4]]);
      const [smaller] = await items();
      const corner = await rect('.wb-frame');
      near(smaller.font, 18 * (corner.width - 10) / (frame.width - 10), 0.2, 'the size of the letters');
      near(corner.bottom, frame.bottom - frame.height * 0.4, 3, 'the corner');
      assert.partialDeepStrictEqual(smaller, {x: text.x, y: text.y});
    },

    async 'a selected shape is dragged from anywhere inside it'() {
      await open([]);
      await key('r');
      await click(await on(4000, 3000));
      await until(all => all.length === 1, 'the rectangle');
      assert.partialDeepStrictEqual((await items())[0], {x: 3920, y: 2945, width: 160, height: 110});
      assert.equal(await count('.wb-handle'), 4);
      await drag([await on(3990, 2990), await on(4090, 3040)]);
      assert.partialDeepStrictEqual((await items())[0], {x: 4020, y: 2995, width: 160, height: 110});
      // So is an unselected one, if there are no other items inside.
      await click(await on(3700, 2800));
      assert.equal(await hidden('.wb-frame'), true);
      await drag([await on(4100, 3050), await on(4000, 3000)]);
      assert.partialDeepStrictEqual((await items())[0], {x: 3920, y: 2945});
      assert.equal(await hidden('.wb-frame'), false);
      // It is resized from any point of its sides.
      const frame = await rect('.wb-frame');
      await drag([[frame.right, frame.y + 30], [frame.right + 60, frame.y + 30]]);
      assert.partialDeepStrictEqual((await items())[0], {x: 3920, y: 2945, width: 220, height: 110});
    },

    async 'items inside a larger shape can still be selected'() {
      await open([box('frame', 3700, 2700, 600, 500), note('n', 3800, 2800)]);
      // A drag that starts inside the shape selects items.
      await drag([await on(3750, 2750), await on(3900, 2900)]);
      assert.deepEqual((await items()).map(({x}) => x), [3700, 3800]);
      await key('Backspace');
      assert.deepEqual((await until(all => all.length === 1, 'the frame alone')).map(({id}) => id), ['frame']);
      await key('z', META);
      // After a click the shape is dragged from anywhere inside it.
      await click(await on(4200, 3100));
      await drag([await on(4200, 3100), await on(4250, 3100)], META);
      assert.deepEqual((await items()).map(({x}) => x), [3750, 3800]);
      // A press on the note still drags the note.
      await drag([await on(3900, 2900), await on(3900, 2950)], META);
      assert.deepEqual((await items()).map(({x, y}) => [x, y]), [[3750, 2700], [3800, 2850]]);
    },

    async 'a shape grows to fit its text'() {
      await open([box('a', 3900, 2900, 160, 110), box('d', 3600, 2900, 160, 110, {kind: 'diamond'})]);
      await twice(await on(3980, 2955));
      await type('Yes');
      await key('Escape');
      assert.partialDeepStrictEqual(await item('a'), {text: 'Yes', x: 3900, y: 2900, width: 160, height: 110});
      // It grows around its centre.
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
      // Without text the stored shape has no text property.
      await twice(await on(3680, 2955));
      await key('a', META);
      await evaluate('document.querySelector(".wb-field").select()');
      await key('Backspace');
      await key('Escape');
      assert.equal('text' in await item('d'), false);
    },

    async 'a note grows and shrinks with its text'() {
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

    async 'an arrow stays attached to the items it connects'() {
      await open([box('a', 3600, 2900, 160, 110), box('b', 4100, 2900, 160, 110), note('n', 4100, 3150)]);
      await key('a');
      await drag([await on(3750, 2950), await on(3900, 2960), await on(4120, 2950)]);
      const arrow = (await items()).at(-1);
      assert.partialDeepStrictEqual(arrow, {kind: 'line', arrow: true, from: {id: 'a'}, to: {id: 'b'}, y1: 2955, y2: 2955});
      assert.ok(arrow.x1 > 3762 && arrow.x1 < 3776 && arrow.x2 > 4084 && arrow.x2 < 4098, 'from edge to edge: ' + JSON.stringify(arrow));
      // It follows an item that is moved.
      await click(await on(4180, 2955));
      await drag([await on(4180, 2955), await on(4180, 3055)], META);
      assert.ok((await item(arrow.id)).y2 > 2990);
      // Its end is dragged to another item, and then to an empty place.
      const {x1, y1, x2, y2} = await item(arrow.id);
      await click(await on((x1 + x2) / 2, (y1 + y2) / 2));
      assert.equal(await count('.wb-handle'), 2);
      await drag([await on(x2, y2), await on(4110, 3240)]);
      assert.equal((await item(arrow.id)).to.id, 'n');
      await drag([await on((await item(arrow.id)).x2, (await item(arrow.id)).y2), await on(3950, 3300)]);
      assert.partialDeepStrictEqual(await item(arrow.id), {x2: 3950, y2: 3300});
      assert.equal('to' in await item(arrow.id), false);
      // When the item at its start is deleted, it stays in place.
      const before = await item(arrow.id);
      await click(await on(3680, 2955));
      await key('Backspace');
      const after = await item(arrow.id);
      assert.equal('from' in after, false);
      assert.deepEqual([after.x1, after.y1], [before.x1, before.y1]);
    },

    async 'arrows stay attached to a text while it is replaced'() {
      await open([words('t', 3800, 2900, 'Before'), line('l', 3600, 2912, 3790, 2912, {arrow: true, to: {id: 't', x: 0, y: 0.5}})]);
      await twice(await on(3820, 2912));
      await evaluate('document.querySelector(".wb-field").select()');
      await key('Backspace');
      await until(all => all.length === 1, 'the text is saved as removed');
      await type('After');
      await key('Escape');
      const all = await until(all => all.length === 2, 'the text');
      assert.deepEqual([all[0].text, all[1].to?.id], ['After', 't']);
    },

    async 'dragged items snap to others'() {
      await open([box('a', 3600, 2800, 160, 110), box('b', 3700, 3100, 160, 110)]);
      await drag([await on(3780, 3155), await on(3740, 3160), await on(3684, 3163)], 0, true);
      assert.ok((await evaluate('document.querySelector(".wb-guide").getAttribute("d")')).startsWith('M3600'));
      await mouse('mouseReleased', await on(3684, 3163));
      await settle();
      assert.partialDeepStrictEqual(await item('b'), {x: 3600, y: 3108});
      assert.equal(await evaluate('document.querySelector(".wb-guide").getAttribute("d")'), '');
      // ⌘ turns snapping off, ⇧ keeps to one axis, and ⌥ drags a copy.
      await drag([await on(3680, 3163), await on(3684, 3163)], META);
      assert.equal((await item('b')).x, 3604);
      await drag([await on(3680, 3163), await on(3900, 3180)], SHIFT);
      assert.partialDeepStrictEqual(await item('b'), {y: 3108});
      await drag([await on(3900, 3163), await on(3900, 3400)], ALT);
      assert.equal((await items()).length, 3);
      assert.equal((await item('b')).y, 3108);
    },

    async 'several items are selected, moved and scaled together'() {
      await open([box('a', 3700, 2800, 100, 100, {fill: 'solid'}), note('n', 3900, 2800), words('t', 3700, 3050, 'Some words'), line('l', 4300, 2800, 4300, 3000)]);
      await drag([await on(3650, 2750), await on(3950, 2850)]);
      assert.equal(await count('.wb-handle'), 4);
      // ⇧ and a click add an item to the selection, or remove one.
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

    async 'items are copied, cut and pasted'() {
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
      // The pasted items are selected.
      await edit('cut');
      assert.equal((await items()).length, 3);
      // They can be pasted on another board.
      await press('Board 2');
      await mouse('mouseMoved', await on(4000, 3000));
      await edit('paste');
      assert.equal((await until(found => found.length === 3, 'pasted on another board'))[0].text, 'Copied');
      // A second copy is not placed exactly on the first.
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
      await shown('b1', shot.image);
      // Other addresses are pasted as text, and invalid items are ignored.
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
      // The Finder adds the file name to a picture, and a spreadsheet a picture to its text.
      await paste('clip.setData("text/plain", "Holiday 1.png");' + picture('Holiday 1.png'));
      await paste('clip.setData("text/plain", "One\\tTwo");' + picture());
      const last = (await until(all => all.length === 7, 'both')).slice(-2);
      assert.partialDeepStrictEqual(last, [{kind: 'capture', width: 4}, {kind: 'text', text: 'One\tTwo'}]);
    },

    async 'pictures are copied with their items and boards'() {
      await open([], [{id: 'lost', kind: 'capture', x: 3700, y: 2600, width: 40, height: 40, image: 'lost.png', url: '', title: ''}]);
      const captures = async () => (await until(all => all.some(({image}) => image && image !== 'lost.png'), 'the picture'))
        .filter(({image}) => image !== 'lost.png');
      await mouse('mouseMoved', await on(4000, 3000));
      await paste(picture());
      const [{image}] = await captures();
      await key('a', META);
      await edit('copy');
      // The copy has a file of its own. The item without a file is left out.
      await press('Board 1');
      await mouse('mouseMoved', await on(4000, 3000));
      await edit('paste');
      const [copy, ...others] = await captures();
      assert.equal(others.length, 0);
      assert.notEqual(copy.image, image);
      await shown('b1', copy.image);
      await wait('document.querySelector(".wb-said")?.textContent === "It could not be copied"');
      // A duplicated board has copies of the files, and of the item without one.
      await choose(1, 'Duplicate');
      await wait('document.querySelectorAll(".wb-tab").length === 3');
      await captures();
      assert.equal((await items()).length, 2);
      await shown(await evaluate('location.hash.slice(1)'), image);
    },

    async 'text is never cut in the middle of an emoji'() {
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

    async 'a picture that arrives late does not interrupt typing or dragging'() {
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
      // The picture and the text have an undo step each, the text the later one.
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

    async 'a picture that arrives late is added to the board it was pasted on'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      const go = async index => {
        await click(await middle(index, '.wb-tab-button'));
        await wait(`location.hash === '#b${index + 1}'`);
      };
      const arrived = () => until(all => all.some(({kind}) => kind === 'capture'), 'the picture', async () => (await file()).items).then(settle);
      // The board was closed and opened again. The picture appears and can be undone.
      await go(0);
      await slowly();
      await go(1);
      await go(0);
      await evaluate('develop()');
      await arrived();
      assert.equal(await count('.wb-picture'), 1);
      assert.equal(await hidden('.wb-frame'), false);
      await key('z', META);
      assert.deepEqual([(await items()).length, await count('.wb-picture')], [1, 0]);
      // The board is closed and was changed in another window.
      await slowly();
      await go(1);
      await elsewhere('board => { board.items[0].y = 2700; }');
      await comeBack();
      await evaluate('develop()');
      await arrived();
      assert.equal((await file()).items[0].y, 2700);
      await go(0);
      assert.equal(await count('.wb-picture'), 1);
      // A picture that cannot be read is reported on the open board.
      await slowly(`clip.items.add(new File([new Uint8Array(8)], 'x.png', {type: 'image/png'}));`);
      await go(1);
      await evaluate('develop()');
      await wait('document.querySelector(".wb-said")?.textContent === "It could not be copied"');
      // The board was deleted. The picture is not written to disk.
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

    async 'a very long picture is stored in the highest resolution that fits'() {
      const long = (width, height) => paste(`
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [${width}, ${height}];
        canvas.getContext('2d').fillRect(0, 0, ${width}, ${height});
        const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0));
        clip.items.add(new File([bytes], 'long.png', {type: 'image/png'}));`);
      const sizes = wanted => until(found => found === wanted, 'the sizes of the pictures', () => evaluate(
          'JSON.stringify(Array.from(document.querySelectorAll(".wb-picture"), img => [img.naturalWidth, img.naturalHeight]))'));
      await open([]);
      // A screenshot of a whole page, in which text stays readable.
      await long(1200, 8000);
      await sizes('[[1162,7746]]');
      await long(100, 60_000);
      await sizes('[[1162,7746],[27,16000]]');
      assert.equal(await count('.wb-said'), 0);
    },

    async 'every change can be undone, and typing is one step'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const first = await items();
      await twice(await on(3980, 2955));
      for (const letter of 'Label') await type(letter);
      await until(all => all[0].text === 'Label', 'the text is saved during typing');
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
      // Escape cancels a drag, which then changes nothing.
      await drag([await on(3980, 2965), await on(4100, 3100)], 0, true);
      await key('Escape');
      await mouse('mouseReleased', await on(4100, 3100));
      await settle();
      assert.partialDeepStrictEqual(await item('a'), {x: 3905, y: 2910});
      assert.equal(await evaluate('document.querySelector("button[aria-label^=Redo]").disabled'), true);
    },

    async 'strokes are drawn and erased'() {
      await open([]);
      await key('p');
      const wave = Array.from({length: 24}, (_, i) => [300 + i * 13, 300 + Math.sin(i / 2.5) * 40]);
      await drag(wave);
      await drag(wave.map(([x, y]) => [x, y + 150]));
      const [stroke] = await until(all => all.length === 2, 'two lines');
      assert.equal(stroke.widths.length * 2, stroke.points.length);
      assert.ok(stroke.points.length > 30, 'its points: ' + stroke.points.length);
      // The pen stays selected after a stroke.
      assert.equal(await evaluate('document.querySelector("button[title$=\'(P)\']").getAttribute("aria-pressed")'), 'true');
      await key('e');
      await drag([[400, 200], [400, 370]], 0, true);
      assert.equal(await count('[data-fading]'), 1);
      await mouse('mouseReleased', [400, 370]);
      await until(all => all.length === 1, 'one line left');
      await key('Escape');
      assert.equal(await evaluate('document.querySelector("button[title$=\'(V)\']").getAttribute("aria-pressed")'), 'true');
    },

    async 'a very long stroke is thinned out and not cut off'() {
      await open([]);
      await key('p');
      await mouse('mouseMoved', [300, 300]);
      await mouse('mousePressed', [300, 300]);
      // More points than a stroke can store, in batches as large as a busy page gets.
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

    async 'items at the edge of the board stay on it'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const view = await rect('.wb-view');
      const center = [view.x + view.width / 2, view.y + view.height / 2];
      for (let i = 0; i < 8; ++i) await wheel(center, 0, 500, 2);
      for (let i = 0; i < 12; ++i) await wheel(center, 9000, 9000);
      // The view can be moved to the corner of the board, where drawing stops.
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
      // A note that is placed at the corner is moved inside.
      await key('n');
      await click(center);
      await type('Far out');
      await key('Escape');
      assert.partialDeepStrictEqual((await until(all => all.length === 5, 'the note'))[4], {x: 53_800, y: 52_840});
    },

    async 'positions are stored with the precision they are read with'() {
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
      // Items that are scaled down a lot stop at their smallest size.
      await key('a', META);
      const frame = await rect('.wb-frame');
      const corner = [frame.x + frame.width, frame.y + frame.height];
      await drag([corner, [frame.x + 40, frame.y + 40]]);
      assert.equal((await until(all => all.find(({id}) => id === 'n').width < 200, 'the smaller note')).find(({id}) => id === 'n').width, 40);
    },

    async 'the view is scrolled and zoomed'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const at = await on(3900, 2900);
      await wheel(at, 0, -30, 2);
      assert.deepEqual((await on(3900, 2900)).map(Math.round), at.map(Math.round));
      assert.notEqual(await evaluate('document.querySelector(".wb-zoom").textContent'), '100%');
      await press('Actual size');
      const [x, y] = await on(3900, 2900);
      await wheel([500, 400], 40, 60);
      assert.deepEqual((await on(3900, 2900)).map(Math.round), [x - 40, y - 60].map(Math.round));
      // This works over a toolbar too, where a pinch would zoom the page otherwise.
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
      assert.equal(await sent('board'), 0, 'moving the view saves nothing');
    },

    async 'boards from earlier versions keep their appearance'() {
      const old = [
        {id: 't', kind: 'text', x: 3700, y: 2800, width: 260, height: 25, text: 'Short', color: 'ink', scale: 'm'},
        {id: 'w', kind: 'text', x: 3700, y: 2900, width: 180, height: 50, text: 'A width that it was given by hand', color: 'ink', scale: 'm'},
        {id: 's', kind: 'stroke', points: [3700, 3000, 3750, 3040, 3800, 3000], color: '#ff6b6b', size: 4},
        box('r', 3900, 2800, 160, 110), note('n', 3900, 2950, {text: 'Old'}), line('l', 3700, 3100, 3900, 3150, {arrow: true}),
      ];
      await open(old);
      assert.equal(await count('.wb-item'), 6);
      assert.ok((await rect('.wb-text')).width < 80, 'a text with the old default width is as wide as its text');
      assert.equal(await sent('board'), 0, 'opening a board does not save it');
      await click(await on(3980, 3000));
      await key('ArrowRight');
      const now = await until(all => all.find(({id}) => id === 'n').x === 3901, 'the note moved');
      assert.deepEqual(now.filter(({id}) => 'srl'.includes(id)), old.filter(({id}) => 'srl'.includes(id)));
      assert.equal(now.find(({id}) => id === 'w').width, 180);
    },

    async 'items added by the browser are merged while text is being typed'() {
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
      // An added item appears when the page gets the focus, and the view stays in place.
      const place = await on(3900, 2900);
      await elsewhere(put(card('more', 4200, 3000)));
      await evaluate('window.dispatchEvent(new Event("focus"))');
      await wait('document.querySelectorAll(".wb-item").length === 3');
      assert.deepEqual(await on(3900, 2900), place);
      // An item that was changed in both places is not overwritten.
      const disk = await evaluate('localStorage.boards');
      await elsewhere('board => board.items[0].x = 3000');
      await key('a', META);
      await key('ArrowRight');
      await wait('!!document.querySelector(".wb-unsaved[role=alert]")');
      assert.equal((await item('a')).x, 3000);
      // The warning disappears once saving works again.
      await evaluate('localStorage.boards = ' + JSON.stringify(disk));
      await key('ArrowRight');
      await wait('!document.querySelector(".wb-unsaved")');
      assert.equal((await item('a')).x, 3902);
    },

    async 'typing continues after a change in another window'() {
      await open([box('a', 3900, 2900, 160, 110), box('b', 4200, 2900, 160, 110)]);
      await twice(await on(3980, 2955));
      await type('One');
      await until(all => all[0].text === 'One', 'the first word');
      // An added card appears at once.
      await elsewhere(put(card('card', 4200, 3200)));
      await comeBack();
      assert.equal(await count('.wb-item'), 3, 'the items with the card');
      assert.equal(await count('.wb-field'), 1);
      // Items that the other window moved keep their new positions.
      await elsewhere('board => { board.items[1].x = 4300; board.items[0].y = 2950; }');
      await comeBack();
      await type(' two');
      const now = await until(all => all.find(({id}) => id === 'a').text === 'One two', 'the second word');
      assert.deepEqual(now.map(({id, x, y}) => [id, x, y]), [['a', 3900, 2950], ['b', 4300, 2900], ['card', 4200, 3200]]);
      assert.equal(await count('.wb-unsaved'), 0);
      // Text that was not saved yet is not lost.
      await evaluate(`{
        document.execCommand('insertText', false, ', three');
        ${changed('board => { board.items[1].x = 4400; }')}
        window.dispatchEvent(new Event('focus'));
      }`);
      await type('!');
      const last = await until(all => all.find(({id}) => id === 'a').text === 'One two, three!', 'the third word');
      assert.equal(last.find(({id}) => id === 'b').x, 4400);
      assert.equal(await count('.wb-unsaved'), 0);
      // Typing ends if the other window changed or deleted the same text.
      await elsewhere('board => { board.items[0].text = "Three"; }');
      await comeBack();
      assert.equal(await count('.wb-field'), 0);
      await twice(await on(3980, 3005));
      await type('Four');
      await until(all => /^T.*Four/.test(all[0].text), 'the text of both windows');
      await elsewhere('board => board.items.shift()');
      await comeBack();
      assert.equal(await count('.wb-field'), 0);
      await delay(400);
      assert.deepEqual((await items()).map(({id}) => id), ['b', 'card']);
      assert.equal(await count('.wb-unsaved'), 0);
      assert.equal(await count('.wb-item'), 2);
    },

    async 'undo does not remove items that another window added'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      await press('Board 1');
      await click(await on(3980, 2955));
      await key('ArrowRight');
      await until(all => all[0].x === 3901, 'the move');
      // The first is added while another board is open, the second while this one is.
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

    async 'a failed save is retried'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const full = on => evaluate('globalThis.rejectWrite = ' + on);
      const unsaved = () => wait('!!document.querySelector(".wb-unsaved")');
      // Another window added an item, and writing the merged board fails.
      await elsewhere(put(card('card', 4200, 2900)));
      await full(true);
      await click(await on(3980, 2955));
      await key('ArrowRight');
      await unsaved();
      await full(false);
      await key('ArrowRight');
      assert.deepEqual((await until(all => all[0].x === 3902, 'the next change')).map(({id}) => id), ['a', 'card']);
      assert.equal(await count('.wb-unsaved'), 0);
      // Without another change the save is retried when the page gets the focus.
      await full(true);
      await key('ArrowRight');
      await unsaved();
      await full(false);
      await comeBack();
      await until(all => all[0].x === 3903, 'the last change');
      assert.equal(await count('.wb-unsaved'), 0);
    },

    async 'a board that two windows filled up is saved once an item is deleted'() {
      await open(many(1999));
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

    async 'a full board loses no items when another window adds one'() {
      // A deleted item can still be restored.
      await open(many(2000));
      await click(await on(4000, 2815));
      await key('Backspace');
      await until(all => all.length === 1999, 'one less');
      await elsewhere(put(card('card', 5200, 2000)));
      await comeBack();
      await key('z', META);
      assert.equal((await until(all => all.length === 2001, 'all of them and one more')).at(-1).id, 'card');
      assert.equal(await count('.wb-item'), 2001);
      // The last item that fits is still being typed when the other one is added.
      await open(many(1999));
      await key('t');
      await click([300, 300]);
      await elsewhere(put(card('card', 5200, 2000)));
      await comeBack();
      await type('The last');
      await key('Escape');
      assert.partialDeepStrictEqual((await until(all => all.length === 2001, 'both')).slice(-2), [{id: 'card'}, {text: 'The last'}]);
      // After that nothing more can be added.
      await key('n');
      await click([500, 300]);
      await wait('document.body.innerText.includes("Nothing more fits on it.")');
      // All items are still there when the board is opened again.
      await open(await items());
      assert.equal(await count('.wb-item'), 2001);
    },

    async 'a text that is replaced keeps its place in the stacking order'() {
      await open([words('t', 3800, 2900, 'Before'), box('b', 3700, 3000, 160, 110)]);
      await twice(await on(3820, 2912));
      await evaluate('document.querySelector(".wb-field").select()');
      await key('Backspace');
      await until(all => all.length === 1, 'the empty text is not stored');
      await type('After');
      assert.deepEqual((await until(all => all.length === 2, 'the text')).map(({id}) => id), ['t', 'b']);
      await key('Escape');
      assert.partialDeepStrictEqual(await items(), [{id: 't', text: 'After'}, {id: 'b'}]);
      await key('z', META);
      assert.partialDeepStrictEqual(await items(), [{id: 't', text: 'Before'}, {id: 'b'}]);
    },

    async 'boards are renamed, duplicated and deleted from their tabs'() {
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
      // An empty board is deleted without a confirmation.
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
      // So is a board that could never be saved.
      await evaluate('globalThis.rejectWrite = true');
      await click(await middle(0, '.wb-tab-new'));
      await wait('!!document.querySelector(".wb-unsaved")');
      await evaluate('globalThis.rejectWrite = false');
      await choose(1, 'Delete');
      await wait('document.querySelectorAll(".wb-tab").length === 1');
      assert.equal(await count('.wb-unsaved'), 0);
    },

    async 'a save that is waiting does not bring back a deleted board'() {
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
        // Closing the window does not warn of unsaved changes.
        assert.equal(await evaluate('window.dispatchEvent(new Event("beforeunload", {cancelable: true}))'), true);
      };
      await press('Board 1');
      await click(await on(3980, 2955));
      await gone(0);
      // The same for a board that could never be saved.
      await evaluate('globalThis.rejectWrite = true');
      await click(await middle(0, '.wb-tab-new'));
      await key('r');
      await click([500, 400]);
      await wait('!!document.querySelector(".wb-unsaved")');
      await evaluate('globalThis.rejectWrite = false');
      await gone(1);
    },

    async 'a board that another window renamed keeps that name'() {
      await open([], []);
      await twice(await middle(0));
      await elsewhere('board => { board.name = "Trips"; }');
      await comeBack();
      // The name field is still open, and nothing was typed in it.
      assert.equal(await count('.wb-tab-name'), 1);
      await key('Enter');
      assert.deepEqual(await tabs(), ['Trips', 'Board 2']);
      assert.equal((await file()).name, 'Trips');
    },

    async 'a name that is being typed is kept when something else is clicked'() {
      await open([], [], []);
      const wide = () => evaluate('Array.from(document.querySelectorAll(".wb-tab, .wb-tab-new"), tab => Math.round(tab.getBoundingClientRect().right))');
      const places = await wide();
      await twice(await middle(1));
      assert.equal(await count('.wb-tab-name'), 1);
      assert.deepEqual(await wide(), places);
      // The click also does what it does otherwise.
      await type('Plans');
      await click(await middle(2));
      assert.deepEqual([await count('.wb-tab-name'), await current()], [0, 'Board 3']);
      assert.deepEqual(await tabs(), ['Board 1', 'Plans', 'Board 3']);
      await twice(await middle(0));
      await type('Ideas');
      await click(await middle(0, '.wb-tab-new'));
      assert.deepEqual(await tabs(), ['Ideas', 'Plans', 'Board 3', 'Untitled Whiteboard']);
      assert.equal(await current(), 'Untitled Whiteboard');
      // Escape discards the name.
      await twice(await middle(2));
      await type('Nothing');
      await key('Escape');
      assert.equal((await tabs())[2], 'Board 3');
      // An open menu still works after another window changed the board.
      await click(await middle(2, '.wb-tab-menu'));
      await elsewhere('board => { board.name = "Trips"; }', 'b3');
      await comeBack();
      await chooseFrom('Rename…');
      assert.equal(await evaluate('document.querySelector(".wb-tab-name").value'), 'Trips');
      await key('Enter');
      // Afterwards the board has the keyboard again.
      await key('r');
      assert.equal(await evaluate('document.querySelector(".wb-view").dataset.tool'), 'rect');
    },

    async 'the context menu opens at the pointer'() {
      await open([box('a', 3900, 2900, 160, 110)]);
      const choices = () => evaluate('Array.from(document.querySelectorAll(".wb-menu button"), b => b.textContent)');
      const point = await on(3980, 2955);
      await rightClick(point);
      assert.deepEqual(await choices(), ['Cut', 'Copy', 'Paste', 'Duplicate', 'Bring to front', 'Send to back', 'Delete']);
      const menu = await rect('.wb-menu');
      near(menu.x, point[0], 1, 'its left edge');
      near(menu.y, point[1], 1, 'its top edge');
      await chooseFrom('Duplicate');
      assert.equal((await items()).length, 2);
      assert.equal(await count('.wb-menu'), 0);
      const [, copy] = await items();
      await rightClick(await on(copy.x + 80, copy.y + 55));
      await chooseFrom('Cut');
      assert.equal((await items()).length, 1);
      await edit('paste');
      await until(all => all.length === 2 && all[1].width === 160, 'the pasted shape');
      await rightClick(await on(3600, 2600));
      assert.deepEqual(await choices(), ['Paste', 'Select all', 'Show everything']);
      await chooseFrom('Paste');
      assert.equal(await sent('paste'), 1);
      await key('Escape');
    },

    async 'exported text has the same lines as on the board'() {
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
      // SVG has no tab stops. Spaces keep the columns aligned.
      const [first, second] = texts[0].lines.map(line => line.match(/^\w+( +)x$/)[1].length);
      assert.ok(second > first, first + ' and ' + second);
      const shown = await evaluate('Array.from(document.querySelectorAll(".wb-text"), text => Math.round(text.offsetHeight / 25.2))');
      assert.deepEqual(texts.map(({lines}) => lines.length), shown);
      assert.deepEqual(texts.slice(1).map(({lines}) => lines.join(' ')), ['שלום עולם וכל השאר', 'Many words in a text that was given a width.']);
      assert.deepEqual(texts.map(({x}) => x), [32, 122, 32]);
    },

    async 'the style of items is changed'() {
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
      // New shapes take the last style, and new notes that of the last note.
      await key('o');
      await click(await on(4000, 3200));
      await key('n');
      await click(await on(3700, 3200));
      await type('New');
      await key('Escape');
      const [, , ellipse, second] = await until(all => all.length === 4, 'two more');
      assert.partialDeepStrictEqual(ellipse, {kind: 'ellipse', color: '#ff6b6b', fill: 'solid', size: 8});
      assert.partialDeepStrictEqual(second, {kind: 'note', color: '#5aa9ff'});
      // The style can be changed during typing.
      await twice(await on(4000, 3200));
      await type('Round');
      await press('Small text');
      await type(' one');
      await key('Escape');
      assert.partialDeepStrictEqual((await items())[2], {text: 'Round one', scale: 's'});
    },

    async 'closed boards are freed from memory'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      for (let i = 0; i < 3; ++i) {
        await press('Board 1');
        await click(await on(3980, 2955));
        await key('ArrowRight');
        await rightClick(await on(3980, 2955));
        await key('Escape');
        await press('Board 2');
      }
      await tab('HeapProfiler.collectGarbage');
      const {result: {objectId: prototypeObjectId}} = await tab('Runtime.evaluate',
          {expression: `import('./board_view.js').then(({BoardView}) => BoardView.prototype)`, awaitPromise: true});
      const {objects: {objectId}} = await tab('Runtime.queryObjects', {prototypeObjectId});
      const {result: {value}} = await tab('Runtime.callFunctionOn',
          {objectId, functionDeclaration: 'function() { return this.length; }', returnByValue: true});
      assert.equal(value, 1);
    },

    async 'a board opened in a background tab is fitted to the view later'() {
      await open([box('a', 3900, 2900, 160, 110)], []);
      const page = display => evaluate(`document.querySelector('.wb-page').style.display = '${display}'`);
      // A tab that was never in front has no size.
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

    async 'the toolbars fit into a narrow window'() {
      await open([box('a', 3900, 2900, 160, 110, {text: 'Label'})]);
      for (const width of [700, 390]) {
        await size(width, 700);
        await press('Show everything');
        await key('a', META);
        await wait('document.documentElement.scrollWidth <= innerWidth');
        const outside = await evaluate(`Array.from(document.querySelectorAll('.wb-bar button')).filter(button => {
          const {left, right, bottom} = button.getBoundingClientRect();
          return left < 0 || right > innerWidth || bottom > innerHeight;
        }).map(button => button.title || button.textContent)`);
        assert.deepEqual(outside, [], 'in a window ' + width + ' wide');
      }
      // In an even narrower window the tools scroll, and the board does not.
      await size(260, 700);
      await settle();
      const [bar, before] = [await rect('.wb-tools'), await on(3900, 2900)];
      await wheel([bar.x + bar.width / 2, bar.y + bar.height / 2], 80, 0);
      await wait('document.querySelector(".wb-tools").scrollLeft > 0');
      assert.deepEqual(await on(3900, 2900), before);
    },
  };

  await tab('Runtime.enable');
  // The height of the tabs depends on the font. Make that of the view even, so
  // that its centre is on a whole point of the board.
  await size();
  await open([]);
  height += await evaluate('document.querySelector(".wb-view").clientHeight % 2');
  const only = new RegExp(process.argv[2] ?? '');
  let done = 0;
  const times = [];
  for (const [name, run] of Object.entries(tests)) {
    if (!only.test(name)) continue;
    await size();
    const from = performance.now();
    try {
      await run();
      assert.deepEqual(errors, []);
      // Reading a stored board must not change it.
      const written = await evaluate(`import('./whiteboard.js').then(({readWhiteboard}) => JSON.parse(localStorage.boards ?? '[]')
        .map(text => JSON.parse(text)).filter(({updatedAt}) => updatedAt > 1e6).map(board => [readWhiteboard(board), board]))`);
      for (const [again, board] of written) assert.deepEqual(again, board);
      ++done;
      times.push(Math.round(performance.now() - from) + ' ' + name.slice(0, 30));
    } catch (error) {
      error.message = name + ': ' + error.message;
      if (!process.env.YOZORA_ALL) throw error;
      // Report every failure instead of stopping at the first one.
      console.log('FAILED ' + error.message.slice(0, 900) + '\n  ' + error.stack.split('\n').filter(at => at.includes('whiteboards.mjs')).slice(0, 2).join('\n  '));
      errors.length = 0;
      process.exitCode = 1;
    }
  }
  if (process.env.YOZORA_ALL) console.log(times.join('\n'));
  console.log('Passed ' + done + ' whiteboard tests.');
});
