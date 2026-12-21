# GeoLens

GeoLens is a Manifest V3 Chrome extension that audits how readable the current web page is to AI crawlers and generates a focused fix prompt you can paste into a coding agent. Everything runs client-side in your browser with no backend server.

## What it does

- Captures the current `http:` or `https:` page's rendered DOM, unrendered raw HTML (fetched without cookies), `/robots.txt`, and `/llms.txt`.
- Evaluates RFC 9309 `robots.txt` rules for search bots (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `Googlebot`, `Bingbot`), user-triggered fetchers (`ChatGPT-User`, `Claude-User`, `Perplexity-User`), and training crawlers (`GPTBot`, `ClaudeBot`, `Google-Extended`, `CCBot`, `Applebot-Extended`).
- Compares raw vs. rendered visible word counts and checks core HTML structure on the raw document (including canonical URL matching).
- Produces a prioritized list of findings (`P0`, `P1`, `P2`, `info`), warnings (such as password inputs or truncated responses), and unverified items.
- Builds a copyable Markdown fix prompt containing only selected fixable findings, framework guidance, and shell-quoted verification commands — never page text, `robots.txt` rule text, headers, or query/hash tokens.
- Optionally sends distilled raw page text to Google's Gemini API using your own API key to review clarity and draft `llms.txt` and JSON-LD snippets.

## Install from source

Requires Node.js 22.12 or higher.

```bash
npm install
npm run icons
npm run build
```

Then load the extension in Chrome:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `.output/chrome-mv3`.

## How to use

1. Open the page you want to audit (`http:` or `https:`).
2. Click the GeoLens toolbar icon to grant temporary access to that tab and open the side panel.
3. Click **Capture page**.
4. Review the score card, category totals, warnings, unverified items, and findings.
5. Select or unselect fixable findings, choose a framework (`Auto-detect`, `Next.js`, `Astro`, `WordPress`, or `Static HTML`), and click **Copy prompt**.
6. Expand **Debug details** to inspect captured URLs, timing, word counts, HTTP status details, and any blocked-redirect `curl` command.

## Scoring

Total score is `Math.round(100 * totalEarned / totalPossible)`. If raw HTML cannot be fetched, the score is `not available`.

### Access (40 points; 20 if `robots.txt` is unverified)

- Raw HTML HTTP 2xx status: **10**
- No `noindex` or `none` directive (`meta[name=robots]` or `meta[name=googlebot]` in raw or rendered HTML, or bare / `googlebot:` / `bingbot:` `X-Robots-Tag` header): **10**
- Search bots allowed (**4** each, **20** total): `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `Googlebot`, `Bingbot`
  - If `robots.txt` is unverified (for example, status is `null` or blocked by a cross-origin redirect), those 20 points are removed from both earned and possible totals.
  - Blocking training or user-triggered bots is reported as `info` and does not reduce the score.
  - `llms.txt` is informational only and does not affect the score.
  - `robots.txt` returned as `text/html` is a `P2` finding and does not deduct points.

### Content (35 points)

- Word counts are computed with `Intl.Segmenter` after removing `script`, `style`, `noscript`, `template`, and `svg`.
- If both raw and rendered counts are `0`: **0**
- If rendered count is `0` and raw count is `> 0`: **35**
- Otherwise `r = Math.min(1, rawWords / renderedWords)`:
  - `r >= 0.9`: **35**
  - `r < 0.9`: `Math.round(35 * r)`

### Structure (25 points, evaluated on raw HTML)

- Non-empty `<title>` (`document.title`, ignoring SVG `<title>`): **4**
- Non-empty `<meta name="description">`: **3**
- Exactly one `<h1>`: **4**
- No skipped heading levels (for example, `h1` directly to `h3`): **3**
- `<main>` or `<article>` landmark: **3**
- Non-empty `<html lang="...">`: **2**
- `<link rel="canonical">` resolving to the served `origin + pathname` (query and hash ignored): **2**
- At least one `<script type="application/ld+json">` and all parse as JSON: **2**
- Every `<img>` has an `alt` attribute (empty `alt=""` is allowed): **1**
- Every `<a href>` has text, `aria-label`, or an `<img>` with non-empty `alt`: **1**

### Score caps

- **50**: applied when `renderedWords > 0` and `rawWords / renderedWords < 0.25`.
- **30**: applied when raw status is not 2xx, `noindex` / `none` is detected, or all 5 search bots are blocked. When both caps apply, 30 wins.

## Optional Gemini setup

1. Create an API key in Google AI Studio: https://aistudio.google.com/apikey
2. In the GeoLens side panel, expand **AI analysis (optional)**, paste the key, and click **Save**.
3. The key and selected Flash model are stored in `browser.storage.local` (not encrypted by the extension). Click **Remove** at any time to delete them.
4. Clicking **Analyze with AI** does not send anything yet. Review the exact distilled text, model name, free-tier notice, and any private-host warning, then click **Send** to call Gemini.
5. Analysis is disabled when raw HTML is missing, non-2xx, or contains fewer than 30 words. Output is always labeled as a draft and never alters the score or fix prompt.

## Permissions

- `activeTab`: access the active tab only after you click the GeoLens toolbar icon.
- `scripting`: inject the self-contained page capture function into the active tab when you click **Capture page**.
- `sidePanel`: display the GeoLens interface in Chrome's side panel.
- `storage`: save your optional Gemini API key and model selection locally in the browser (restricted to trusted extension contexts).
- `host_permissions` (`https://generativelanguage.googleapis.com/*`): allow optional requests to Google's Gemini API when you save a key and run model listing or AI analysis.

## Limitations

- Audits the current page only; it does not crawl an entire site.
- Cannot detect firewall, WAF, or IP-level blocking of AI crawlers.
- Cross-origin redirects (for example, `robots.txt` or `llms.txt` redirecting to another origin) cannot be followed by browser `fetch` and are marked unverified.
- A high score reflects technical crawlability signals only and does not guarantee AI citation or inclusion in answers.

## Results

- A demo page went **38 → 100** using the generated fix prompt.
- A real site went **98 → 100** after the canonical mismatch check.

## Development

```bash
npm test
npm run compile
npm run build
npm run zip
```
