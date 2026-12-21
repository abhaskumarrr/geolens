import { describe, expect, it } from 'vitest';
import { auditCapture } from '../lib/audit/engine';
import type { FetchedResource, PageCapture } from '../lib/types';

function page(n: number, headExtra = ''): string {
  const rest = n > 1 ? Array.from({ length: n - 1 }, () => 'word').join(' ') : '';
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<title>Test Page</title>',
    '<meta name="description" content="A complete test page.">',
    '<link rel="canonical" href="https://example.com/">',
    '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script>',
    headExtra,
    '</head>',
    `<body><main><h1>word</h1><p>${rest}</p></main></body>`,
    '</html>',
  ].join('');
}

function resource(overrides: Partial<FetchedResource> = {}): FetchedResource {
  return {
    url: 'https://example.com/',
    finalUrl: 'https://example.com/',
    status: 200,
    contentType: 'text/plain',
    xRobotsTag: null,
    body: '',
    truncated: false,
    redirectBlocked: false,
    error: null,
    ...overrides,
  };
}

function makeCapture(overrides: Partial<PageCapture> = {}): PageCapture {
  const html = page(100);
  return {
    url: 'https://example.com/',
    capturedAt: '2026-12-21T00:00:00.000Z',
    renderedHtml: html,
    renderedTruncated: false,
    raw: resource({
      url: 'https://example.com/',
      finalUrl: 'https://example.com/',
      contentType: 'text/html; charset=utf-8',
      body: html,
    }),
    robotsTxt: resource({
      url: 'https://example.com/robots.txt',
      finalUrl: 'https://example.com/robots.txt',
      contentType: 'text/plain',
      body: 'User-agent: *\nAllow: /',
    }),
    llmsTxt: resource({
      url: 'https://example.com/llms.txt',
      finalUrl: 'https://example.com/llms.txt',
      status: 404,
      body: '',
    }),
    ...overrides,
  };
}

describe('auditCapture', () => {
  it('scores default valid capture as 100', () => {
    const report = auditCapture(makeCapture());
    expect(report.score).toBe(100);
  });

  it('caps score at 30 when Disallow: / blocks all search bots', () => {
    const report = auditCapture(
      makeCapture({
        robotsTxt: resource({
          url: 'https://example.com/robots.txt',
          body: 'User-agent: *\nDisallow: /',
        }),
      }),
    );
    expect(report.score).toBe(30);
  });

  it('keeps score at 100 when only GPTBot is disallowed', () => {
    const report = auditCapture(
      makeCapture({
        robotsTxt: resource({
          url: 'https://example.com/robots.txt',
          body: 'User-agent: GPTBot\nDisallow: /',
        }),
      }),
    );
    expect(report.score).toBe(100);
  });

  it('deducts 4 points when only OAI-SearchBot is disallowed', () => {
    const report = auditCapture(
      makeCapture({
        robotsTxt: resource({
          url: 'https://example.com/robots.txt',
          body: 'User-agent: OAI-SearchBot\nDisallow: /',
        }),
      }),
    );
    expect(report.score).toBe(96);
  });

  it('excludes bot points and marks robots.txt unverified when status is null and redirectBlocked is true', () => {
    const report = auditCapture(
      makeCapture({
        robotsTxt: resource({
          url: 'https://example.com/robots.txt',
          finalUrl: null,
          status: null,
          contentType: null,
          body: null,
          redirectBlocked: true,
          error: 'Failed to fetch',
        }),
      }),
    );
    expect(report.score).toBe(100);
    expect(report.unverified).toContain('robots.txt');
  });

  it('caps score at 50 for raw 20 vs rendered 100 with a P0 finding', () => {
    const rawHtml = page(20);
    const renderedHtml = page(100);
    const report = auditCapture(
      makeCapture({
        renderedHtml,
        raw: resource({
          contentType: 'text/html',
          body: rawHtml,
        }),
      }),
    );
    expect(report.score).toBe(50);
    expect(report.findings.some((f) => f.severity === 'P0')).toBe(true);
  });

  it('caps score at 30 when meta robots contains noindex', () => {
    const html = page(100, '<meta name="robots" content="noindex, follow">');
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({
          contentType: 'text/html',
          body: html,
        }),
      }),
    );
    expect(report.score).toBe(30);
  });

  it('does not treat X-Robots-Tag max-image-preview:none as noindex', () => {
    const html = page(100);
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({
          contentType: 'text/html',
          xRobotsTag: 'max-image-preview:none',
          body: html,
        }),
      }),
    );
    expect(report.score).toBe(100);
  });

  it('returns score null when raw.body is null', () => {
    const report = auditCapture(
      makeCapture({
        raw: resource({
          finalUrl: null,
          status: null,
          contentType: null,
          body: null,
          error: 'Failed to fetch',
        }),
      }),
    );
    expect(report.score).toBeNull();
  });

  it('caps score at 30 when raw status is 403', () => {
    const html = page(100);
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({
          status: 403,
          contentType: 'text/html',
          body: html,
        }),
      }),
    );
    expect(report.score).toBe(30);
  });

  it('caps score at 30 when raw status is 404', () => {
    const html = page(100);
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({
          status: 404,
          contentType: 'text/html',
          body: html,
        }),
      }),
    );
    expect(report.score).toBe(30);
  });

  it('scores raw 50 vs rendered 100 as 83', () => {
    const rawHtml = page(50);
    const renderedHtml = page(100);
    const report = auditCapture(
      makeCapture({
        renderedHtml,
        raw: resource({
          contentType: 'text/html',
          body: rawHtml,
        }),
      }),
    );
    expect(report.score).toBe(83);
  });

  it('ignores SVG title elements when checking document title', () => {
    const html = page(100)
      .replace('<title>Test Page</title>', '')
      .replace('</main>', '<svg><title>icon</title></svg></main>');
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({
          contentType: 'text/html',
          body: html,
        }),
      }),
    );
    expect(report.score).toBe(96);
    expect(report.findings.some((f) => f.id === 'missing-title')).toBe(true);
  });

  it('flags canonical mismatch for different host', () => {
    const html = page(100).replace(
      '<link rel="canonical" href="https://example.com/">',
      '<link rel="canonical" href="https://www.example.com/">',
    );
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({ contentType: 'text/html', body: html }),
      }),
    );
    expect(report.score).toBe(98);
    expect(report.findings.some((f) => f.id === 'canonical-mismatch')).toBe(true);
  });

  it('accepts relative root canonical matching served URL', () => {
    const html = page(100).replace(
      '<link rel="canonical" href="https://example.com/">',
      '<link rel="canonical" href="/">',
    );
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({ contentType: 'text/html', body: html }),
      }),
    );
    expect(report.score).toBe(100);
  });

  it('accepts bare origin canonical without trailing slash', () => {
    const html = page(100).replace(
      '<link rel="canonical" href="https://example.com/">',
      '<link rel="canonical" href="https://example.com">',
    );
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({ contentType: 'text/html', body: html }),
      }),
    );
    expect(report.score).toBe(100);
  });

  it('flags canonical mismatch for different pathname', () => {
    const html = page(100).replace(
      '<link rel="canonical" href="https://example.com/">',
      '<link rel="canonical" href="https://example.com/other">',
    );
    const report = auditCapture(
      makeCapture({
        renderedHtml: html,
        raw: resource({ contentType: 'text/html', body: html }),
      }),
    );
    expect(report.findings.some((f) => f.id === 'canonical-mismatch')).toBe(true);
  });
});
