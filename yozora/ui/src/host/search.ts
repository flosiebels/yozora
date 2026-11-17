import type { ShellConnection } from 'chromium:shell';
import type { SearchEngine as ChromiumEngine } from 'chromium:shell-interface';
import type { SearchEngine } from '@model/search-engines';

/**
 * The search engine a search goes to: the browser's
 * default one, which the user chooses in the browser's settings. It is asked
 * for at the start and followed when it changes.
 *
 * Returns how to read it. Until the browser has answered, and if it has no
 * search engine to name, that is `fallback`.
 */
export function followSearchEngine(
  { handler, page }: ShellConnection,
  fallback: SearchEngine,
): () => SearchEngine {
  let current = fallback;
  const take = ({ name, searchUrl }: ChromiumEngine) => {
    // An address with no place for what is searched for searches for nothing.
    current = searchUrl.includes('%s')
      ? { id: 'chromium', name: name || 'the web', searchUrl, suggestUrl: null }
      : fallback;
  };
  page.onSearchEngineChanged.addListener(take);
  void handler.getSearchEngine().then(({ engine }) => take(engine));
  return () => current;
}
