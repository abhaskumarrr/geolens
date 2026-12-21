import type { FetchedResource, PageCapture } from '../types';
import { checkRobots } from './robots';
import { countWords } from './text';
import type { AuditReport, BotKind, BotVerdict, Finding, Severity } from './types';

const BOTS: ReadonlyArray<{ bot: string; kind: BotKind }> = [
  { bot: 'OAI-SearchBot', kind: 'search' },
  { bot: 'Claude-SearchBot', kind: 'search' },
  { bot: 'PerplexityBot', kind: 'search' },
  { bot: 'Googlebot', kind: 'search' },
  { bot: 'Bingbot', kind: 'search' },
  { bot: 'ChatGPT-User', kind: 'user' },
  { bot: 'Claude-User', kind: 'user' },
  { bot: 'Perplexity-User', kind: 'user' },
  { bot: 'GPTBot', kind: 'training' },
  { bot: 'ClaudeBot', kind: 'training' },
  { bot: 'Google-Extended', kind: 'training' },
  { bot: 'CCBot', kind: 'training' },
  { bot: 'Applebot-Extended', kind: 'training' },
];

const SEVERITY_ORDER: Record<Severity, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  info: 3,
};

function sanitizeEvidence(items: string[]): string[] {
  return items
    .slice(0, 5)
    .map((item) => item.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 200));
}

function is2xx(status: number | null): boolean {
  return status !== null && status >= 200 && status < 300;
}

function is4xx(status: number | null): boolean {
  return status !== null && status >= 400 && status < 500;
}

function is5xx(status: number | null): boolean {
  return status !== null && status >= 500 && status < 600;
}

function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false;
  }
  return (contentType.split(';')[0] ?? '').trim().toLowerCase() === 'text/html';
}

function evaluateBots(robotsTxt: FetchedResource, path: string): {
  bots: BotVerdict[];
  robotsUnverified: boolean;
} {
  const status = robotsTxt.status;
  if (is2xx(status)) {
    const body = robotsTxt.body ?? '';
    return {
      bots: BOTS.map(({ bot, kind }) => {
        const res = checkRobots(body, bot, path);
        return {
          bot,
          kind,
          status: res.allowed ? 'allowed' : 'blocked',
          line: res.line,
          rule: res.rule,
        };
      }),
      robotsUnverified: false,
    };
  }
  if (is4xx(status) && status !== 429) {
    return {
      bots: BOTS.map(({ bot, kind }) => ({
        bot,
        kind,
        status: 'allowed',
        line: null,
        rule: null,
      })),
      robotsUnverified: false,
    };
  }
  if (status === 429 || is5xx(status)) {
    return {
      bots: BOTS.map(({ bot, kind }) => ({
        bot,
        kind,
        status: 'blocked',
        line: null,
        rule: null,
      })),
      robotsUnverified: false,
    };
  }
  return {
    bots: BOTS.map(({ bot, kind }) => ({
      bot,
      kind,
      status: 'unverified',
      line: null,
      rule: null,
    })),
    robotsUnverified: true,
  };
}

function findMetaNoindex(doc: Document): string[] {
  const hits: string[] = [];
  for (const meta of doc.querySelectorAll('meta[name]')) {
    const name = (meta.getAttribute('name') ?? '').trim().toLowerCase();
    if (name !== 'robots' && name !== 'googlebot') {
      continue;
    }
    const content = meta.getAttribute('content') ?? '';
    const tokens = content.split(',').map((token) => token.trim().toLowerCase());
    if (tokens.includes('noindex') || tokens.includes('none')) {
      hits.push(`meta[${name}]: ${content}`);
    }
  }
  return hits;
}

function hasHeaderNoindex(header: string | null): boolean {
  if (!header) {
    return false;
  }
  for (const rawPart of header.split(',')) {
    const part = rawPart.trim().toLowerCase();
    if (!part) {
      continue;
    }
    const colonIdx = part.indexOf(':');
    if (colonIdx === -1) {
      if (part === 'noindex' || part === 'none') {
        return true;
      }
      continue;
    }
    const prefix = part.slice(0, colonIdx).trim();
    const directive = part.slice(colonIdx + 1).trim();
    if (
      (prefix === 'googlebot' || prefix === 'bingbot') &&
      (directive === 'noindex' || directive === 'none')
    ) {
      return true;
    }
  }
  return false;
}

function collectWarnings(capture: PageCapture, renderedDoc: Document): string[] {
  const warnings: string[] = [];
  const hasPasswordInput = Array.from(renderedDoc.querySelectorAll('input')).some(
    (input) => (input.getAttribute('type') ?? '').trim().toLowerCase() === 'password',
  );
  if (hasPasswordInput) {
    warnings.push('Rendered page contains a password input and may be behind a login.');
  }
  if (capture.raw.truncated) {
    warnings.push('Raw HTML response was truncated at 2,000,000 characters.');
  }
  if (capture.renderedTruncated) {
    warnings.push('Rendered HTML snapshot was truncated at 2,000,000 characters.');
  }
  return warnings;
}

function formatBotEvidence(verdicts: BotVerdict[]): string[] {
  return sanitizeEvidence(
    verdicts.map((v) =>
      v.line !== null && v.rule !== null
        ? `${v.bot}: line ${v.line} ${v.rule}`
        : `${v.bot}: blocked by HTTP status`,
    ),
  );
}

export function auditCapture(capture: PageCapture): AuditReport {
  const parsedUrl = new URL(capture.url);
  const path = parsedUrl.pathname + parsedUrl.search;
  const parser = new DOMParser();
  const renderedDoc = parser.parseFromString(capture.renderedHtml, 'text/html');
  const renderedWords = countWords(renderedDoc);
  const { bots, robotsUnverified } = evaluateBots(capture.robotsTxt, path);
  const warnings = collectWarnings(capture, renderedDoc);
  const unverified: string[] = [];
  if (robotsUnverified) {
    unverified.push('robots.txt');
  }

  if (capture.raw.body === null) {
    return {
      score: null,
      categories: {
        access: { earned: 0, possible: 0 },
        content: { earned: 0, possible: 0 },
        structure: { earned: 0, possible: 0 },
      },
      findings: [
        {
          id: 'raw-unavailable',
          severity: 'P0',
          category: 'access',
          title: 'Raw HTML could not be fetched',
          detail:
            'The unrendered page response is unavailable, so crawlability and structure cannot be scored.',
          fix: 'Verify the page URL is reachable without browser cookies or cross-origin redirects.',
          evidence: sanitizeEvidence(capture.raw.error ? [capture.raw.error] : []),
        },
      ],
      bots,
      unverified,
      warnings,
      words: { raw: null, rendered: renderedWords },
    };
  }

  const rawDoc = parser.parseFromString(capture.raw.body, 'text/html');
  const rawWords = countWords(rawDoc);
  const findings: Finding[] = [];

  // --- Access (40 points; 20 if robots.txt is unverified) ---
  const rawOk = is2xx(capture.raw.status);
  let accessEarned = rawOk ? 10 : 0;
  let accessPossible = 10;

  if (!rawOk) {
    findings.push({
      id: 'raw-status',
      severity: 'P0',
      category: 'access',
      title: 'Raw HTML response returned a non-2xx status',
      detail: `The raw page fetch returned status ${capture.raw.status ?? 'unavailable'} instead of 2xx.`,
      fix: 'Ensure the page responds with HTTP 200 to unauthenticated requests.',
      evidence: sanitizeEvidence([
        `status: ${capture.raw.status ?? 'none'}`,
        capture.raw.finalUrl ?? capture.raw.url,
      ]),
    });
  }

  const noindexEvidence = [
    ...findMetaNoindex(rawDoc).map((item) => `raw ${item}`),
    ...findMetaNoindex(renderedDoc).map((item) => `rendered ${item}`),
  ];
  if (hasHeaderNoindex(capture.raw.xRobotsTag)) {
    noindexEvidence.push(`X-Robots-Tag: ${capture.raw.xRobotsTag}`);
  }
  const hasNoindex = noindexEvidence.length > 0;
  accessPossible += 10;
  if (!hasNoindex) {
    accessEarned += 10;
  } else {
    findings.push({
      id: 'noindex',
      severity: 'P0',
      category: 'access',
      title: 'Page blocks indexing with noindex or none',
      detail: 'A robots meta tag or X-Robots-Tag header prevents indexing on this page.',
      fix: 'Remove noindex and none directives from meta robots tags and X-Robots-Tag headers if the page should be indexed.',
      evidence: sanitizeEvidence(noindexEvidence),
    });
  }

  const searchBots = bots.filter((b) => b.kind === 'search');
  const blockedSearchBots = searchBots.filter((b) => b.status === 'blocked');
  const allSearchBlocked = searchBots.length > 0 && blockedSearchBots.length === searchBots.length;

  if (!robotsUnverified) {
    accessPossible += searchBots.length * 4;
    accessEarned += searchBots.filter((b) => b.status === 'allowed').length * 4;
  } else {
    findings.push({
      id: 'robots-unverified',
      severity: 'info',
      category: 'access',
      title: 'robots.txt could not be verified',
      detail: 'The robots.txt response status could not be checked, so bot access points were excluded from scoring.',
      fix: 'Check robots.txt manually from a server or terminal if it redirects cross-origin or blocks browser fetches.',
      evidence: sanitizeEvidence([
        `status: ${capture.robotsTxt.status ?? 'none'}`,
        ...(capture.robotsTxt.error ? [capture.robotsTxt.error] : []),
      ]),
    });
  }

  if (blockedSearchBots.length > 0) {
    findings.push({
      id: 'search-bots-blocked',
      severity: 'P0',
      category: 'access',
      title: `Search bots blocked: ${blockedSearchBots.map((b) => b.bot).join(', ')}`,
      detail: `${blockedSearchBots.length} of ${searchBots.length} search crawler bots are blocked for this URL.`,
      fix: 'Update robots.txt rules (or fix 429/5xx responses) so search crawlers can access the page.',
      evidence: formatBotEvidence(blockedSearchBots),
    });
  }

  if (is2xx(capture.robotsTxt.status) && isHtmlContentType(capture.robotsTxt.contentType)) {
    findings.push({
      id: 'robots-html',
      severity: 'P2',
      category: 'access',
      title: 'robots.txt returned as text/html',
      detail: 'The server returned an HTML response for /robots.txt instead of plain text.',
      fix: 'Serve /robots.txt with Content-Type: text/plain or return HTTP 404 when no file exists.',
      evidence: sanitizeEvidence([capture.robotsTxt.contentType ?? 'text/html']),
    });
  }

  const blockedTrainingBots = bots.filter((b) => b.kind === 'training' && b.status === 'blocked');
  if (blockedTrainingBots.length > 0) {
    findings.push({
      id: 'training-bots-blocked',
      severity: 'info',
      category: 'access',
      title: `Training bots blocked: ${blockedTrainingBots.map((b) => b.bot).join(', ')}`,
      detail: `${blockedTrainingBots.length} training crawlers are blocked. Blocking training bots is a policy choice, not a fault.`,
      fix: 'No change required unless you want this content available for AI model training.',
      evidence: formatBotEvidence(blockedTrainingBots),
    });
  }

  const blockedUserBots = bots.filter((b) => b.kind === 'user' && b.status === 'blocked');
  if (blockedUserBots.length > 0) {
    findings.push({
      id: 'user-bots-blocked',
      severity: 'info',
      category: 'access',
      title: `User-triggered bots blocked: ${blockedUserBots.map((b) => b.bot).join(', ')}`,
      detail: `${blockedUserBots.length} user-triggered fetchers are blocked by policy; note that user-triggered fetchers may ignore robots.txt.`,
      fix: 'No change required unless you want to document your policy clearly in robots.txt.',
      evidence: formatBotEvidence(blockedUserBots),
    });
  }

  // llms.txt (info only, never affects score)
  const llmsStatus = capture.llmsTxt.status;
  if (is2xx(llmsStatus)) {
    const llmsBody = (capture.llmsTxt.body ?? '').trimStart();
    const isValidLlms = !isHtmlContentType(capture.llmsTxt.contentType) && llmsBody.startsWith('#');
    if (isValidLlms) {
      findings.push({
        id: 'llms-txt-present',
        severity: 'info',
        category: 'access',
        title: 'llms.txt is present',
        detail: 'A non-HTML /llms.txt file starting with a Markdown heading was found.',
        fix: 'No action required. Keep llms.txt accurate as your site evolves.',
        evidence: sanitizeEvidence([llmsBody.split(/\r?\n/)[0] ?? '']),
      });
    } else {
      findings.push({
        id: 'llms-txt-absent',
        severity: 'info',
        category: 'access',
        title: 'llms.txt is absent or invalid',
        detail: 'The /llms.txt endpoint returned 2xx, but was HTML or did not start with a # heading.',
        fix: 'Optionally publish a plain-text Markdown /llms.txt file starting with an H1 heading (# Site Name).',
        evidence: sanitizeEvidence([
          `content-type: ${capture.llmsTxt.contentType ?? 'none'}`,
          llmsBody.slice(0, 120),
        ]),
      });
    }
  } else if (is4xx(llmsStatus)) {
    findings.push({
      id: 'llms-txt-absent',
      severity: 'info',
      category: 'access',
      title: 'llms.txt is absent',
      detail: `The /llms.txt endpoint returned HTTP ${llmsStatus}.`,
      fix: 'Optionally publish a plain-text Markdown /llms.txt file to summarize key site pages.',
      evidence: sanitizeEvidence([`status: ${llmsStatus}`]),
    });
  } else {
    unverified.push('llms.txt');
    findings.push({
      id: 'llms-txt-unverified',
      severity: 'info',
      category: 'access',
      title: 'llms.txt could not be verified',
      detail: 'The /llms.txt endpoint could not be verified from the browser.',
      fix: 'Check /llms.txt manually if needed.',
      evidence: sanitizeEvidence([
        `status: ${llmsStatus ?? 'none'}`,
        ...(capture.llmsTxt.error ? [capture.llmsTxt.error] : []),
      ]),
    });
  }

  // --- Content (35 points) ---
  let contentEarned = 0;
  const contentPossible = 35;

  if (renderedWords === 0 && rawWords === 0) {
    contentEarned = 0;
    findings.push({
      id: 'no-readable-text',
      severity: 'P1',
      category: 'content',
      title: 'No readable text found',
      detail: 'Both raw and rendered HTML contain 0 readable words.',
      fix: 'Add visible text content to the page body so crawlers can understand the page.',
      evidence: [],
    });
  } else if (renderedWords === 0 && rawWords > 0) {
    contentEarned = 35;
  } else {
    const ratio = Math.min(1, rawWords / renderedWords);
    contentEarned = ratio >= 0.9 ? 35 : Math.round(35 * ratio);
    const pct = Math.round(ratio * 100);

    const wordCount = (n: number): string => (n === 1 ? '1 word' : `${n} words`);

    if (ratio < 0.25) {
      findings.push({
        id: 'raw-content-low',
        severity: 'P0',
        category: 'content',
        title: `Most page content requires JavaScript (${pct}% in raw HTML)`,
        detail: `Raw HTML contains ${wordCount(rawWords)} compared to ${wordCount(renderedWords)} after rendering.`,
        fix: 'Server-render or pre-render core content so crawlers receive it without executing JavaScript.',
        evidence: [],
      });
    } else if (ratio < 0.9) {
      findings.push({
        id: 'raw-content-partial',
        severity: 'P1',
        category: 'content',
        title: `Some page content is missing from raw HTML (${pct}% in raw HTML)`,
        detail: `Raw HTML contains ${wordCount(rawWords)} compared to ${wordCount(renderedWords)} after rendering.`,
        fix: 'Move client-rendered content into server-side rendering or static HTML.',
        evidence: [],
      });
    }
  }

  // --- Structure (25 points, evaluated on RAW document) ---
  let structureEarned = 0;
  const structurePossible = 25;

  const titleText = rawDoc.title.trim();
  if (titleText.length > 0) {
    structureEarned += 4;
  } else {
    findings.push({
      id: 'missing-title',
      severity: 'P1',
      category: 'structure',
      title: 'Missing or empty title element',
      detail: 'The raw HTML document has no non-empty <title> element.',
      fix: 'Add a concise, descriptive <title> inside <head>.',
      evidence: [],
    });
  }

  const hasDescription = Array.from(rawDoc.querySelectorAll('meta[name]')).some(
    (meta) =>
      (meta.getAttribute('name') ?? '').trim().toLowerCase() === 'description' &&
      (meta.getAttribute('content') ?? '').trim().length > 0,
  );
  if (hasDescription) {
    structureEarned += 3;
  } else {
    findings.push({
      id: 'missing-description',
      severity: 'P2',
      category: 'structure',
      title: 'Missing or empty meta description',
      detail: 'The raw HTML document has no non-empty meta description tag.',
      fix: 'Add a <meta name="description" content="..."> summarizing the page.',
      evidence: [],
    });
  }

  const h1Elements = Array.from(rawDoc.querySelectorAll('h1'));
  if (h1Elements.length === 1) {
    structureEarned += 4;
  } else if (h1Elements.length === 0) {
    findings.push({
      id: 'missing-h1',
      severity: 'P1',
      category: 'structure',
      title: 'Missing h1 heading',
      detail: 'The raw HTML document contains 0 <h1> elements.',
      fix: 'Add a single <h1> element describing the main topic of the page.',
      evidence: [],
    });
  } else {
    findings.push({
      id: 'multiple-h1',
      severity: 'P2',
      category: 'structure',
      title: `Multiple h1 headings found (${h1Elements.length})`,
      detail: `The raw HTML document contains ${h1Elements.length} <h1> elements instead of exactly 1.`,
      fix: 'Use a single <h1> for the primary heading and demote secondary headings to <h2> or lower.',
      evidence: sanitizeEvidence(h1Elements.map((el) => (el.textContent ?? '').trim())),
    });
  }

  const headings = Array.from(rawDoc.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  const skippedHeadings: string[] = [];
  let prevLevel: number | null = null;
  for (const heading of headings) {
    const level = Number(heading.tagName[1]);
    if (prevLevel !== null && level > prevLevel + 1) {
      skippedHeadings.push(`h${prevLevel} -> h${level}: ${(heading.textContent ?? '').trim()}`);
    }
    prevLevel = level;
  }
  if (skippedHeadings.length === 0) {
    structureEarned += 3;
  } else {
    findings.push({
      id: 'skipped-heading-level',
      severity: 'P2',
      category: 'structure',
      title: 'Skipped heading level in raw HTML',
      detail: `Found ${skippedHeadings.length} heading level jump(s) skipping one or more levels.`,
      fix: 'Order headings sequentially (h1, h2, h3) without skipping levels.',
      evidence: sanitizeEvidence(skippedHeadings),
    });
  }

  if (rawDoc.querySelector('main, article') !== null) {
    structureEarned += 3;
  } else {
    findings.push({
      id: 'missing-main-landmark',
      severity: 'P2',
      category: 'structure',
      title: 'Missing main or article landmark',
      detail: 'The raw HTML document has neither a <main> nor an <article> element.',
      fix: 'Wrap the primary page content in a <main> or <article> element.',
      evidence: [],
    });
  }

  const htmlLang = (rawDoc.documentElement?.getAttribute('lang') ?? '').trim();
  if (htmlLang.length > 0) {
    structureEarned += 2;
  } else {
    findings.push({
      id: 'missing-html-lang',
      severity: 'P2',
      category: 'structure',
      title: 'Missing html lang attribute',
      detail: 'The root <html> element has no non-empty lang attribute.',
      fix: 'Set a valid language tag on <html>, such as <html lang="en">.',
      evidence: [],
    });
  }

  const canonicalLink = Array.from(rawDoc.querySelectorAll('link[rel]')).find(
    (link) =>
      (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/).includes('canonical') &&
      (link.getAttribute('href') ?? '').trim().length > 0,
  );
  if (!canonicalLink) {
    findings.push({
      id: 'missing-canonical',
      severity: 'P2',
      category: 'structure',
      title: 'Missing canonical link',
      detail: 'The raw HTML document has no <link rel="canonical"> with a non-empty href.',
      fix: 'Add a <link rel="canonical" href="..."> pointing to the preferred URL.',
      evidence: [],
    });
  } else {
    const canonicalHref = (canonicalLink.getAttribute('href') ?? '').trim();
    const servedComparable = `${parsedUrl.origin}${parsedUrl.pathname}`;
    let canonicalComparable: string | null = null;
    try {
      const resolved = new URL(canonicalHref, capture.url);
      canonicalComparable = `${resolved.origin}${resolved.pathname}`;
    } catch {
      canonicalComparable = null;
    }
    if (canonicalComparable === servedComparable) {
      structureEarned += 2;
    } else {
      findings.push({
        id: 'canonical-mismatch',
        severity: 'P2',
        category: 'structure',
        title: 'Canonical link points to a different address',
        detail: 'The canonical URL differs from the address this page is served from.',
        fix: 'Point the canonical at the served URL, or change the redirect so the canonical address serves the page. If the difference is intentional, leave this unselected.',
        evidence: sanitizeEvidence([canonicalComparable ?? canonicalHref, capture.url]),
      });
    }
  }

  const jsonLdScripts = Array.from(rawDoc.querySelectorAll('script[type]')).filter(
    (script) =>
      ((script.getAttribute('type') ?? '').split(';')[0] ?? '').trim().toLowerCase() ===
      'application/ld+json',
  );
  const jsonLdErrors: string[] = [];
  for (const script of jsonLdScripts) {
    try {
      JSON.parse(script.textContent ?? '');
    } catch (err) {
      jsonLdErrors.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (jsonLdScripts.length >= 1 && jsonLdErrors.length === 0) {
    structureEarned += 2;
  } else if (jsonLdScripts.length === 0) {
    findings.push({
      id: 'missing-json-ld',
      severity: 'P2',
      category: 'structure',
      title: 'Missing JSON-LD structured data',
      detail: 'The raw HTML document contains no <script type="application/ld+json"> block.',
      fix: 'Add valid JSON-LD structured data describing the page entity.',
      evidence: [],
    });
  } else {
    findings.push({
      id: 'invalid-json-ld',
      severity: 'P2',
      category: 'structure',
      title: `Invalid JSON-LD structured data (${jsonLdErrors.length} error(s))`,
      detail: `${jsonLdErrors.length} of ${jsonLdScripts.length} JSON-LD scripts failed JSON parsing.`,
      fix: 'Fix syntax errors so every JSON-LD script contains valid JSON.',
      evidence: sanitizeEvidence(jsonLdErrors),
    });
  }

  const imgsWithoutAlt = Array.from(rawDoc.querySelectorAll('img')).filter(
    (img) => !img.hasAttribute('alt'),
  );
  if (imgsWithoutAlt.length === 0) {
    structureEarned += 1;
  } else {
    findings.push({
      id: 'img-missing-alt',
      severity: 'P2',
      category: 'structure',
      title: `Images missing alt attribute (${imgsWithoutAlt.length})`,
      detail: `${imgsWithoutAlt.length} <img> element(s) in raw HTML do not have an alt attribute.`,
      fix: 'Add descriptive alt text to informative images, or alt="" to decorative images.',
      evidence: sanitizeEvidence(
        imgsWithoutAlt.map((img) => img.getAttribute('src') ?? '<img>'),
      ),
    });
  }

  const unnamedLinks = Array.from(rawDoc.querySelectorAll('a[href]')).filter((link) => {
    const hasText = (link.textContent ?? '').trim().length > 0;
    const hasAriaLabel = (link.getAttribute('aria-label') ?? '').trim().length > 0;
    const hasAltImg = Array.from(link.querySelectorAll('img')).some(
      (img) => (img.getAttribute('alt') ?? '').trim().length > 0,
    );
    return !hasText && !hasAriaLabel && !hasAltImg;
  });
  if (unnamedLinks.length === 0) {
    structureEarned += 1;
  } else {
    findings.push({
      id: 'link-missing-name',
      severity: 'P2',
      category: 'structure',
      title: `Links missing accessible name (${unnamedLinks.length})`,
      detail: `${unnamedLinks.length} link(s) in raw HTML lack text, aria-label, or an image with non-empty alt.`,
      fix: 'Add visible link text, an aria-label, or an img with descriptive alt text inside every link.',
      evidence: sanitizeEvidence(unnamedLinks.map((link) => link.getAttribute('href') ?? '')),
    });
  }

  const totalEarned = accessEarned + contentEarned + structureEarned;
  const totalPossible = accessPossible + contentPossible + structurePossible;
  let score = Math.round((100 * totalEarned) / totalPossible);
  if (renderedWords > 0 && rawWords / renderedWords < 0.25) {
    score = Math.min(score, 50);
  }
  if (!rawOk || hasNoindex || allSearchBlocked) {
    score = Math.min(score, 30);
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  return {
    score,
    categories: {
      access: { earned: accessEarned, possible: accessPossible },
      content: { earned: contentEarned, possible: contentPossible },
      structure: { earned: structureEarned, possible: structurePossible },
    },
    findings,
    bots,
    unverified,
    warnings,
    words: { raw: rawWords, rendered: renderedWords },
  };
}
