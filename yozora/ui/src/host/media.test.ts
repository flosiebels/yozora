import { describe, expect, it } from 'vitest';
import { mediaAfter } from './media';

const page = 'https://music.example/album';
const was = (media: 'playing' | 'paused' | null, sounding: boolean, url = page) => ({
  media,
  url,
  sounding,
});

describe('mediaAfter', () => {
  it('makes a media tab of one that begins to sound, and keeps it one, paused, when it stops', () => {
    expect(mediaAfter(was(null, false), { url: page, sounding: false })).toBeNull();
    expect(mediaAfter(was(null, false), { url: page, sounding: true })).toBe('playing');
    expect(mediaAfter(was('playing', true), { url: page, sounding: true })).toBe('playing');
    expect(mediaAfter(was('playing', true), { url: page, sounding: false })).toBe('paused');
    expect(mediaAfter(was('paused', false), { url: page, sounding: false })).toBe('paused');
    expect(mediaAfter(was('paused', false), { url: page, sounding: true })).toBe('playing');
  });

  it('leaves a player that was put away put away while the tab goes on sounding', () => {
    expect(mediaAfter(was(null, true), { url: page, sounding: true })).toBeNull();
    // Until it stops and begins again.
    expect(mediaAfter(was(null, true), { url: page, sounding: false })).toBeNull();
    expect(mediaAfter(was(null, false), { url: page, sounding: true })).toBe('playing');
  });

  it('forgets what played on a page the tab has left', () => {
    expect(
      mediaAfter(was('paused', false), { url: 'https://other.example/', sounding: false }),
    ).toBeNull();
    expect(
      mediaAfter(was('playing', true), { url: 'https://other.example/', sounding: true }),
    ).toBe('playing');
    // A place within the same page is the same page.
    expect(mediaAfter(was('paused', false), { url: `${page}#track-2`, sounding: false })).toBe(
      'paused',
    );
  });
});
