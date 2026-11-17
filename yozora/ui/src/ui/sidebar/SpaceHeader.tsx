import type { SpaceId } from '@model/types';
import { Ellipsis } from 'lucide-react';
import { send } from '../common/bridge';
import { InlineEdit } from '../common/InlineEdit';
import { useBrowser, useWindow } from '../common/state';
import './SpaceHeader.css';

/** The space's icon and name above its tabs. Double-click the name to rename. */
export function SpaceHeader({ spaceId }: { spaceId: SpaceId }) {
  const name = useBrowser((state) => state.spaces[spaceId]?.name ?? '');
  const icon = useBrowser((state) => state.spaces[spaceId]?.icon ?? '');
  const isPrivate = useBrowser((state) => state.spaces[spaceId]?.ephemeral ?? false);
  const editing = useWindow(
    (window) => window.editing?.type === 'space' && window.editing.id === spaceId,
  );

  const finish = (value: string | null) => {
    if (value?.trim() && value.trim() !== name) send('spaces.update', spaceId, { name: value });
    send('window.setEditing', null);
  };

  // A private window's space is not something to rename, theme or delete.
  if (isPrivate) {
    return (
      <div className="space-header no-drag">
        <span className="space-header-icon">{icon}</span>
        <span className="space-header-name">Private Browsing</span>
      </div>
    );
  }

  return (
    <div className="space-header no-drag" onContextMenu={() => send('spaces.showMenu', spaceId)}>
      <span className="space-header-icon">{icon}</span>
      {editing ? (
        <InlineEdit value={name} label="Space name" onDone={finish} />
      ) : (
        <span
          className="space-header-name"
          onDoubleClick={() => send('window.setEditing', { type: 'space', id: spaceId })}
        >
          {name}
        </span>
      )}
      <button
        type="button"
        className="space-header-more"
        aria-label="Space options"
        onClick={() => send('spaces.showMenu', spaceId)}
      >
        <Ellipsis />
      </button>
    </div>
  );
}
