/**
 * Reader view: an article without what surrounds it.
 *
 * It happens in the page itself. The article is found by Mozilla's
 * Readability (the code behind Firefox's reader view), and the page's own
 * document is replaced by it, set in one column. Nothing leaves the page's
 * sandbox and no other page is involved, so the article can be no more
 * dangerous here than it was where it stood. Leaving the view reloads the page.
 *
 * These are the scripts the browser runs in the page; `library` is the source of
 * Readability, or of its "is this an article?" check.
 */

/** Marks a document that is showing its reader view. */
const MARK = 'yozoraReader';

/** The look of the view. Applied as a constructed sheet, which no page's own policy forbids. */
const STYLE = `
  :root { color-scheme: light dark; }
  html { background: light-dark(#fbfaf7, #1b1b1d); }
  body {
    margin: 0 auto; padding: 56px 28px 120px; max-width: 68ch;
    color: light-dark(#26241f, #e6e4df);
    font: 19px/1.62 Charter, 'Iowan Old Style', Georgia, serif;
  }
  h1 { margin: 0 0 12px; font-size: 1.9em; line-height: 1.18; letter-spacing: -0.01em; }
  h2, h3, h4 { margin: 1.8em 0 0.5em; line-height: 1.25; }
  .yozora-reader-byline { margin: 0 0 2.2em; color: light-dark(#6f6b62, #a09c93); font: 15px/1.4 system-ui, sans-serif; }
  p, ul, ol, blockquote, pre, figure, table { margin: 0 0 1.15em; }
  a { color: light-dark(#3a4fc4, #9aa8ff); }
  img, video, svg, iframe { max-width: 100%; height: auto; }
  figure { margin-left: 0; margin-right: 0; }
  figcaption { color: light-dark(#6f6b62, #a09c93); font: 14px/1.45 system-ui, sans-serif; }
  blockquote { margin-left: 0; padding-left: 1em; border-left: 3px solid light-dark(#d9d5cc, #44423d); }
  pre, code { font: 15px/1.5 ui-monospace, Menlo, monospace; }
  pre { padding: 14px 16px; overflow-x: auto; border-radius: 8px; background: light-dark(#f0ede6, #262628); }
  table { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; font-size: 0.85em; }
  td, th { padding: 6px 10px; border: 1px solid light-dark(#d9d5cc, #44423d); }
  body { overflow-wrap: break-word; }
  hr { border: 0; border-top: 1px solid light-dark(#d9d5cc, #44423d); margin: 2em 0; }
`;

/**
 * Whether the page looks like an article, by Readability's own quick check.
 * Evaluates to `true` or `false`; also `true` for a page already in the view,
 * which must stay able to leave it.
 */
export function readableScript(library: string): string {
  return `(() => {
    if (document.documentElement.dataset.${MARK}) return true;
    ${library}
    try { return isProbablyReaderable(document) === true; } catch { return false; }
  })()`;
}

/**
 * Enters the view, or leaves it. Evaluates to `entered`, to `left` (the page
 * is reloading), or to `none` when the page has no article to show.
 */
export function readerScript(library: string): string {
  return `(() => {
    if (document.documentElement.dataset.${MARK}) {
      location.reload();
      return 'left';
    }
    ${library}
    let article = null;
    try {
      // On a copy: finding the article takes the document apart.
      article = new Readability(document.cloneNode(true)).parse();
    } catch {}
    if (!article || !article.content || (article.textContent || '').trim().length < 200) return 'none';

    // The article's markup is parsed apart from the page, then moved in: no
    // script in it runs, and no page's rule against writing HTML is in the way.
    const parsed = new DOMParser().parseFromString(article.content, 'text/html');
    for (const unwanted of parsed.querySelectorAll('script, style, link, form, input, button, object, embed')) {
      unwanted.remove();
    }
    const heading = document.createElement('h1');
    heading.textContent = article.title || document.title;
    const byline = document.createElement('p');
    byline.className = 'yozora-reader-byline';
    byline.textContent = [article.byline, article.siteName].filter(Boolean).join(' · ');
    const title = document.createElement('title');
    title.textContent = article.title || document.title;

    document.documentElement.dataset.${MARK} = '1';
    document.documentElement.removeAttribute('style');
    document.documentElement.removeAttribute('class');
    document.head.replaceChildren(title);
    const body = document.createElement('body');
    body.append(heading, ...(byline.textContent ? [byline] : []), ...parsed.body.childNodes);
    document.body.replaceWith(body);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(STYLE)});
    document.adoptedStyleSheets = [sheet];
    window.scrollTo(0, 0);
    return 'entered';
  })()`;
}
