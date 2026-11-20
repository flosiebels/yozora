import type { ShellConnection } from 'chromium:shell';
import type { SearchEngine as ChromiumEngine } from 'chromium:shell-interface';
import { searchEngine } from '@model/search-engines';
import { describe, expect, it } from 'vitest';
import { followSearchEngine } from './search';

/** A browser that names `first` as its search engine, and can be made to name another. */
function browser(first: ChromiumEngine) {
  let listener: (engine: ChromiumEngine) => void = () => {};
  const connection = {
    handler: { getSearchEngine: async () => ({ engine: first }) },
    page: {
      onSearchEngineChanged: {
        addListener: (added: typeof listener) => {
          listener = added;
          return 1;
        },
      },
    },
  } as unknown as ShellConnection;
  return { connection, change: (engine: ChromiumEngine) => listener(engine) };
}

const fallback = searchEngine('duckduckgo');
const answered = () => new Promise((done) => setTimeout(done));

describe('followSearchEngine', () => {
  it("uses ours until the browser reports one, then the browser's", async () => {
    const { connection } = browser({ name: 'Findit', searchUrl: 'https://findit.example/?q=%s' });
    const engine = followSearchEngine(connection, fallback);
    expect(engine()).toBe(fallback);
    await answered();
    expect(engine()).toMatchObject({ name: 'Findit', searchUrl: 'https://findit.example/?q=%s' });
  });

  it('follows the user picking another engine', async () => {
    const { connection, change } = browser({
      name: 'Findit',
      searchUrl: 'https://findit.example/?q=%s',
    });
    const engine = followSearchEngine(connection, fallback);
    await answered();
    change({ name: 'Other', searchUrl: 'https://other.example/s?query=%s' });
    expect(engine()).toMatchObject({
      name: 'Other',
      searchUrl: 'https://other.example/s?query=%s',
    });
  });

  it('keeps ours when the browser has no engine', async () => {
    const { connection, change } = browser({ name: '', searchUrl: '' });
    const engine = followSearchEngine(connection, fallback);
    await answered();
    expect(engine()).toBe(fallback);

    change({ name: 'Findit', searchUrl: 'https://findit.example/?q=%s' });
    expect(engine().name).toBe('Findit');
    // An address with no place for the words searches for nothing.
    change({ name: 'Broken', searchUrl: 'https://broken.example/' });
    expect(engine()).toBe(fallback);
  });
});
