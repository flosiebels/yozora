import { type FolderId, isFolderId, type NodeId } from '@model/types';
import { ChevronRight, Folder, FolderOpen } from 'lucide-react';
import { send } from '../common/bridge';
import { InlineEdit } from '../common/InlineEdit';
import { useBrowser, useWindow } from '../common/state';
import { beginDrag } from './drag';
import { TabRow } from './TabRow';
import './PinnedList.css';

/** Pinned tabs and folders, in order; folders render their contents indented. */
export function PinnedList({ nodes, depth = 0 }: { nodes: readonly NodeId[]; depth?: number }) {
  return nodes.map((id) =>
    isFolderId(id) ? (
      <FolderNode key={id} folderId={id} depth={depth} />
    ) : (
      <TabRow key={id} tabId={id} depth={depth} />
    ),
  );
}

function FolderNode({ folderId, depth }: { folderId: FolderId; depth: number }) {
  const folder = useBrowser((state) => state.folders[folderId]);
  const activeTabId = useWindow((window) => window.activeTabId);
  const editing = useWindow(
    (window) => window.editing?.type === 'folder' && window.editing.id === folderId,
  );
  if (!folder) return null;

  // A collapsed folder still shows the tab you are on, so you never lose your place.
  const shown = folder.collapsed
    ? folder.children.filter((id) => id === activeTabId)
    : folder.children;

  const finishRename = (value: string | null) => {
    if (value?.trim()) send('folders.update', folderId, { name: value });
    send('window.setEditing', null);
  };

  return (
    <div className="folder" data-collapsed={folder.collapsed || undefined}>
      {/* biome-ignore lint/a11y/useSemanticElements: a button cannot contain the rename field */}
      <div
        className="folder-row squircle no-drag"
        role="button"
        tabIndex={0}
        aria-expanded={!folder.collapsed}
        data-node-id={folderId}
        style={depth > 0 ? { marginLeft: 2 + depth * 14 } : undefined}
        onPointerDown={(event) => beginDrag(event.nativeEvent, folderId)}
        onClick={() => send('folders.update', folderId, { collapsed: !folder.collapsed })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            send('folders.update', folderId, { collapsed: !folder.collapsed });
          }
        }}
        onContextMenu={() => send('folders.showMenu', folderId)}
      >
        <span className="folder-icon">{folder.collapsed ? <Folder /> : <FolderOpen />}</span>
        {editing ? (
          <InlineEdit value={folder.name} label="Folder name" onDone={finishRename} />
        ) : (
          <span className="folder-name">{folder.name}</span>
        )}
        <ChevronRight className="folder-chevron" />
      </div>
      <div className="folder-children" data-drop-list="pinned" data-folder-id={folderId}>
        <PinnedList nodes={shown} depth={depth + 1} />
      </div>
    </div>
  );
}
