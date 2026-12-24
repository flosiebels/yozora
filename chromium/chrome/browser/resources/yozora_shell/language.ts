// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

// Yozora's own texts are written in English where they are used, and the page
// comes with the translations for the language of the browser. This does what
// chrome/browser/ui/yozora/wording.h does for the window, whose folder
// translations has them.

type Values = Record<string, string>;

const page = typeof document === 'undefined' ? null : document;
const texts: Record<string, string|Values> = JSON.parse(
    page?.querySelector<HTMLMetaElement>('meta[name=yozora-texts]')?.content || '{}');

/** The language of the texts, for dates and numbers. */
export const language = page?.documentElement.lang || 'en';

function fill(message: string, values: Values): string {
  return message.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
}

/** An English text in the language of the browser, with each {name} filled in. */
export function text(english: string, values: Values = {}): string {
  const translated = texts[english];
  return fill(typeof translated === 'string' ? translated : english, values);
}

/**
 * The same for a text with a {count} in it, which many languages have more than
 * two forms of. The translations find it by the English text for many.
 */
export function counted(count: number, one: string, many: string): string {
  const forms = texts[many];
  const form = typeof forms === 'object' ?
      forms[new Intl.PluralRules(language).select(count)] ?? forms['other'] : undefined;
  return fill(form ?? (count === 1 ? one : many),
              {count: new Intl.NumberFormat(language).format(count)});
}

/** 0.12 as "12%", the way it is written in the language. */
export function percent(part: number): string {
  return new Intl.NumberFormat(language, {style: 'percent'}).format(part);
}

/** Translates what tab.html has in English. */
export function localize(copy: ParentNode) {
  for (const el of copy.querySelectorAll('[data-text]')) {
    el.textContent = text(el.textContent.trim());
  }
  for (const name of ['aria-label', 'title']) {
    for (const el of copy.querySelectorAll(`[${name}]`)) {
      el.setAttribute(name, text(el.getAttribute(name)!));
    }
  }
}
