// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Build an isolated test page against the last pre-migration version of the
// UI. Only the test process needs these packages. Never install or launch
// scripts from an unverified working tree.
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const revision = 'e62f4f741ca4a2323dfece4448b7b20d6530bf85';
const root = fileURLToPath(new URL('../../..', import.meta.url));

export function reference(esbuild) {
  const temp = mkdtempSync(join(tmpdir(), 'yozora-reference-'));
  try {
    const archive = execFileSync('git', ['archive', revision, 'yozora/ui/src',
      'yozora/ui/package-lock.json', 'yozora/ui/package.json'],
      {cwd: root, maxBuffer: 8 * 1024 * 1024});
    execFileSync('tar', ['-xf', '-'], {cwd: temp, input: archive});
    const cwd = join(temp, 'yozora/ui');
    execFileSync('npm', ['ci', '--include=dev', '--prefer-offline', '--ignore-scripts',
      '--no-audit', '--no-fund'], {cwd, stdio: 'inherit'});
    for (const file of ['setup.js', 'render.js']) {
      copyFileSync(new URL(file, import.meta.url), join(cwd, file));
    }
    writeFileSync(join(cwd, 'ids.js'), 'export const randomBytes = () => ({toString: () => "a"});');
    execFileSync(esbuild, ['setup.js', '--alias:node:crypto=./ids.js',
      '--alias:@model=./src/model', '--alias:@ui=./src/ui', '--alias:@host=./src/host',
      '--bundle', '--define:process.env.NODE_ENV="production"', '--jsx=automatic',
      '--format=esm', '--outfile=legacy.js'], {cwd, stdio: 'inherit'});
    return {
      'legacy.html': ['text/html', '<!doctype html><html lang="en"><meta charset="utf-8">' +
        '<link rel="stylesheet" href="legacy.css"><div id="root"></div>' +
        '<script type="module" src="legacy.js"></script>'],
      'legacy.js': ['text/javascript', readFileSync(join(cwd, 'legacy.js'))],
      'legacy.css': ['text/css', readFileSync(join(cwd, 'legacy.css'))],
    };
  } finally {
    rmSync(temp, {recursive: true, force: true, maxRetries: 3});
  }
}
