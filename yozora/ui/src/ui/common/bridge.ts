import type { CommandArgs, CommandName, CommandResult } from '@model/bridge';

/** The bridge. Everything the interface knows about the outside goes through here. */
export const bridge = window.yozora;

/**
 * Sends a command to the host and ignores the result. For the common case of a
 * click handler that only cares that the command was sent; failures are logged
 * rather than left as unhandled rejections.
 */
export function send<K extends CommandName>(name: K, ...args: CommandArgs<K>): void {
  bridge.invoke(name, ...args).catch((error: unknown) => {
    console.error(`Command ${name} failed`, error);
  });
}

export function request<K extends CommandName>(
  name: K,
  ...args: CommandArgs<K>
): Promise<CommandResult<K>> {
  return bridge.invoke(name, ...args);
}
