import type { FetchedResource, PageCapture } from './types';

export async function collectPage(): Promise<PageCapture | null> {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') {
    return null;
  }

  const MAX_CHARS = 2_000_000;
  const TIMEOUT_MS = 8_000;

  function truncate(value: string): { text: string; truncated: boolean } {
    if (value.length > MAX_CHARS) {
      return { text: value.slice(0, MAX_CHARS), truncated: true };
    }
    return { text: value, truncated: false };
  }

  async function fetchResource(url: string): Promise<FetchedResource> {
    try {
      const response = await fetch(url, {
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const rawBody = await response.text();
      const { text, truncated } = truncate(rawBody);
      return {
        url,
        finalUrl: response.url || null,
        status: response.status,
        contentType: response.headers.get('content-type'),
        xRobotsTag: response.headers.get('x-robots-tag'),
        body: text,
        truncated,
        redirectBlocked: false,
        error: null,
      };
    } catch (err) {
      let redirectBlocked = false;
      if (!(err instanceof Error && err.name === 'TimeoutError')) {
        try {
          const probe = await fetch(url, {
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'manual',
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          redirectBlocked = probe.type === 'opaqueredirect';
        } catch {
          redirectBlocked = false;
        }
      }
      return {
        url,
        finalUrl: null,
        status: null,
        contentType: null,
        xRobotsTag: null,
        body: null,
        truncated: false,
        redirectBlocked,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const rendered = truncate(document.documentElement.outerHTML);
  const rawUrl = new URL(location.href);
  rawUrl.hash = '';
  const robotsUrl = new URL('/robots.txt', location.origin).href;
  const llmsUrl = new URL('/llms.txt', location.origin).href;

  const [raw, robotsTxt, llmsTxt] = await Promise.all([
    fetchResource(rawUrl.href),
    fetchResource(robotsUrl),
    fetchResource(llmsUrl),
  ]);

  return {
    url: location.href,
    capturedAt: new Date().toISOString(),
    renderedHtml: rendered.text,
    renderedTruncated: rendered.truncated,
    raw,
    robotsTxt,
    llmsTxt,
  };
}
