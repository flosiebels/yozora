import { LAYOUT, LITTLE_FIELD, littleFieldRect } from '@model/layout';
import { activeTab } from '@model/selectors';
import { CornerDownLeft } from 'lucide-react';
import { bridge, send } from '../common/bridge';
import { useBrowser, useWindow } from '../common/state';
import { BarField } from './BarField';
import './LittleBar.css';

/**
 * The bar across the top of a little window: the window's buttons, a field
 * that says what the page is and takes an address or a search, and the one
 * thing to do with the page besides closing it, which is to keep it as a tab
 * of the space the window was opened from.
 *
 * The field is shown here and typed into in the overlay, which draws it over
 * this one (`ui/overlay/LittleField.tsx`): a press on it asks for that.
 */
export function LittleBar() {
  const tab = useBrowser((state) => activeTab(state, bridge.windowId));
  const origin = useWindow((window) => window.origin);
  const space = useBrowser((state) => (origin ? state.spaces[origin] : undefined));
  const width = useWindow((window) => window.width);
  // In the middle of the window, where the overlay draws it while it is typed into.
  const field = littleFieldRect(width, tab ? LITTLE_FIELD.keep : 0);

  return (
    <header className="little-bar drag" style={{ height: LAYOUT.littleBarHeight }}>
      <BarField rect={field} tab={tab} />
      {tab && (
        <button
          type="button"
          className="little-bar-side little-bar-keep no-drag"
          style={{ right: LITTLE_FIELD.right, maxWidth: LITTLE_FIELD.keep }}
          title="Keep this page as a tab (⌘O)"
          onClick={() => send('actions.run', 'window.keepLittle')}
        >
          <CornerDownLeft />
          <span>Open in {space ? `${space.icon} ${space.name}` : 'a Space'}</span>
        </button>
      )}
    </header>
  );
}
