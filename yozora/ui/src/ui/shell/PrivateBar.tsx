import { LAYOUT, LITTLE_FIELD, littleFieldRect } from '@model/layout';
import { activeSpace, activeTab } from '@model/selectors';
import { bridge } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import { BarField } from './BarField';
import { TabStrip } from './TabStrip';
import './LittleBar.css';

/**
 * What a private window has across its top in place of a sidebar: the bar of
 * a little window (`LittleBar.tsx`), with a row for its tabs above it. The
 * window's own buttons are at the head of that row.
 *
 * The field says what the page in front is, and a press on it opens the
 * command bar. Where a little window has the button that keeps its page,
 * this bar says that the window is private: nothing in it is kept.
 */
export function PrivateBar() {
  const tab = useBrowser((state) => activeTab(state, bridge.windowId));
  const icon = useBrowser((state) => activeSpace(state, bridge.windowId)?.icon ?? '');
  const width = useWindow((window) => window.width);
  const field = littleFieldRect(width, LITTLE_FIELD.badge, LAYOUT.tabStripHeight);

  return (
    <header
      className="little-bar drag"
      style={{ height: LAYOUT.tabStripHeight + LAYOUT.littleBarHeight }}
    >
      <TabStrip />
      <BarField rect={field} tab={tab} />
      <div
        className="little-bar-side little-bar-private"
        style={{
          top: LAYOUT.tabStripHeight + LAYOUT.littleBarHeight / 2,
          right: LITTLE_FIELD.right,
          maxWidth: LITTLE_FIELD.badge,
        }}
      >
        <span aria-hidden="true">{icon}</span>
        <span>Private</span>
      </div>
    </header>
  );
}
