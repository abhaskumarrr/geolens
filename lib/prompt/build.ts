import type { AuditReport, Finding, Severity } from '../audit/types';

export type Framework = 'auto' | 'nextjs' | 'astro' | 'wordpress' | 'static';

const FIXABLE_ORDER: Record<Severity, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  info: 3,
};

const FRAMEWORK_INSTRUCTIONS: Record<Framework, string> = {
  auto: 'Framework: Auto-detect it from the repository.',
  nextjs:
    'Framework: Next.js — use the metadata export / generateMetadata (App Router) or next/head (Pages Router); render core content on the server.',
  astro: 'Framework: Astro — edit the layout head; avoid client:only for core content.',
  wordpress: 'Framework: WordPress — use a child theme or SEO plugin; never edit WordPress core.',
  static:
    'Framework: Static HTML — edit the HTML files; pre-render any content that JavaScript injects.',
};

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function verifySnippet(findingId: string, quotedUrl: string, quotedOrigin: string): string | null {
  switch (findingId) {
    case 'raw-status':
      return `curl -sL -o /dev/null -w '%{http_code}\\n' ${quotedUrl} # expect 200`;
    case 'noindex':
      return [
        `curl -sIL ${quotedUrl} | grep -i '^x-robots-tag'`,
        `curl -sL ${quotedUrl} | grep -ioE '<meta[^>]*(robots|googlebot)[^>]*>'`,
        '# expect no noindex or none',
      ].join('\n');
    case 'search-bots-blocked':
      return `curl -sL ${quotedOrigin}/robots.txt # expect the listed bots are not disallowed for this path`;
    case 'robots-html':
      return `curl -sIL ${quotedOrigin}/robots.txt | grep -i '^content-type'`;
    case 'raw-content-low':
    case 'raw-content-partial':
    case 'no-readable-text':
      return `curl -sL ${quotedUrl} # expect headings and body text in the output; then rescan with GeoLens`;
    case 'missing-title':
      return `curl -sL ${quotedUrl} | grep -io '<title[^>]*>[^<]*'`;
    case 'missing-description':
      return `curl -sL ${quotedUrl} | grep -ioE '<meta[^>]*description[^>]*>'`;
    case 'missing-h1':
    case 'multiple-h1':
      return `curl -sL ${quotedUrl} | grep -ioE '<h1([[:space:]>]|$)' | wc -l # expect 1`;
    case 'skipped-heading-level':
      return `curl -sL ${quotedUrl} | grep -ioE '<h[1-6][^>]*>'`;
    case 'missing-main-landmark':
      return `curl -sL ${quotedUrl} | grep -ioE '<(main|article)([[:space:]>]|$)'`;
    case 'missing-html-lang':
      return `curl -sL ${quotedUrl} | grep -io '<html[^>]*>'`;
    case 'missing-canonical':
    case 'canonical-mismatch':
      return `curl -sL ${quotedUrl} | grep -ioE '<link[^>]*canonical[^>]*>'`;
    case 'missing-json-ld':
    case 'invalid-json-ld':
      return `curl -sL ${quotedUrl} | grep -io 'application/ld+json'`;
    case 'img-missing-alt':
      return `curl -sL ${quotedUrl} | grep -ioE '<img[^>]*>'`;
    case 'link-missing-name':
      return null;
    default:
      return null;
  }
}

export function fixableFindings(report: AuditReport): Finding[] {
  const candidates = report.findings.filter(
    (f) => f.severity !== 'info' && f.id !== 'raw-unavailable',
  );
  const rawStatus = candidates.find((f) => f.id === 'raw-status');
  if (rawStatus) {
    return [rawStatus];
  }
  return [...candidates].sort((a, b) => FIXABLE_ORDER[a.severity] - FIXABLE_ORDER[b.severity]);
}

export function buildFixPrompt(args: {
  pageUrl: string;
  report: AuditReport;
  selectedIds: ReadonlySet<string>;
  framework: Framework;
}): string {
  const { pageUrl, report, selectedIds, framework } = args;
  const selected = fixableFindings(report).filter((f) => selectedIds.has(f.id));
  if (selected.length === 0) {
    return '';
  }

  const parsed = new URL(pageUrl);
  const safeUrl = `${parsed.origin}${parsed.pathname}`;
  const quotedUrl = shellQuote(safeUrl);
  const quotedOrigin = shellQuote(parsed.origin);
  const scoreText = report.score === null ? 'not available' : String(report.score);

  const lines: string[] = [
    '# Fix AI crawlability issues',
    '',
    `URL: ${safeUrl}`,
    `Score: ${scoreText}`,
    '',
    '## Instructions',
    '- Inspect the repository and identify the framework first.',
    '- Fix only the listed issues.',
    '- Do not make unrelated refactors.',
    '- Never invent facts for descriptions or JSON-LD (use what the repo states, otherwise ask).',
    '- List changed files at the end.',
    '',
    FRAMEWORK_INSTRUCTIONS[framework],
    '',
    '## Issues to fix',
  ];

  selected.forEach((finding, idx) => {
    lines.push(`${idx + 1}. [${finding.severity}] ${finding.title}`);
    lines.push(`   ${finding.detail}`);
    lines.push(`   Fix: ${finding.fix}`);
    if (finding.id === 'search-bots-blocked') {
      const blockedSearch = report.bots.filter(
        (b) => b.kind === 'search' && b.status === 'blocked',
      );
      for (const bot of blockedSearch) {
        const linePart = bot.line !== null ? ` (robots.txt line ${bot.line})` : '';
        lines.push(`   - ${bot.bot}${linePart}`);
      }
    }
  });

  lines.push('', '## Verify after deploying');

  for (const finding of selected) {
    lines.push('', `### ${finding.title}`);
    if (finding.id === 'link-missing-name') {
      lines.push('Rescan with GeoLens');
      continue;
    }
    const cmd = verifySnippet(finding.id, quotedUrl, quotedOrigin);
    if (cmd) {
      lines.push('```bash', cmd, '```');
    } else {
      lines.push('Rescan with GeoLens');
    }
  }

  return lines.join('\n');
}
