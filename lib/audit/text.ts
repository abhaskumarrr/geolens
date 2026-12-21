const BLOCK_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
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
  'nav',
  'header',
  'footer',
  'aside',
  'blockquote',
  'pre',
]);

const SKIP_TAGS = 'script, style, noscript, template, svg';

export function countWords(doc: Document): number {
  if (!doc.body) {
    return 0;
  }

  const clone = doc.body.cloneNode(true) as HTMLElement;
  for (const el of clone.querySelectorAll(SKIP_TAGS)) {
    el.remove();
  }

  const parts: string[] = [];

  function walk(node: Node): void {
    if (node.nodeType === 3) {
      if (node.nodeValue) {
        parts.push(node.nodeValue);
      }
      return;
    }
    if (node.nodeType !== 1) {
      return;
    }
    const tag = (node as Element).tagName.toLowerCase();
    if (tag === 'br') {
      parts.push(' ');
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) {
      parts.push(' ');
    }
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      walk(child);
    }
    if (isBlock) {
      parts.push(' ');
    }
  }

  walk(clone);

  const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
  let count = 0;
  for (const segment of segmenter.segment(parts.join(''))) {
    if (segment.isWordLike) {
      count += 1;
    }
  }
  return count;
}
