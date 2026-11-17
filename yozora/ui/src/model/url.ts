import { parse as parseDomain } from 'tldts';

/** Scheme of the browser's own pages (settings, history, ...). */
export const INTERNAL_SCHEME = 'chrome';
export const SHOWN_SCHEME = 'yozora';

/**
 * Where Yozora's own pages are served. One of them is shown in a tab, and
 * says which of Yozora's pages it is to be with `?page=`.
 */
const OWN_PAGE = `${INTERNAL_SCHEME}://yozora-shell/tab.html`;

/** Yozora's own pages that are shown in a tab, and what each is called. */
export const OWN_PAGES = {
  settings: 'Settings',
  archive: 'Archived Tabs',
  welcome: 'Welcome',
  whiteboards: 'Whiteboards',
} as const;
export type OwnPage = keyof typeof OWN_PAGES;

export function ownPageUrl(page: OwnPage): string {
  return `${OWN_PAGE}?page=${page}`;
}

/** Which of Yozora's own pages an address is, if it is one. */
export function ownPageOf(url: string): OwnPage | null {
  if (!url.startsWith(`${OWN_PAGE}?`)) return null;
  const page = tryParse(url)?.searchParams.get('page') ?? '';
  return Object.hasOwn(OWN_PAGES, page) ? (page as OwnPage) : null;
}

/** Schemes the user may type and navigate to directly. */
const NAVIGABLE_SCHEMES = new Set([
  'http',
  'https',
  'file',
  'about',
  'data',
  'blob',
  'view-source',
  INTERNAL_SCHEME,
  // An extension's own pages, its options for one.
  'chrome-extension',
]);

/** Schemes we never navigate to from typed input or links handed to us. */
const BLOCKED_SCHEMES = new Set(['javascript', 'vbscript']);

export type ParsedInput = { kind: 'url'; url: string } | { kind: 'search'; query: string };

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;
const SHOWN_PREFIX = new RegExp(`^${SHOWN_SCHEME}://`, 'i');
const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const HOST_PORT_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*:\d{1,5}$/i;

/**
 * Decides whether address-bar input is a URL to visit or a query to search.
 *
 * The rules follow what people expect from Chromium's omnibox: anything with a
 * known scheme, a real domain, an IP address, `localhost`, or `host:port` is a
 * URL; everything else — including anything with spaces — is a search.
 */
export function parseInput(raw: string): ParsedInput | null {
  const typed = raw.trim();
  if (!typed) return null;
  const page = typed.replace(SHOWN_PREFIX, '').replace(/\/$/, '').toLowerCase();
  if (SHOWN_PREFIX.test(typed) && Object.hasOwn(OWN_PAGES, page))
    return { kind: 'url', url: ownPageUrl(page as OwnPage) };
  const input = typed.replace(SHOWN_PREFIX, `${INTERNAL_SCHEME}://`);

  // An explicit "? query" always searches, like Chromium.
  if (input.startsWith('?')) {
    const query = input.slice(1).trim();
    return query ? { kind: 'search', query } : null;
  }

  const scheme = SCHEME_RE.exec(input)?.[1]?.toLowerCase();
  if (scheme && BLOCKED_SCHEMES.has(scheme)) return { kind: 'search', query: input };
  if (scheme && NAVIGABLE_SCHEMES.has(scheme)) {
    // "about:blank", "data:...", "https://example.com" and friends.
    if (scheme === 'http' || scheme === 'https' || scheme === 'file') {
      return URL.canParse(input) ? { kind: 'url', url: input } : { kind: 'search', query: input };
    }
    // A page of the browser's own or of an extension has no blank in its
    // address: "chrome: how to clear the cache" is something to search for.
    if (scheme === INTERNAL_SCHEME || scheme === 'chrome-extension' || scheme === 'view-source') {
      return !/\s/.test(input) && URL.canParse(input)
        ? { kind: 'url', url: input }
        : { kind: 'search', query: typed };
    }
    return { kind: 'url', url: input };
  }

  if (/\s/.test(input)) return { kind: 'search', query: input };

  // Split "host[:port]" from the rest so we can judge the host on its own.
  const hostPort = input.split(/[/?#]/, 1)[0] ?? '';
  const host = hostPort.replace(/:\d{1,5}$/, '').replace(/^.*@/, '');
  const hasPath = input.length > hostPort.length;

  const isLocalhost =
    host.toLowerCase() === 'localhost' || host.toLowerCase().endsWith('.localhost');
  const isIp = IPV4_RE.test(host) || (host.startsWith('[') && host.endsWith(']'));
  if (isLocalhost || isIp || HOST_PORT_RE.test(hostPort)) {
    return candidate(`http://${input}`, input);
  }

  if (host.includes('.')) {
    const parsed = parseDomain(host, { allowPrivateDomains: false });
    // `isIcann` is true only for suffixes on the public list, so "node.js"
    // style words with made-up endings fall through to search.
    if (parsed.domain && parsed.isIcann) return candidate(`https://${input}`, input);
  }

  // A bare intranet host is only a URL when the user disambiguates with a slash.
  if (hasPath && /^[a-z0-9-]+$/i.test(host)) return candidate(`http://${input}`, input);

  return { kind: 'search', query: input };
}

function candidate(url: string, original: string): ParsedInput {
  return URL.canParse(url) ? { kind: 'url', url } : { kind: 'search', query: original };
}

/** Builds a search URL from a template containing `%s`. */
export function buildSearchUrl(template: string, query: string): string {
  return template.replace('%s', encodeURIComponent(query).replace(/%20/g, '+'));
}

export function resolveInput(raw: string, searchTemplate: string): string | null {
  const parsed = parseInput(raw);
  if (!parsed) return null;
  return parsed.kind === 'url' ? parsed.url : buildSearchUrl(searchTemplate, parsed.query);
}

function tryParse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Registrable domain, e.g. `docs.github.com` → `github.com`. */
export function siteOf(url: string): string {
  const parsed = tryParse(url);
  if (!parsed) return '';
  return parseDomain(parsed.hostname).domain ?? parsed.hostname;
}

export function isInternalUrl(url: string): boolean {
  return url.startsWith(`${INTERNAL_SCHEME}:`);
}

export function shownUrl(url: string): string {
  const own = Object.hasOwn(OWN_PAGES, tryParse(url)?.hostname ?? '');
  return isInternalUrl(url) && !own ? SHOWN_SCHEME + url.slice(INTERNAL_SCHEME.length) : url;
}

export function isWebUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

/**
 * The short form shown in the sidebar's address field: just the site.
 * `https://www.github.com/foo` → `github.com`.
 */
export function displayHost(url: string): string {
  if (!url || url === 'about:blank') return '';
  const own = ownPageOf(url);
  if (own) return OWN_PAGES[own];
  const parsed = tryParse(url);
  if (!parsed) return url;
  if (parsed.protocol === `${INTERNAL_SCHEME}:`)
    return shownUrl(`${INTERNAL_SCHEME}://${parsed.hostname}`);
  if (parsed.protocol === 'file:')
    return decodeURIComponent(parsed.pathname.split('/').pop() || 'file');
  if (parsed.protocol === 'about:' || parsed.protocol === 'data:')
    return parsed.protocol.slice(0, -1);
  return parsed.host.replace(/^www\./, '');
}

/**
 * The editable form: the full URL minus noise (`https://`, trailing slash).
 * Other schemes are kept so the user can see they are not on HTTPS.
 */
export function displayUrl(url: string): string {
  if (!url || url === 'about:blank') return '';
  const parsed = tryParse(url);
  if (!parsed) return url;
  const own = ownPageOf(url);
  if (own) return `${SHOWN_SCHEME}://${own}`;
  let text = shownUrl(url);
  if (parsed.protocol === 'https:') text = text.slice('https://'.length);
  if (parsed.pathname === '/' && !parsed.search && !parsed.hash) text = text.replace(/\/$/, '');
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

/** A readable fallback title for a page that has not reported one yet. */
export function titleFromUrl(url: string): string {
  return displayHost(url) || url || 'New Tab';
}

/**
 * Where Chromium serves the icon it has kept for a page, to its own pages.
 * With no icon kept it serves nothing, and what shows it shows the usual
 * globe.
 */
export function iconOf(pageUrl: string): string {
  const query = new URLSearchParams({
    size: '16',
    scaleFactor: '2x',
    pageUrl,
    allowGoogleServerFallback: '0',
    forceEmptyDefaultFavicon: '1',
  });
  return `chrome://favicon2/?${query}`;
}

/**
 * Address of a page icon as the UI may load it: the picture itself, which a
 * tab's icon arrives as, or the browser's own store of icons. Never an
 * address on the web: Yozora's pages do not contact a website.
 */
export function faviconSrc(iconUrl: string | null): string | null {
  if (!iconUrl) return null;
  if (iconUrl.startsWith('data:')) return iconUrl;
  // Chromium serves the icons it has kept, to its own pages only: nowhere else does this address lead anywhere.
  if (iconUrl.startsWith('chrome://favicon2/')) return iconUrl;
  return null;
}
