export interface SearchEngine {
  id: string;
  name: string;
  /** Results page; `%s` is replaced by the query. */
  searchUrl: string;
  /** JSON suggestion endpoint in OpenSearch format, if the engine offers one. */
  suggestUrl: string | null;
}

export const SEARCH_ENGINES: SearchEngine[] = [
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrl: 'https://duckduckgo.com/?q=%s',
    suggestUrl: 'https://duckduckgo.com/ac/?q=%s&type=list',
  },
  {
    id: 'google',
    name: 'Google',
    searchUrl: 'https://www.google.com/search?q=%s',
    suggestUrl: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s',
  },
  {
    id: 'brave',
    name: 'Brave Search',
    searchUrl: 'https://search.brave.com/search?q=%s',
    suggestUrl: 'https://search.brave.com/api/suggest?q=%s',
  },
  {
    id: 'kagi',
    name: 'Kagi',
    searchUrl: 'https://kagi.com/search?q=%s',
    suggestUrl: 'https://kagi.com/api/autosuggest?q=%s',
  },
  {
    id: 'startpage',
    name: 'Startpage',
    searchUrl: 'https://www.startpage.com/sp/search?query=%s',
    suggestUrl: null,
  },
  {
    id: 'ecosia',
    name: 'Ecosia',
    searchUrl: 'https://www.ecosia.org/search?q=%s',
    suggestUrl: 'https://ac.ecosia.org/autocomplete?q=%s&type=list',
  },
  {
    id: 'bing',
    name: 'Bing',
    searchUrl: 'https://www.bing.com/search?q=%s',
    suggestUrl: 'https://api.bing.com/osjson.aspx?query=%s',
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    searchUrl: 'https://www.perplexity.ai/search?q=%s',
    suggestUrl: null,
  },
];

const FALLBACK = SEARCH_ENGINES[0] as SearchEngine;

export function searchEngine(id: string): SearchEngine {
  return SEARCH_ENGINES.find((engine) => engine.id === id) ?? FALLBACK;
}
