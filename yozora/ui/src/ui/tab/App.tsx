import { OWN_PAGES, ownPageOf } from '@model/url';
import { useEffect } from 'react';
import { useResolvedTheme, useThemeVariables } from '../common/theme';
import { Archive } from './Archive';
import { Settings } from './Settings';
import { Welcome } from './Welcome';
import { Whiteboards } from './whiteboard/Whiteboards';
import './App.css';

/**
 * Yozora's own pages that are shown in a tab. Which one this is, its address
 * says (`ownPageUrl` in `@model/url`): the settings, the archive of tabs
 * that were closed for the user, the welcome of a first start, or the
 * whiteboards.
 */
export function App() {
  useThemeVariables(useResolvedTheme());
  const page = ownPageOf(location.href) ?? 'settings';
  // The tab's name in the sidebar.
  useEffect(() => {
    document.title = OWN_PAGES[page];
  }, [page]);

  return (
    <main className="own-page">
      {page === 'archive' ? (
        <Archive />
      ) : page === 'welcome' ? (
        <Welcome />
      ) : page === 'whiteboards' ? (
        <Whiteboards />
      ) : (
        <Settings />
      )}
    </main>
  );
}
