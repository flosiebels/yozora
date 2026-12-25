// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

export function element<K extends keyof HTMLElementTagNameMap>(
    tag: K, style = '', content = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (content) el.textContent = content;
  if (style) el.className = style;
  return el;
}

export function button(style: string, run: () => void, content = ''): HTMLButtonElement {
  const el = element('button', style, content);
  el.type = 'button';
  el.onclick = run;
  return el;
}

/**
 * Makes `children` the only children of `parent`, in this order. Elements that
 * are already in place are not touched, so they keep focus and hover state.
 */
export function place(parent: Element, children: readonly Element[]) {
  const wanted = new Set(children);
  for (const el of [...parent.children]) {
    if (!wanted.has(el)) el.remove();
  }
  children.forEach((el, i) => {
    const there = parent.children[i];
    if (there !== el) parent.insertBefore(el, there ?? null);
  });
}

/**
 * Returns a cache of elements by id. An element is reused until `look`, which
 * stands for everything visible in it, changes.
 */
export function keeper() {
  const kept = new Map<string, {look: string, el: HTMLElement}>();
  return (id: string, look: string, make: () => HTMLElement): HTMLElement => {
    let entry = kept.get(id);
    if (entry?.look !== look) kept.set(id, entry = {look, el: make()});
    return entry.el;
  };
}
