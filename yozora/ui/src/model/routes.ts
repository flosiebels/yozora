/**
 * Routes for links that come from other programs: "anything at github.com
 * opens in Work". Without a route such a link opens in the space the
 * frontmost window is on, whatever it happens to be.
 *
 * A route is a site, optionally with the beginning of a path:
 * `github.com`, `github.com/yozora`, `docs.google.com/spreadsheets`.
 */

import type { SpaceId } from './types';

export interface LinkRoute {
  /** As `normalizeRoutePattern` leaves it: a host, perhaps followed by a path. */
  pattern: string;
  spaceId: SpaceId;
}

/** More routes than anyone means to have; a limit so the settings file cannot grow without end. */
export const MAX_ROUTES = 200;

/**
 * What the user typed, as a pattern: without scheme, `www.`, query or trailing
 * slash, the host in lower case. `null` if there is no site in it.
 */
export function normalizeRoutePattern(input: string): string | null {
  const text = input.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  if (text === '' || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(`https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '');
  // A site has a dot in it, or is this machine.
  if (!host.includes('.') && host !== 'localhost') return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${host}${url.port ? `:${url.port}` : ''}${path}`;
}

/**
 * The space a link should open in, or `null` if no route covers it. A route
 * covers its site and the sites under it (`github.com` covers
 * `gist.github.com`), and with a path, the pages under that path. Where
 * several cover a link the most particular one decides.
 */
export function routeFor(url: string, routes: readonly LinkRoute[]): SpaceId | null {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return null;
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
  const host = `${target.hostname.replace(/^www\./, '')}${target.port ? `:${target.port}` : ''}`;
  const path = target.pathname.replace(/\/+$/, '');

  let best: LinkRoute | null = null;
  for (const route of routes) {
    const slash = route.pattern.indexOf('/');
    const routeHost = slash === -1 ? route.pattern : route.pattern.slice(0, slash);
    const routePath = slash === -1 ? '' : route.pattern.slice(slash);
    const hostCovers = host === routeHost || host.endsWith(`.${routeHost}`);
    const pathCovers = routePath === '' || path === routePath || path.startsWith(`${routePath}/`);
    if (hostCovers && pathCovers && (!best || route.pattern.length > best.pattern.length)) {
      best = route;
    }
  }
  return best?.spaceId ?? null;
}

/** The routes with one more, or with another space for a site that had one. `null` if that is no site. */
export function withRoute(
  routes: readonly LinkRoute[],
  input: string,
  spaceId: SpaceId,
): LinkRoute[] | null {
  const pattern = normalizeRoutePattern(input);
  if (!pattern) return null;
  const others = routes.filter((route) => route.pattern !== pattern);
  if (others.length >= MAX_ROUTES) return null;
  return [...others, { pattern, spaceId }].sort((a, b) => a.pattern.localeCompare(b.pattern));
}

export function withoutRoute(routes: readonly LinkRoute[], pattern: string): LinkRoute[] {
  return routes.filter((route) => route.pattern !== pattern);
}

/**
 * A list of routes read from what was kept, with anything that is not a
 * route left out, and any whose space is not among `spaces`: a route to a
 * space that was deleted leads nowhere.
 */
export function readRoutes(value: unknown, spaces: ReadonlySet<string>): LinkRoute[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const routes: LinkRoute[] = [];
  for (const raw of value as unknown[]) {
    const { pattern, spaceId } = (raw ?? {}) as Partial<LinkRoute>;
    if (typeof pattern !== 'string' || typeof spaceId !== 'string') continue;
    const site = normalizeRoutePattern(pattern);
    if (!site || seen.has(site) || !spaces.has(spaceId)) continue;
    seen.add(site);
    routes.push({ pattern: site, spaceId });
  }
  return routes.sort((a, b) => a.pattern.localeCompare(b.pattern)).slice(0, MAX_ROUTES);
}
