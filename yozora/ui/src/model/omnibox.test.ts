import { describe, expect, it } from 'vitest';
import { sitePrefix } from './omnibox';

describe('sitePrefix', () => {
  it('is the input, lower case', () => {
    expect(sitePrefix('gi')).toBe('gi');
    expect(sitePrefix('  GitHub.c ')).toBe('github.c');
    expect(sitePrefix('localhost:30')).toBe('localhost:30');
    expect(sitePrefix('127.0.0.1:8080')).toBe('127.0.0.1:8080');
    expect(sitePrefix('[::1]:3000')).toBe('[::1]:3000');
  });

  it('ignores the scheme and www., which are not part of the site', () => {
    expect(sitePrefix('https://gi')).toBe('gi');
    expect(sitePrefix('http://www.gi')).toBe('gi');
    expect(sitePrefix('www.gi')).toBe('gi');
  });

  it('keeps a partly typed scheme, since it could be the start of a site', () => {
    expect(sitePrefix('htt')).toBe('htt');
    expect(sitePrefix('www')).toBe('www');
  });

  it('is null when no part of the site has been typed', () => {
    expect(sitePrefix('')).toBeNull();
    expect(sitePrefix('   ')).toBeNull();
    expect(sitePrefix('https://')).toBeNull();
    expect(sitePrefix('www.')).toBeNull();
  });

  it('is null once the input goes past the site', () => {
    expect(sitePrefix('github.com/')).toBeNull();
    expect(sitePrefix('github.com/flo')).toBeNull();
    expect(sitePrefix('github.com?tab=x')).toBeNull();
    expect(sitePrefix('night sky')).toBeNull();
    expect(sitePrefix('ftp://example')).toBeNull();
    expect(sitePrefix('café')).toBeNull();
  });
});
