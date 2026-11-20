import { describe, expect, it } from 'vitest';
import {
  buildSearchUrl,
  displayHost,
  displayUrl,
  ownPageOf,
  ownPageUrl,
  parseInput,
  resolveInput,
  siteOf,
} from './url';

describe('parseInput', () => {
  const url = (input: string) => {
    const parsed = parseInput(input);
    return parsed?.kind === 'url' ? parsed.url : null;
  };
  const query = (input: string) => {
    const parsed = parseInput(input);
    return parsed?.kind === 'search' ? parsed.query : null;
  };

  it('returns null for empty input', () => {
    expect(parseInput('')).toBeNull();
    expect(parseInput('   ')).toBeNull();
    expect(parseInput('?')).toBeNull();
  });

  it('keeps explicit URLs as they are', () => {
    expect(url('https://example.com/a?b=c#d')).toBe('https://example.com/a?b=c#d');
    expect(url('http://example.com')).toBe('http://example.com');
    expect(url('about:blank')).toBe('about:blank');
    expect(url('chrome://settings')).toBe('chrome://settings');
    // With a blank in it, it is something to search for, not a page of the browser's.
    expect(parseInput('chrome: how to clear the cache')).toEqual({
      kind: 'search',
      query: 'chrome: how to clear the cache',
    });
    expect(url('chrome-extension://abc/options.html')).toBe('chrome-extension://abc/options.html');
    expect(url('file:///Users/me/index.html')).toBe('file:///Users/me/index.html');
  });

  it('adds https to bare domains', () => {
    expect(url('example.com')).toBe('https://example.com');
    expect(url('github.com/flosiebels/yozora')).toBe('https://github.com/flosiebels/yozora');
    expect(url('sub.domain.co.uk/path?x=1')).toBe('https://sub.domain.co.uk/path?x=1');
    expect(url('  example.com  ')).toBe('https://example.com');
  });

  it('uses http for local addresses', () => {
    expect(url('localhost')).toBe('http://localhost');
    expect(url('localhost:3000/app')).toBe('http://localhost:3000/app');
    expect(url('127.0.0.1:8080')).toBe('http://127.0.0.1:8080');
    expect(url('192.168.1.1')).toBe('http://192.168.1.1');
    expect(url('[::1]:9000')).toBe('http://[::1]:9000');
    expect(url('myhost:5173')).toBe('http://myhost:5173');
    expect(url('intranet/')).toBe('http://intranet/');
  });

  it('searches for everything else', () => {
    expect(query('hello world')).toBe('hello world');
    expect(query('typescript')).toBe('typescript');
    expect(query('what is example.com')).toBe('what is example.com');
    expect(query('node.jsx')).toBe('node.jsx');
    expect(query('? example.com')).toBe('example.com');
    expect(query('3.14')).toBe('3.14');
  });

  it('never navigates to script URLs', () => {
    expect(query('javascript:alert(1)')).toBe('javascript:alert(1)');
  });
});

describe('search', () => {
  it('builds a search URL from a template', () => {
    expect(buildSearchUrl('https://duckduckgo.com/?q=%s', 'a b&c')).toBe(
      'https://duckduckgo.com/?q=a+b%26c',
    );
  });

  it('resolves input to a URL either way', () => {
    const template = 'https://duckduckgo.com/?q=%s';
    expect(resolveInput('example.com', template)).toBe('https://example.com');
    expect(resolveInput('cats', template)).toBe('https://duckduckgo.com/?q=cats');
    expect(resolveInput(' ', template)).toBeNull();
  });
});

describe('display helpers', () => {
  it('shows only the site in the sidebar field', () => {
    expect(displayHost('https://www.github.com/flosiebels')).toBe('github.com');
    expect(displayHost('http://localhost:3000/x')).toBe('localhost:3000');
    expect(displayHost('chrome://settings/privacy')).toBe('chrome://settings');
    expect(parseInput('yozora://settings/')).toEqual({ kind: 'url', url: ownPageUrl('settings') });
    expect(displayUrl(ownPageUrl('settings'))).toBe('yozora://settings');
    // One of Yozora's own pages goes by its name.
    expect(displayHost(ownPageUrl('settings'))).toBe('Settings');
    expect(displayHost('about:blank')).toBe('');
    expect(displayHost('')).toBe('');
  });

  it('strips noise from the editable URL', () => {
    expect(displayUrl('https://example.com/')).toBe('example.com');
    expect(displayUrl('https://example.com/a%20b')).toBe('example.com/a b');
    expect(displayUrl('http://example.com/')).toBe('http://example.com');
    expect(displayUrl('about:blank')).toBe('');
  });

  it('extracts the site', () => {
    expect(siteOf('https://docs.github.com/en')).toBe('github.com');
    expect(siteOf('http://localhost:3000')).toBe('localhost');
    expect(siteOf('not a url')).toBe('');
  });
});

describe("Yozora's own pages", () => {
  it('have an address and are recognised by it', () => {
    expect(ownPageUrl('settings')).toBe('chrome://yozora-shell/tab.html?page=settings');
    expect(ownPageOf(ownPageUrl('settings'))).toBe('settings');
  });

  it('are nothing else', () => {
    expect(ownPageOf('chrome://yozora-shell/tab.html?page=nonsense')).toBeNull();
    expect(ownPageOf('chrome://yozora-shell/?window=3')).toBeNull();
    expect(ownPageOf('https://example.com/tab.html?page=settings')).toBeNull();
    expect(ownPageOf('chrome://settings/')).toBeNull();
  });
});
