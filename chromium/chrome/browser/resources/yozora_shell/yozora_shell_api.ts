// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The shell's connection to its window, made once and shared by whoever in
 * the page asks for it.
 */

import {ShellHandlerFactory, ShellHandlerRemote, ShellPageCallbackRouter} from './yozora_shell.mojom-webui.js';

export interface ShellConnection {
  /** Asks the window to do something. */
  handler: ShellHandlerRemote;
  /** Where the window's news arrives. */
  page: ShellPageCallbackRouter;
}

let connection: ShellConnection|null = null;

export function connectShell(): ShellConnection {
  if (!connection) {
    const handler = new ShellHandlerRemote();
    const page = new ShellPageCallbackRouter();
    ShellHandlerFactory.getRemote().createShellHandler(
        page.$.bindNewPipeAndPassRemote(),
        handler.$.bindNewPipeAndPassReceiver());
    connection = {handler, page};
  }
  return connection;
}
