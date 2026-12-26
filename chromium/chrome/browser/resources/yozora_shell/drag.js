// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import {text} from './language.js';

const isFolderId = (id)=>id.startsWith('f_');
let commit;
const DRAG_THRESHOLD = 5;
const SCROLL_EDGE = 32;
const ROW_REACH = 48;
let current = null;
let indicator = null;
let highlighted = null;
function setDragging(value) {
    document.querySelector('.favorites-anchor')?.remove();
    if (!value || document.querySelector('.favorites')) return;
    const anchor = document.createElement('div');
    anchor.className = 'favorites-anchor';
    const empty = document.createElement('div');
    empty.className = 'favorites-empty squircle';
    empty.dataset.dropList = 'favorites';
    empty.textContent = text('Drop here to add to Favorites');
    anchor.append(empty);
    document.querySelector('.space-strip')?.before(anchor);
}
export function beginDrag(event, nodeId, send) {
    commit = send;
    if (event.button !== 0 || current) return;
    const source = event.target.closest('[data-node-id]');
    if (!source || event.target.closest('button, input')) return;
    const rect = source.getBoundingClientRect();
    current = {
        nodeId,
        source,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        grabX: event.clientX - rect.left,
        grabY: event.clientY - rect.top,
        ghost: null,
        drop: null,
        scrollFrame: 0
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', onKeyDown, true);
}
function onPointerMove(event) {
    const drag = current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.ghost) {
        const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
        if (distance < DRAG_THRESHOLD) return;
        start(drag);
    }
    const ghost = drag.ghost;
    if (ghost) {
        ghost.style.translate = `${event.clientX - drag.grabX}px ${event.clientY - drag.grabY}px`;
    }
    drag.drop = findDrop(drag, event.clientX, event.clientY);
    showDrop(drag.drop);
    autoScroll(drag, event.clientX, event.clientY);
}
function start(drag) {
    drag.source.setPointerCapture(drag.pointerId);
    const rect = drag.source.getBoundingClientRect();
    const ghost = drag.source.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.removeAttribute('data-node-id');
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    document.body.append(ghost);
    drag.ghost = ghost;
    drag.source.dataset.dragging = 'true';
    document.documentElement.dataset.dragging = 'true';
    setDragging(true);
}
function onPointerUp(event) {
    const drag = current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const moved = drag.ghost !== null;
    const drop = moved ? findDrop(drag, event.clientX, event.clientY) : null;
    finish();
    if (!moved) return;
    window.addEventListener('click', swallow, {
        capture: true,
        once: true
    });
    setTimeout(()=>window.removeEventListener('click', swallow, true), 0);
    if (drop) commit('move', drag.nodeId, JSON.stringify(drop.target));
}
function swallow(event) {
    event.stopPropagation();
    event.preventDefault();
}
function onKeyDown(event) {
    if (event.key === 'Escape') {
        event.stopPropagation();
        cancel();
    }
}
function cancel() {
    finish();
}
function finish() {
    const drag = current;
    current = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', onKeyDown, true);
    if (!drag) return;
    cancelAnimationFrame(drag.scrollFrame);
    drag.ghost?.remove();
    delete drag.source.dataset.dragging;
    delete document.documentElement.dataset.dragging;
    if (drag.source.hasPointerCapture(drag.pointerId)) {
        drag.source.releasePointerCapture(drag.pointerId);
    }
    showDrop(null);
    setDragging(false);
}
function entriesOf(list, draggedId) {
    const entries = [];
    for (const child of list.children){
        if (!(child instanceof HTMLElement)) continue;
        let nodeIds = [];
        if (child.dataset.nodeId) {
            nodeIds = [
                child.dataset.nodeId
            ];
        } else if (child.classList.contains('folder')) {
            const header = child.querySelector(':scope > [data-node-id]');
            nodeIds = header?.dataset.nodeId ? [
                header.dataset.nodeId
            ] : [];
        } else if (child.classList.contains('split-row') || child.classList.contains('tab-strip-split')) {
            nodeIds = [
                ...child.querySelectorAll(':scope > [data-node-id]')
            ].map((segment)=>segment.dataset.nodeId ?? '');
        }
        nodeIds = nodeIds.filter((id)=>id && id !== draggedId);
        if (nodeIds.length > 0) entries.push({
            element: child,
            nodeIds
        });
    }
    return entries;
}
function findDrop(drag, x, y) {
    const bars = drag.source.closest('.bars');
    if (bars) return dropInBars(drag, bars, x, y);
    const panel = drag.source.closest('.bar-panel');
    if (panel && isBeside(panel, x, y)) return dropBesideFolder(panel);
    const row = drag.source.closest('[data-drop-axis="x"]');
    if (row) {
        const bounds = row.getBoundingClientRect();
        return y < bounds.bottom + ROW_REACH ? dropInRow(drag, row, x) : null;
    }
    const under = document.elementFromPoint(x, y);
    if (!under) return null;
    const spaceButton = under.closest('[data-drop-space]');
    if (spaceButton?.dataset.dropSpace) {
        return {
            target: destinationInSpace(drag.nodeId, spaceButton.dataset.dropSpace),
            line: null,
            into: spaceButton
        };
    }
    const list = under.closest('[data-drop-list]');
    if (!list) return null;
    const kind = list.dataset.dropList;
    const draggingFolder = isFolderId(drag.nodeId);
    if (kind === 'favorites') {
        if (draggingFolder) return null;
        return dropInGrid(drag, list, x, y);
    }
    if (kind === 'tabs' && draggingFolder) return null;
    const folderRow = under.closest('.folder-row');
    if (folderRow && folderRow !== drag.source && kind === 'pinned') {
        const rect = folderRow.getBoundingClientRect();
        const inMiddle = y > rect.top + rect.height * 0.25 && y < rect.bottom - rect.height * 0.25;
        const folderId = folderRow.dataset.nodeId;
        const spaceId = spaceOfList(list);
        if (inMiddle && folderId && spaceId) {
            return {
                target: {
                    list: 'pinned',
                    spaceId,
                    folderId
                },
                line: null,
                into: folderRow
            };
        }
    }
    return dropInList(drag, list, kind === 'tabs' ? 'tabs' : 'pinned', y);
}
// Finds the drop position in a horizontal tab layout. Favorites, pinned tabs and
// open tabs are separate lists, and the one nearest to the pointer is used.
function dropInBars(drag, bars, x, y) {
    drag.list = null;
    const below = bars.getBoundingClientRect().bottom;
    if (y > below + ROW_REACH) return null;
    const draggingFolder = isFolderId(drag.nodeId);
    const lists = [...bars.querySelectorAll('[data-drop-list]')]
        .filter((list)=>!draggingFolder || list.dataset.dropList === 'pinned');
    if (!draggingFolder && y > below && !lists.some((list)=>list.dataset.dropList === 'tabs')) {
        // The dynamic layout has hidden its tab row. A tab that is dropped where
        // the row would be becomes an open tab, which shows the row again.
        return {
            target: {
                list: 'tabs',
                spaceId: spaceOfList(lists[0]),
                index: 1
            },
            line: {
                x: 8,
                y: below - 2,
                length: window.innerWidth - 16,
                vertical: false
            },
            into: null
        };
    }
    const rows = [...new Set(lists.map((list)=>list.closest('.bar')))];
    const row = rows.findLast((row)=>y >= row.getBoundingClientRect().top) ?? rows[0];
    let best = Number.POSITIVE_INFINITY;
    for (const list of lists){
        if (list.closest('.bar') !== row) continue;
        const rect = list.getBoundingClientRect();
        const distance = Math.max(rect.left - x, x - rect.right, 0);
        if (distance < best) {
            best = distance;
            drag.list = list;
        }
    }
    if (!drag.list) return null;
    const folder = document.elementFromPoint(x, y)?.closest('.bar-folder');
    if (folder && folder !== drag.source) {
        const rect = folder.getBoundingClientRect();
        if (x > rect.left + rect.width * 0.25 && x < rect.right - rect.width * 0.25) {
            return {
                target: {
                    list: 'pinned',
                    spaceId: spaceOfList(folder),
                    folderId: folder.dataset.nodeId
                },
                line: null,
                into: folder
            };
        }
    }
    return dropInRow(drag, drag.list, x);
}
function isBeside(panel, x, y) {
    const rect = panel.getBoundingClientRect();
    return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
}
// Moves a tab out of the open folder, to the position after the folder.
function dropBesideFolder(panel) {
    const spaceId = panel.querySelector('[data-space-id]')?.dataset.spaceId;
    return spaceId ? {
        target: {
            list: 'pinned',
            spaceId,
            folderId: null,
            index: Number(panel.dataset.after)
        },
        line: null,
        into: null
    } : null;
}
function spaceOfList(list) {
    return list.closest('[data-space-id]')?.dataset.spaceId;
}
function dropInList(drag, list, kind, y) {
    const spaceId = spaceOfList(list);
    if (!spaceId) return null;
    const entries = entriesOf(list, drag.nodeId);
    const bounds = list.getBoundingClientRect();
    let index = 0;
    let lineY = bounds.top + 2;
    for (const entry of entries){
        const rect = entry.element.getBoundingClientRect();
        if (y < rect.top + rect.height / 2) {
            lineY = rect.top - 2;
            break;
        }
        index += entry.nodeIds.length;
        lineY = rect.bottom + 2;
    }
    const folderId = list.dataset.folderId;
    const target = kind === 'tabs' ? {
        list: 'tabs',
        spaceId,
        index
    } : {
        list: 'pinned',
        spaceId,
        folderId: folderId ?? null,
        index
    };
    const first = entries[0]?.element.getBoundingClientRect();
    const left = first ? first.left : bounds.left + 2;
    return {
        target,
        line: {
            x: left,
            y: lineY,
            length: bounds.right - left - 2,
            vertical: false
        },
        into: null
    };
}
function dropInRow(drag, row, x) {
    const spaceId = spaceOfList(row);
    if (!spaceId) return null;
    const entries = entriesOf(row, drag.nodeId);
    const bounds = row.getBoundingClientRect();
    let index = 0;
    let lineX = bounds.left;
    for (const entry of entries){
        const rect = entry.element.getBoundingClientRect();
        if (x < rect.left + rect.width / 2) {
            lineX = rect.left - 3;
            break;
        }
        index += entry.nodeIds.length;
        lineX = rect.right + 1;
    }
    const first = entries[0]?.element.getBoundingClientRect();
    const top = first ? first.top : bounds.top;
    const height = first ? first.height : bounds.height;
    lineX = Math.min(Math.max(lineX, bounds.left), bounds.right - 2);
    const kind = row.dataset.dropList;
    return {
        target: kind === 'favorites' ? {
            list: kind,
            index
        } : {
            list: kind,
            spaceId,
            index
        },
        line: entries.length === 0 && kind !== 'tabs' ? null : {
            x: lineX,
            y: top + 2,
            length: height - 4,
            vertical: true
        },
        into: entries.length === 0 && kind !== 'tabs' ? row : null
    };
}
function dropInGrid(drag, grid, x, y) {
    const tiles = entriesOf(grid, drag.nodeId).map((entry)=>entry.element);
    if (tiles.length === 0) {
        return {
            target: {
                list: 'favorites',
                index: 0
            },
            line: null,
            into: grid
        };
    }
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    for (const [position, tile] of tiles.entries()){
        const rect = tile.getBoundingClientRect();
        const distance = Math.hypot(x - (rect.left + rect.width / 2), y - (rect.top + rect.height / 2));
        if (distance < best) {
            best = distance;
            nearest = position;
        }
    }
    const rect = tiles[nearest]?.getBoundingClientRect();
    if (!rect) return null;
    const after = x > rect.left + rect.width / 2;
    return {
        target: {
            list: 'favorites',
            index: nearest + (after ? 1 : 0)
        },
        line: {
            x: after ? rect.right + 2 : rect.left - 4,
            y: rect.top,
            length: rect.height,
            vertical: true
        },
        into: null
    };
}
function destinationInSpace(nodeId, spaceId) {
    const pinned = isFolderId(nodeId) || !!current?.source.closest('[data-drop-list="pinned"]');
    return pinned ? {
        list: 'pinned',
        spaceId
    } : {
        list: 'tabs',
        spaceId,
        index: 0
    };
}
function showDrop(drop) {
    if (highlighted && highlighted !== drop?.into) {
        delete highlighted.dataset.dropInto;
        highlighted = null;
    }
    if (drop?.into) {
        drop.into.dataset.dropInto = 'true';
        highlighted = drop.into;
    }
    if (!drop?.line) {
        indicator?.remove();
        indicator = null;
        return;
    }
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.className = 'drop-indicator';
        document.body.append(indicator);
    }
    const { x, y, length, vertical } = drop.line;
    indicator.dataset.vertical = String(vertical);
    indicator.style.translate = `${x}px ${y}px`;
    indicator.style.width = vertical ? '2px' : `${length}px`;
    indicator.style.height = vertical ? `${length}px` : '2px';
}
function autoScroll(drag, x, y) {
    cancelAnimationFrame(drag.scrollFrame);
    const row = drag.source.closest('.bars') ? drag.list : drag.source.closest('[data-drop-axis="x"]');
    const scroller = row ?? document.elementFromPoint(x, y)?.closest('.tab-list,.bar-panel');
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    if (row && y >= rect.bottom + ROW_REACH) return;
    const at = row ? x : y;
    const start = row ? rect.left : rect.top;
    const end = row ? rect.right : rect.bottom;
    const speed = at < start + SCROLL_EDGE ? -6 : at > end - SCROLL_EDGE ? 6 : 0;
    if (speed === 0) return;
    const step = ()=>{
        if (current !== drag) return;
        if (row) scroller.scrollLeft += speed;
        else scroller.scrollTop += speed;
        drag.drop = findDrop(drag, x, y);
        showDrop(drag.drop);
        drag.scrollFrame = requestAnimationFrame(step);
    };
    drag.scrollFrame = requestAnimationFrame(step);
}
