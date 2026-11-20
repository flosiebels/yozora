import { describe, expect, it } from 'vitest';
import {
  MAX_ROUTES,
  normalizeRoutePattern,
  readRoutes,
  routeFor,
  withoutRoute,
  withRoute,
} from './routes';

describe('site key for routing', () => {
  it('is the host in lower case, without scheme, www or trailing slash', () => {
    expect(normalizeRoutePattern('GitHub.com')).toBe('github.com');
    expect(normalizeRoutePattern(' https://www.github.com/ ')).toBe('github.com');
    expect(normalizeRoutePattern('http://localhost:3000')).toBe('localhost:3000');
  });

  it('keeps the start of the path and drops the query', () => {
    expect(normalizeRoutePattern('github.com/yozora/')).toBe('github.com/yozora');
    expect(normalizeRoutePattern('docs.google.com/spreadsheets?x=1')).toBe(
      'docs.google.com/spreadsheets',
    );
  });

  it('is empty for anything that is not a site', () => {
    for (const input of ['', '   ', 'work', 'two words.com', 'https://']) {
      expect(normalizeRoutePattern(input), input).toBeNull();
    }
  });
});

describe('where a link from another app opens', () => {
  const routes = [
    { pattern: 'github.com', spaceId: 'work' },
    { pattern: 'github.com/moon', spaceId: 'personal' },
    { pattern: 'docs.google.com/spreadsheets', spaceId: 'work' },
  ];

  it('in the space of its site, including its paths and subdomains', () => {
    expect(routeFor('https://github.com/yozora/yozora', routes)).toBe('work');
    expect(routeFor('https://www.github.com/', routes)).toBe('work');
    expect(routeFor('https://gist.github.com/abc', routes)).toBe('work');
  });

  it('by the most specific route that matches', () => {
    expect(routeFor('https://github.com/moon/notes', routes)).toBe('personal');
    expect(routeFor('https://github.com/moon', routes)).toBe('personal');
    // Not a page under /moon, only one whose name begins the same.
    expect(routeFor('https://github.com/moonlight', routes)).toBe('work');
  });

  it('nowhere in particular when no route matches', () => {
    expect(routeFor('https://notgithub.com/', routes)).toBeNull();
    expect(routeFor('https://docs.google.com/document/d/1', routes)).toBeNull();
    expect(routeFor('https://docs.google.com/spreadsheets/d/1', routes)).toBe('work');
    expect(routeFor('file:///Users/me/github.com.html', routes)).toBeNull();
    expect(routeFor('not a url', routes)).toBeNull();
    expect(routeFor('https://github.com/', [])).toBeNull();
  });

  it('treats different ports as different sites', () => {
    const local = [{ pattern: 'localhost:3000', spaceId: 'work' }];
    expect(routeFor('http://localhost:3000/app', local)).toBe('work');
    expect(routeFor('http://localhost:4000/app', local)).toBeNull();
  });
});

describe('site routing list', () => {
  const routes = [{ pattern: 'github.com', spaceId: 's_work' }];

  it('adds one more site, in order', () => {
    expect(withRoute(routes, 'https://www.Example.com/', 's_home')).toEqual([
      { pattern: 'example.com', spaceId: 's_home' },
      { pattern: 'github.com', spaceId: 's_work' },
    ]);
  });

  it('moves a site that had a space to the new one, keeping it once', () => {
    expect(withRoute(routes, 'github.com', 's_home')).toEqual([
      { pattern: 'github.com', spaceId: 's_home' },
    ]);
  });

  it('rejects non-sites and entries beyond the limit', () => {
    expect(withRoute(routes, 'not a site', 's_home')).toBeNull();
    const full = Array.from({ length: MAX_ROUTES }, (_, index) => ({
      pattern: `site${index}.example`,
      spaceId: 's',
    }));
    expect(withRoute(full, 'one-more.example', 's')).toBeNull();
    // Changing one that is there is not one more.
    expect(withRoute(full, 'site0.example', 's_other')).toHaveLength(MAX_ROUTES);
  });

  it('removes one', () => {
    expect(withoutRoute(routes, 'github.com')).toEqual([]);
    expect(withoutRoute(routes, 'example.com')).toEqual(routes);
  });

  it('reads back without invalid routes or routes to deleted spaces', () => {
    const spaces = new Set(['s_work']);
    expect(
      readRoutes(
        [
          { pattern: 'GitHub.com', spaceId: 's_work' },
          { pattern: 'github.com', spaceId: 's_work' },
          { pattern: 'gone.example', spaceId: 's_deleted' },
          { pattern: 'no site', spaceId: 's_work' },
          { pattern: 7, spaceId: 's_work' },
          null,
          'text',
        ],
        spaces,
      ),
    ).toEqual([{ pattern: 'github.com', spaceId: 's_work' }]);
    expect(readRoutes('nothing', spaces)).toEqual([]);
  });
});
