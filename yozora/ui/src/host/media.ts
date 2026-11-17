import type { Tab } from '@model/types';

/** How long after the player's button was pressed the browser's word on sound is not gone by. */
export const SETTLING_MS = 3000;

/**
 * What a tab's player state comes to, given what it was and what the browser
 * says of the tab now.
 *
 * A tab is a media tab once it has made a sound,
 * and stays one, paused, when the sound stops: until it goes to another page
 * or the player is put away. A player that was put away stays away while the
 * tab goes on sounding, and comes back when it next begins to. The browser
 * says whether a tab is sounding (or would be, were it not muted); it does
 * not say whether anything is playing.
 */
export function mediaAfter(
  was: { media: Tab['media']; url: string; sounding: boolean },
  now: { url: string; sounding: boolean },
): Tab['media'] {
  // Another page: whatever played on the one before is gone with it.
  if (!samePage(was.url, now.url)) return now.sounding ? 'playing' : null;
  // It begins to sound.
  if (now.sounding && !was.sounding) return 'playing';
  // It goes on sounding: what it was, unless that was paused.
  if (now.sounding) return was.media === 'paused' ? 'playing' : was.media;
  return was.media === 'playing' ? 'paused' : was.media;
}

/** Whether two addresses are one page: what follows a `#` is a place in it. */
function samePage(a: string, b: string): boolean {
  return a.replace(/#.*$/, '') === b.replace(/#.*$/, '');
}
