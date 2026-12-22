// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Usage: node devutils/tests/visual/changes.mjs [out/Release] [all]
// A window is told what changed since its last drawing, not all of it. Takes
// the pages through many scenes twice, once with the changes the C++ side
// works out and once with every scene whole, and expects the same document
// after each. With `all` every scene follows every other one.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {browse, resource} from '../webui.mjs';

const out = resolve(process.argv[2] ?? process.env.YOZORA_OUT ?? 'build/src/out/Release');
const preview = join(out, 'yozora_frame_preview');
assert(existsSync(preview), 'Build yozora_frame_preview with the platform check stage first.');
const print = (...words) => execFileSync(preview, ['1200', '800', ...words],
    {encoding: 'utf8', maxBuffer: 256 * 1024 * 1024});

const scenes = JSON.parse(print());
const names = Object.keys(scenes);
// Steps of one length after another through the circle of scenes. Taken with
// every length, each scene follows each other one exactly once.
const lengths = process.argv[3] === 'all' ? names.map((_, i) => i).slice(1) : [1, 5, 11, 26];
const walk = [names[0]];
for (const length of lengths) {
  const seen = new Set();
  for (let start = 0; start < names.length; ++start) {
    for (let at = start; !seen.has(at); at = (at + length) % names.length) {
      seen.add(at);
      walk.push(names[at], names[(at + length) % names.length]);
    }
  }
}
const steps = walk.filter((name, i) => name !== walk[i - 1]);

const files = {
  'scenes.json': ['application/json', JSON.stringify(scenes)],
  'steps.json': ['application/json', JSON.stringify(steps)],
  'changes.json': ['application/json', print(...steps)],
  // Stands in for the connection to the browser, as surface.js does.
  'yozora_page.mojom-webui.js': ['text/javascript', `
    export class SurfaceClientCallbackRouter {
      paint = {addListener(fn) {window.paint = value => fn(JSON.stringify(value));}};
      $ = {bindNewPipeAndPassRemote() {}};
    }
    export const SurfaceHandler = {getRemote: () => ({activate() {}, watch() {}})};`],
  'changes.html': ['text/html', '<!doctype html><script type="module" src="changes.js"></script>'],
  'changes.js': ['text/javascript', `
    const load = async name => (await fetch(name)).json();
    const [scenes, steps, changes] = await Promise.all(
        ['scenes.json', 'steps.json', 'changes.json'].map(load));
    // Whatever moves goes to its end, and what left the page is gone.
    const settle = async ({document}) => {
      for (let turn = 0; turn < 50; ++turn) {
        const ending = document.getAnimations().filter(one =>
            one.effect.getComputedTiming().endTime !== Infinity && one.playState !== 'finished');
        for (const one of ending) one.finish();
        await new Promise(done => setTimeout(done));
        if (!ending.length && !document.querySelector('[data-leaving], .background-leaving')) return;
        await new Promise(requestAnimationFrame);
      }
      throw new Error('Something never left the page');
    };
    const look = ({document}) => document.documentElement.outerHTML + JSON.stringify(
        [...document.querySelectorAll('input')].map(el => [el.value, el.checked, el.disabled]));
    // The document after each drawing. One page at a time: it has the keyboard.
    const tour = async (page, drawings) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'width: 1200px; height: 800px';
      frame.src = page;
      document.body.append(frame);
      await new Promise(done => frame.onload = done);
      const seen = [];
      for (const drawing of drawings) {
        if (drawing) frame.contentWindow.paint(drawing);
        await settle(frame.contentWindow);
        seen.push(look(frame.contentWindow));
      }
      frame.remove();
      return seen;
    };
    window.compare = async (view, page) => {
      const changed = await tour(page, changes.map(step => step[view]));
      const whole = await tour(page, steps.map(name => scenes[name][view]));
      const wrong = steps.findIndex((_, i) => changed[i] !== whole[i]);
      if (wrong === -1) return {steps: steps.length, quiet: changes.filter(step => !step[view]).length};
      const [one, other] = [changed[wrong], whole[wrong]];
      let at = 0;
      while (one[at] === other[at]) at++;
      return {step: wrong, from: steps[wrong - 1], to: steps[wrong],
        changed: one.slice(at - 200, at + 200), whole: other.slice(at - 200, at + 200)};
    };
    window.ready = true;`],
};

await browse(path => Object.hasOwn(files, path) ? files[path] : resource(path),
    async ({tab, wait, evaluate, origin, errors}) => {
  await tab('Runtime.enable');
  await tab('Page.navigate', {url: origin + '/changes.html'});
  await wait('window.ready === true');
  for (const [view, page] of [['frame', 'shell'], ['overlay', 'overlay'], ['scrim', 'scrim']]) {
    // In pieces, as an answer is only waited for so long.
    await evaluate(`void compare('${view}', '${page}.html').then(result => window.${view} = {result},
        error => window.${view} = {result: String(error)})`);
    for (;;) {
      const done = await evaluate(`window.${view} ?? new Promise(next => setTimeout(next, 500))`);
      if (!done) continue;
      assert(done.result.steps, view + ' differs: ' + JSON.stringify(done.result, null, 2));
      console.log(`${view}: ${done.result.steps} scenes in turn, ${done.result.quiet} with nothing to say`);
      break;
    }
  }
  assert.deepEqual(errors, []);
});
