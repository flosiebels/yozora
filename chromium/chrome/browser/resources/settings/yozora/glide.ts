// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The highlight under the pointer. A card has one, which travels from row to
 * row, and appears and fades in place at the edges of the card.
 */

const ROWS = 'cr-link-row, settings-toggle-button, .cr-row, .settings-box, .list-item, .row, ' +
    'cr-radio-button, controlled-radio-button, settings-collapse-radio-button';

function rowAt(event: Event, card: HTMLElement) {
  let row: HTMLElement|undefined;
  for (const target of event.composedPath()) {
    if (target === card) break;
    if (!(target instanceof HTMLElement)) continue;
    // A dialog belongs to the element that opened it, but lies elsewhere.
    if (target.matches('dialog, cr-dialog, cr-action-menu, cr-toast')) return undefined;
    if (target.matches(ROWS)) row ??= target;
  }
  return row?.hasAttribute('no-hover') ? undefined : row;
}

export function glide(card: HTMLElement, light: HTMLElement) {
  const hide = () => light.toggleAttribute('shown', false);

  card.addEventListener('mouseleave', hide);
  card.addEventListener('mouseover', event => {
    const row = rowAt(event, card);
    if (!row) {
      hide();
      return;
    }
    const at = row.getBoundingClientRect();
    const fresh = !light.hasAttribute('shown');
    light.toggleAttribute('placed', !fresh);
    light.style.height = at.height + 'px';
    light.style.translate = `0 ${at.top - card.getBoundingClientRect().top}px`;
    // Take the first place before anything can travel to it.
    if (fresh) void light.offsetHeight;
    light.toggleAttribute('shown', true);
  });
}
