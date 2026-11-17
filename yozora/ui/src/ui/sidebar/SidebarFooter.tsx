import type { SpaceId } from '@model/types';
import { Plus } from 'lucide-react';
import { send } from '../common/bridge';
import { IconButton } from '../common/IconButton';
import { useBrowser, useWindow } from '../common/state';
import { DownloadsButton } from './DownloadsButton';
import { useSpaceOrder } from './SpaceStrip';
import './SidebarFooter.css';

/** The bottom of the sidebar: one button per space, and the "add" button. */
export function SidebarFooter() {
  const order = useSpaceOrder();
  const current = useWindow((window) => window.spaceId);
  const kind = useWindow((window) => window.kind);

  return (
    <div className="sidebar-footer no-drag">
      <div className="sidebar-footer-side">
        <DownloadsButton />
      </div>
      <div className="space-switcher" role="tablist" aria-label="Spaces">
        {/* With one space there is nowhere to switch to; the same goes for a
            private window, which only ever has its own. */}
        {kind === 'normal' &&
          order.length > 1 &&
          order.map((spaceId) => (
            <SpaceButton key={spaceId} spaceId={spaceId} active={spaceId === current} />
          ))}
      </div>
      <div className="sidebar-footer-side">
        <IconButton label="New…" onClick={() => send('sidebar.showAddMenu')}>
          <Plus />
        </IconButton>
      </div>
    </div>
  );
}

function SpaceButton({ spaceId, active }: { spaceId: SpaceId; active: boolean }) {
  const name = useBrowser((state) => state.spaces[spaceId]?.name ?? '');
  const icon = useBrowser((state) => state.spaces[spaceId]?.icon ?? '');

  return (
    <button
      type="button"
      className="space-button"
      role="tab"
      aria-selected={active}
      aria-label={name}
      title={name}
      data-active={active || undefined}
      data-drop-space={spaceId}
      onClick={() => send('spaces.switch', spaceId)}
      onContextMenu={() => send('spaces.showMenu', spaceId)}
    >
      {icon}
    </button>
  );
}
