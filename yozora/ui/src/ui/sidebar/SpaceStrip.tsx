import type { SpaceId } from '@model/types';
import { useMemo } from 'react';
import { useBrowser, useWindow } from '../common/state';
import { SpaceHeader } from './SpaceHeader';
import { TabList } from './TabList';
import './SpaceStrip.css';

/** The spaces this window can switch between, in switcher order. */
export function useSpaceOrder(): SpaceId[] {
  const order = useBrowser((state) => state.spaceOrder);
  const kind = useWindow((window) => window.kind);
  const current = useWindow((window) => window.spaceId);
  // A private window has exactly one space of its own, outside the normal
  // order, and so has a little one.
  return useMemo(() => (kind === 'normal' ? order : [current]), [kind, current, order]);
}

/**
 * Every space's tabs laid side by side, with the current one in view. Switching
 * space slides the strip, so spaces feel like places next to each other rather
 * than a list that reloads.
 */
export function SpaceStrip() {
  const order = useSpaceOrder();
  const current = useWindow((window) => window.spaceId);
  const index = Math.max(0, order.indexOf(current));

  return (
    <div className="space-strip">
      {order.map((spaceId, position) => (
        <section
          key={spaceId}
          className="space-pane"
          data-active={position === index || undefined}
          inert={position !== index}
          style={{ translate: `${(position - index) * 100}% 0` }}
        >
          <SpaceHeader spaceId={spaceId} />
          <TabList spaceId={spaceId} />
        </section>
      ))}
    </div>
  );
}
