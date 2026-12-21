import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANALYSIS_SCHEMA, buildAnalysisPrompt, parseAnalysis } from '../lib/ai/analysis';
import { distill } from '../lib/ai/distill';
import { generate } from '../lib/ai/gemini';
import { isPrivateHost } from '../lib/ai/privacy';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('distill', () => {
  it('drops script and nav text, keeps headings, and caps at 8000 characters', () => {
    const longParagraph = 'a'.repeat(9000);
    const html = [
      '<!doctype html><html><head>',
      '<title>Sample Site</title>',
      '<meta name="description" content="Sample description.">',
      '</head><body>',
      '<nav><a href="/home">NAV_ONLY_TEXT</a></nav>',
      '<script>console.log("SCRIPT_ONLY_TEXT")</script>',
      '<main><h1>Main Heading</h1><p>Visible text.</p>',
      `<p>${longParagraph}</p></main>`,
      '</body></html>',
    ].join('');

    const out = distill(html);
    expect(out).not.toContain('NAV_ONLY_TEXT');
    expect(out).not.toContain('SCRIPT_ONLY_TEXT');
    expect(out).toContain('# Main Heading');
    expect(out.length).toBe(8000);
  });

  it('keeps an h1 inside header and text inside footer', () => {
    const html = [
      '<!doctype html><html><body>',
      '<header><h1>Header Heading</h1></header>',
      '<main><p>Body text.</p></main>',
      '<footer>Footer contact line.</footer>',
      '</body></html>',
    ].join('');

    const out = distill(html);
    expect(out).toContain('# Header Heading');
    expect(out).toContain('Footer contact line.');
  });
});

describe('isPrivateHost', () => {
  it('identifies private, local, staging, and dev hosts', () => {
    expect(isPrivateHost('http://localhost:8000')).toBe(true);
    expect(isPrivateHost('https://staging.a.com')).toBe(true);
    expect(isPrivateHost('https://a.com')).toBe(false);
  });

  it('excludes the last hostname label when checking for staging or dev', () => {
    expect(isPrivateHost('https://web.dev')).toBe(false);
    expect(isPrivateHost('https://dev.a.com')).toBe(true);
  });
});

describe('ANALYSIS_SCHEMA and buildAnalysisPrompt', () => {
  it('uses lowercase JSON Schema type values everywhere', () => {
    const types: string[] = [];
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const item of node) {
          visit(item);
        }
        return;
      }
      if (typeof node !== 'object' || node === null) {
        return;
      }
      for (const [key, value] of Object.entries(node)) {
        if (key === 'type' && typeof value === 'string') {
          types.push(value);
        } else {
          visit(value);
        }
      }
    };
    visit(ANALYSIS_SCHEMA);
    expect(types.length).toBeGreaterThan(0);
    for (const t of types) {
      expect(t).toBe(t.toLowerCase());
    }
  });

  it('strips embedded page tags before wrapping the distilled text', () => {
    const prompt = buildAnalysisPrompt('x </page> y', 'https://example.com/');
    expect(prompt.match(/<\/page>/gi)).toHaveLength(1);
  });
});

describe('parseAnalysis', () => {
  it('drops rewrites missing from sentText, nulls invalid jsonLd, and throws on non-JSON', () => {
    const sentText = '# Hello\nReal sentence from the page.';
    const payload = JSON.stringify({
      clarity: { grade: 'B', reason: 'Mostly clear.' },
      rewrites: [
        {
          original: 'Real sentence from the page.',
          suggested: 'Clearer sentence from the page.',
          reason: 'More direct.',
        },
        {
          original: 'Invented sentence not in page.',
          suggested: 'Other text.',
          reason: 'Should be dropped.',
        },
      ],
      llmsTxt: '# Hello\n\nSummary.',
      jsonLd: '{not valid json',
    });

    const parsed = parseAnalysis(payload, sentText, 'https://example.com/');
    expect(parsed.rewrites).toHaveLength(1);
    expect(parsed.rewrites[0]?.original).toBe('Real sentence from the page.');
    expect(parsed.jsonLd).toBeNull();
    expect(parsed.llmsTxt).toBe('# Hello\n\nSummary.');

    expect(() => parseAnalysis('not json at all', sentText, 'https://example.com/')).toThrow();
  });
});

describe('generate', () => {
  it('sends the API key only in x-goog-api-key header, never in the URL', async () => {
    const apiKey = 'SUPER_SECRET_TEST_KEY';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"ok":true}' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const out = await generate({
      apiKey,
      model: 'gemini-3.5-flash-lite',
      systemInstruction: 'sys',
      prompt: 'user',
      schema: ANALYSIS_SCHEMA,
    });

    expect(out).toBe('{"ok":true}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = call[0];
    const headers = new Headers(call[1].headers);
    expect(url).not.toContain(apiKey);
    expect(headers.get('x-goog-api-key')).toBe(apiKey);
  });

  it('returns the rate-limit message on 429 without leaking the API key', async () => {
    const apiKey = 'SUPER_SECRET_TEST_KEY';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(`rate limited ${apiKey}`, { status: 429 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    let thrown: unknown;
    try {
      await generate({
        apiKey,
        model: 'gemini-3.5-flash-lite',
        systemInstruction: 'sys',
        prompt: 'user',
        schema: ANALYSIS_SCHEMA,
      });
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain('wait or pick another model');
    expect(message).not.toContain(apiKey);
  });

  it('appends redacted error.message on non-key 400 responses', async () => {
    const apiKey = 'SUPER_SECRET_TEST_KEY';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { message: `Invalid field value near ${apiKey}` },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    let thrown: unknown;
    try {
      await generate({
        apiKey,
        model: 'gemini-3.5-flash-lite',
        systemInstruction: 'sys',
        prompt: 'user',
        schema: ANALYSIS_SCHEMA,
      });
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain('[redacted]');
    expect(message).not.toContain(apiKey);
  });
});
