import { describe, expect, it } from 'vitest';
import { mediaAfter } from './media';

const page = 'https://music.example/album';
const was = (media: 'playing' | 'paused' | null, sounding: boolean, url = page) => ({
  media,
  url,
  sounding,
});

describe('mediaAfter', () => {
  it('marks a tab as media when it starts playing sound and keeps it, paused, when it stops', () => {
    expect(mediaAfter(was(null, false), { url: page, sounding: false })).toBeNull();
    expect(mediaAfter(was(null, false), { url: page, sounding: true })).toBe('playing');
    expect(mediaAfter(was('playing', true), { url: page, sounding: true })).toBe('playing');
    expect(mediaAfter(was('playing', true), { url: page, sounding: false })).toBe('paused');
    expect(mediaAfter(was('paused', false), { url: page, sounding: false })).toBe('paused');
    expect(mediaAfter(was('paused', false), { url: page, sounding: true })).toBe('playing');
  });

  it('keeps a dismissed player dismissed while the tab keeps playing', () => {
    expect(mediaAfter(was(null, true), { url: page, sounding: true })).toBeNull();
    // Until it stops and begins again.
    expect(mediaAfter(was(null, true), { url: page, sounding: false })).toBeNull();
    expect(mediaAfter(was(null, false), { url: page, sounding: true })).toBe('playing');
  });

  it('forgets the media when the tab navigates away', () => {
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
