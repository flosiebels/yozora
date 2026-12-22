// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Chromium emits .js modules for these .ts paths. Resolve the same imports
// when running the uncompiled, framework-free model in Node 24.
import {registerHooks} from 'node:module';

const pages = new URL('../../chromium/chrome/browser/resources/yozora_shell/', import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(pages.href) && specifier === './whiteboard.js') {
      return next('./whiteboard.ts', context);
    }
    return next(specifier, context);
  },
});
