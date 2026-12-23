// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Types into the command bar and the find bar, with this script in the place
// of the browser, which answers a while after the key. A dead key or an input
// method composes: the text is in the field before it is certain, and counts
// only once the composition ends.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {browse, resource} from './webui.mjs';

const transport = `
let paint;
export class SurfaceClientCallbackRouter {
  paint = {addListener(fn) {paint = fn;}};
  $ = {bindNewPipeAndPassRemote() {}};
}
window.sent = [];
window.show = frame => paint(JSON.stringify(frame));
export const SurfaceHandler = {getRemote: () => ({
  activate: ({name, id, text, alternate}) => sent.push([name, id, text, alternate]),
  watch() {},
})};`;
const input = action => ({tag: 'input', attrs: {'data-action': action, value: ''}});
const frame = (controls, query = '', completion = '', modal = false) =>
    ({theme: 'system', accent: '', controls, query, completion, modal});
const row = id => ({classes: 'command-bar-row', key: id, children: [{tag: 'text', text: id}],
  attrs: {'data-action': 'accept', 'data-target': id, tabindex: '-1'}});
// The bar with what was found for `query`: a row for each of `ids`.
const bar = (query = '', completion = '', ids = [], under = []) => frame([{
  classes: 'command-bar', children: [input('omnibox'),
    {classes: 'command-bar-results', children: ids.map(row)}],
}, ...under], query, completion, true);

await browse(path => path === 'yozora_page.mojom-webui.js' ? ['text/javascript', transport] : resource(path),
    async ({tab, evaluate, wait, errors, origin}) => {
  const show = shown => evaluate('show(' + JSON.stringify(shown) + ')');
  const open = async shown => {
    await tab('Page.navigate', {url: origin + '/overlay.html?' + performance.now()});
    await wait('typeof window.show === "function"');
    await show(shown);
    await wait('document.activeElement.matches("input")');
  };
  const key = async name => {
    const keys = {Enter: 13, Backspace: 8, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39};
    const event = {key: name, code: name, windowsVirtualKeyCode: keys[name]};
    await tab('Input.dispatchKeyEvent', {type: 'rawKeyDown', ...event});
    await tab('Input.dispatchKeyEvent', {type: 'keyUp', ...event});
  };
  const type = text => tab('Input.insertText', {text});
  const compose = text => tab('Input.imeSetComposition',
      {text, selectionStart: text.length, selectionEnd: text.length});
  const mouse = (type, [x, y]) => tab('Input.dispatchMouseEvent',
      {type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1});
  // What the field shows that has the focus, its selection between two bars.
  const field = () => evaluate(`(() => {
    const {value, selectionStart: from, selectionEnd: to} = document.activeElement;
    return [value.slice(0, from), value.slice(from, to), value.slice(to)].join('|');
  })()`);
  const sent = () => evaluate('sent.splice(0)');
  // Long enough for whatever waits for the end of a press to have been sent.
  const settled = async () => {
    await delay(200);
    return sent();
  };
  await tab('Runtime.enable');
  const found = bar('caf', 'caffeine.example', ['caffeine', 'caf']);

  // Without a composition: every key is asked about, and the answer completed.
  await open(bar());
  for (const text of 'caf') await type(text);
  assert.deepEqual(await sent(), [['query', '', 'c', true], ['query', '', 'ca', true], ['query', '', 'caf', true]]);
  await show(found);
  assert.equal(await field(), 'caf|feine.example|');
  await key('ArrowDown');
  assert.equal(await field(), 'caf||');
  await key('Enter');
  assert.deepEqual(await settled(), [['accept', 'caf', 'caf', false]]);
  await key('Backspace');
  assert.deepEqual(await settled(), [['query', '', 'ca', false]]);

  // A caret that was moved before the answer came stays where it is.
  await open(bar());
  await type('caf');
  await key('ArrowLeft');
  assert.deepEqual(await sent(), [['query', '', 'caf', true]]);
  await show(found);
  assert.equal(await field(), 'ca||f');
  assert.deepEqual(await settled(), []);
  // So does a selection. What it covers is the text then, completion and all.
  await open(bar());
  await type('caf');
  await show(found);
  await evaluate('sent.splice(0), document.activeElement.select()');
  await show(bar('caf', 'caffeine.example', ['caffeine', 'caf', 'late']));
  assert.equal(await field(), '|caffeine.example|');
  assert.deepEqual(await settled(), [['query', '', 'caffeine.example', false]]);

  // An accent that is pending is neither sent nor replaced by an answer to
  // the text before it. The finished letter is asked about like any other.
  const accent = async () => {
    await open(bar());
    await type('caf');
    await show(found);
    await compose('´');
    await show(found);
    assert.equal(await field(), 'caf´||');
    assert.deepEqual(await settled(), [['query', '', 'caf', true]]);
  };
  await accent();
  await type('é');
  assert.deepEqual(await settled(), [['query', '', 'café', true]]);
  await show(bar('café', 'café.example', ['café']));
  assert.equal(await field(), 'café|.example|');
  // Return straight after it opens what the field shows, not the old result.
  await accent();
  await type('é');
  await key('Enter');
  assert.deepEqual(await settled(), [['query', '', 'café', true], ['accept', '', 'café', false]]);
  // Taking the accent back is a deletion, which completes nothing.
  await accent();
  await compose('');
  assert.deepEqual(await settled(), [['query', '', 'caf', false]]);

  // Some input methods begin the next syllable with the key that ends one.
  await open(bar());
  await compose('한');
  await type('한');
  await compose('ㄱ');
  assert.deepEqual(await settled(), [['query', '', '한', false]]);
  await show(bar('한', '한국.example', ['한']));
  assert.equal(await field(), '한ㄱ||');

  // On a Mac a press ends the composition before the page hears of the press
  // itself. The result under the pointer is the one that opens, all the same.
  await accent();
  const at = await evaluate(`(() => {
    const {x, y, width, height} = document.querySelector('[data-target=caf]').getBoundingClientRect();
    return [x + width / 2, y + height / 2];
  })()`);
  await evaluate(`document.activeElement.dispatchEvent(
      new CompositionEvent('compositionend', {data: '´', bubbles: true}))`);
  await mouse('mousePressed', at);
  assert.deepEqual(await settled(), []);
  await mouse('mouseReleased', at);
  assert.deepEqual((await settled()).map(([name, id]) => [name, id]), [['accept', 'caf']]);

  // The find field has the focus again once nothing is open over it, and its
  // caret where it was. Until then it must not take a key meant for the rest.
  const find = input('find');
  await open(frame([find]));
  await type('moon');
  await key('ArrowLeft');
  await show(bar('', '', [], [find]));
  await wait('document.activeElement.dataset.action === "omnibox"');
  await show(frame([{classes: 'icon-picker'}, find], '', '', true));
  assert.equal(await evaluate('document.activeElement.tagName'), 'BODY');
  await show(frame([find]));
  assert.equal(await field(), 'moo||n');

  // The find bar searches for the finished text, too.
  await open(frame([find]));
  await type('caf');
  await compose('´');
  assert.deepEqual(await settled(), [['find', '', 'caf', false]]);
  await type('é');
  await key('Enter');
  assert.deepEqual(await settled(), [['find', '', 'café', false], ['next', '', '', false]]);

  assert.deepEqual(errors, []);
  console.log('Passed typing, completion, carets, accents, input methods, clicks and focus in the command and find bars.');
}, ['--disable-audio-output']);
