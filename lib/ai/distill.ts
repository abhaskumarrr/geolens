const REMOVE_SELECTOR =
  'script, style, noscript, template, svg, nav, aside, input, textarea, select, button';

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'header',
  'footer',
  'li',
  'ul',
  'ol',
  'table',
  'tr',
  'td',
  'th',
  'section',
  'article',
  'main',
  'blockquote',
  'pre',
  'dd',
  'dt',
  'dl',
  'figcaption',
  'figure',
]);

const MAX_DISTILLED_CHARS = 8_000;

export function distill(rawHtml: string): string {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  const lines: string[] = [];

  const title = doc.title.trim();
  if (title.length > 0) {
    lines.push(`Title: ${title}`);
  }

  const metaDescription =
    Array.from(doc.querySelectorAll('meta[name]'))
      .find((meta) => (meta.getAttribute('name') ?? '').trim().toLowerCase() === 'description')
      ?.getAttribute('content')
      ?.trim() ?? '';
  if (metaDescription.length > 0) {
    lines.push(`Description: ${metaDescription}`);
  }

  if (doc.body) {
    for (const el of doc.body.querySelectorAll(REMOVE_SELECTOR)) {
      el.remove();
    }

    let current = '';

    const flush = (): void => {
      const normalized = current.replace(/\s+/g, ' ').trim();
      if (normalized.length > 0) {
        lines.push(normalized);
      }
      current = '';
    };

    const walk = (node: Node): void => {
      if (node.nodeType === 3) {
        current += node.nodeValue ?? '';
        return;
      }
      if (node.nodeType !== 1) {
        return;
      }
      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === 'br') {
        flush();
        return;
      }
      const headingMatch = /^h([1-6])$/.exec(tag);
      if (headingMatch) {
        flush();
        const level = Number(headingMatch[1]);
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text.length > 0) {
          lines.push(`${'#'.repeat(level)} ${text}`);
        }
        return;
      }
      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock) {
        flush();
      }
      for (let child = el.firstChild; child !== null; child = child.nextSibling) {
        walk(child);
      }
      if (isBlock) {
        flush();
      }
    };

    walk(doc.body);
    flush();
  }

  return lines.join('\n').slice(0, MAX_DISTILLED_CHARS);
}
