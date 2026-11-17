import { displayUrl } from '@model/url';
import { useWindow } from '../common/state';
import './HoveredLink.css';

/**
 * Where the link under the pointer leads, shown at the foot of the sidebar —
 * the job a status bar does in other browsers. It floats over the bottom of
 * the tab list so that appearing and disappearing never moves anything.
 */
export function HoveredLink() {
  const url = useWindow((window) => window.hoveredUrl);
  if (!url) return null;
  return (
    <div className="hovered-link" aria-hidden="true">
      {displayUrl(url)}
    </div>
  );
}
