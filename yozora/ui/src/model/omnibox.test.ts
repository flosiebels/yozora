import { describe, expect, it } from 'vitest';
import { sitePrefix } from './omnibox';

describe('sitePrefix', () => {
  it('is the typed text, lower case', () => {
    expect(sitePrefix('gi')).toBe('gi');
    expect(sitePrefix('  GitHub.c ')).toBe('github.c');
    expect(sitePrefix('localhost:30')).toBe('localhost:30');
    expect(sitePrefix('127.0.0.1:8080')).toBe('127.0.0.1:8080');
    expect(sitePrefix('[::1]:3000')).toBe('[::1]:3000');
  });

  it('ignores a scheme and www., which are not part of how a site is written', () => {
    expect(sitePrefix('https://gi')).toBe('gi');
    expect(sitePrefix('http://www.gi')).toBe('gi');
    expect(sitePrefix('www.gi')).toBe('gi');
  });

  it('keeps a half-typed scheme: it may as well be the start of a site', () => {
    expect(sitePrefix('htt')).toBe('htt');
    expect(sitePrefix('www')).toBe('www');
  });

  it('is null when nothing of the site has been typed yet', () => {
    expect(sitePrefix('')).toBeNull();
    expect(sitePrefix('   ')).toBeNull();
    expect(sitePrefix('https://')).toBeNull();
    expect(sitePrefix('www.')).toBeNull();
  });

  it('is null once the text goes beyond the site', () => {
    expect(sitePrefix('github.com/')).toBeNull();
    expect(sitePrefix('github.com/flo')).toBeNull();
    expect(sitePrefix('github.com?tab=x')).toBeNull();
    expect(sitePrefix('night sky')).toBeNull();
    expect(sitePrefix('ftp://example')).toBeNull();
    expect(sitePrefix('café')).toBeNull();
  });
});
