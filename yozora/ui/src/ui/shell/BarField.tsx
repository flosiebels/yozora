import type { Rect } from '@model/layout';
import { tabTitle } from '@model/selectors';
import type { Tab } from '@model/types';
import { displayUrl } from '@model/url';
import { Search } from 'lucide-react';
import { send } from '../common/bridge';
import { Favicon } from '../common/Favicon';
import '../common/LittleField.css';
import './LittleBar.css';

interface BarFieldProps {
  /** Where the field is in the window: see `barFieldOf`. */
  rect: Rect;
  /** The tab in front, whose page the field is about; none in an empty window. */
  tab: Tab | undefined;
}

/**
 * The field in the bar across the top of a window that has no sidebar: a
 * little window, and a private one. It says what the page is, and a press on
 * it asks for an address or a search. In a little window that is typed into
 * the field itself, which the overlay draws over this one
 * (`ui/overlay/LittleField.tsx`); in a private window into the command bar.
 */
export function BarField({ rect, tab }: BarFieldProps) {
  return (
    <button
      type="button"
      className="little-field little-bar-field no-drag"
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      title={tab ? tab.url : undefined}
      aria-label="Search or enter address"
      // With a page, what is typed replaces it; without one, it is the page.
      onClick={() => send('window.openCommandBar', tab ? 'edit-url' : 'new-tab')}
    >
      <span className="little-field-icon">
        {tab ? (
          <Favicon icon={tab.favicon} profileId={tab.profileId} pageUrl={tab.url} />
        ) : (
          <Search />
        )}
      </span>
      {tab ? (
        <>
          <span className="little-bar-title">{tabTitle(tab)}</span>
          <span className="little-bar-host">{displayUrl(tab.url)}</span>
        </>
      ) : (
        <span className="little-bar-placeholder">Search or enter address…</span>
      )}
    </button>
  );
}
