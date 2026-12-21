import { useState } from 'react';
import { browser } from 'wxt/browser';
import { auditCapture } from '../../lib/audit/engine';
import type { AuditReport } from '../../lib/audit/types';
import { collectPage } from '../../lib/capture';
import type { FetchedResource, PageCapture } from '../../lib/types';

const ACCESS_ERROR =
  "GeoLens has no access to this page. Click the GeoLens toolbar icon on this tab, then capture again. Chrome internal pages and the Web Store can't be audited.";
const UNSUPPORTED_ERROR =
  'Could not capture this page. Only http and https pages are supported.';
const PREVIEW_CHARS = 2_000;

interface CaptureState {
  capture: PageCapture;
  report: AuditReport;
  elapsedMs: number;
}

interface ErrorState {
  message: string;
  detail?: string;
}

function ResourceSummary({ label, resource }: { label: string; resource: FetchedResource }) {
  return (
    <section>
      <h2>{label}</h2>
      <dl>
        <dt>Status</dt>
        <dd>{resource.status ?? 'none'}</dd>
        <dt>Content type</dt>
        <dd>{resource.contentType ?? 'none'}</dd>
        <dt>Characters</dt>
        <dd>{resource.body === null ? 'unavailable' : resource.body.length.toLocaleString()}</dd>
        <dt>Truncated</dt>
        <dd>{resource.truncated ? 'yes' : 'no'}</dd>
        <dt>Error</dt>
        <dd>{resource.error ?? 'none'}</dd>
      </dl>
      {resource.redirectBlocked && (
        <div>
          <p>
            Redirects somewhere the browser can&apos;t follow, so this file is unverified. This does
            not mean it is missing.
          </p>
          <pre style={preStyle}>
            {`curl -sIL '${resource.url.replace(/'/g, "'\\''")}'`}
          </pre>
        </div>
      )}
    </section>
  );
}

const preStyle = {
  whiteSpace: 'pre-wrap' as const,
  overflowWrap: 'anywhere' as const,
};

export function App() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CaptureState | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);

  async function handleCapture(): Promise<void> {
    setResult(null);
    setError(null);
    setRunning(true);

    const startedAt = performance.now();

    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      const tabId = tab?.id;
      if (tabId === undefined) {
        setError({ message: 'No active tab found.' });
        return;
      }

      let capture: PageCapture | null | undefined;
      try {
        const injected = await browser.scripting.executeScript({
          target: { tabId },
          func: collectPage,
        });
        capture = injected[0]?.result;
      } catch (err) {
        setError({
          message: ACCESS_ERROR,
          detail: err instanceof Error ? err.message : String(err),
        });
        return;
      }

      if (capture === null || capture === undefined) {
        setError({ message: UNSUPPORTED_ERROR });
        return;
      }

      const elapsedMs = Math.round(performance.now() - startedAt);
      const report = auditCapture(capture);

      setResult({ capture, report, elapsedMs });
    } catch (err) {
      setError({
        message: 'Capture failed.',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <main>
      <h1>GeoLens</h1>
      <button type="button" onClick={() => void handleCapture()} disabled={running}>
        {running ? 'Capturing…' : 'Capture page'}
      </button>

      {error && (
        <div role="alert">
          <p>{error.message}</p>
          {error.detail && <pre style={preStyle}>{error.detail}</pre>}
        </div>
      )}

      {result && (
        <div>
          <section>
            <h2>Audit</h2>
            <p>
              Score: {result.report.score === null ? 'not available' : result.report.score}
            </p>
            <p>
              Access: {result.report.categories.access.earned}/
              {result.report.categories.access.possible}
            </p>
            <p>
              Content: {result.report.categories.content.earned}/
              {result.report.categories.content.possible}
            </p>
            <p>
              Structure: {result.report.categories.structure.earned}/
              {result.report.categories.structure.possible}
            </p>
            {result.report.warnings.length > 0 && (
              <div>
                <h3>Warnings</h3>
                <ul>
                  {result.report.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
            {result.report.unverified.length > 0 && (
              <div>
                <h3>Unverified</h3>
                <ul>
                  {result.report.unverified.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <h3>Findings</h3>
              {result.report.findings.map((finding) => (
                <div key={finding.id}>
                  <p>
                    [{finding.severity}] {finding.title}
                  </p>
                  <p>{finding.detail}</p>
                  <p>Fix: {finding.fix}</p>
                  {finding.evidence.length > 0 && (
                    <ul>
                      {finding.evidence.map((item, idx) => (
                        <li key={`${finding.id}-${idx}`}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2>Capture</h2>
            <p>URL: {result.capture.url}</p>
            <p>Elapsed: {result.elapsedMs} ms</p>
          </section>

          <ResourceSummary label="raw" resource={result.capture.raw} />
          <ResourceSummary label="robots.txt" resource={result.capture.robotsTxt} />
          <ResourceSummary label="llms.txt" resource={result.capture.llmsTxt} />

          <section>
            <h2>Approximate visible words</h2>
            <p>
              Raw:{' '}
              {result.report.words.raw === null
                ? 'unavailable'
                : result.report.words.raw.toLocaleString()}
            </p>
            <p>Rendered: {result.report.words.rendered.toLocaleString()}</p>
          </section>

          <details>
            <summary>Raw HTML (first {PREVIEW_CHARS.toLocaleString()} characters)</summary>
            <pre style={preStyle}>
              {result.capture.raw.body === null
                ? 'unavailable'
                : result.capture.raw.body.slice(0, PREVIEW_CHARS)}
            </pre>
          </details>

          <details>
            <summary>Rendered HTML (first {PREVIEW_CHARS.toLocaleString()} characters)</summary>
            <pre style={preStyle}>{result.capture.renderedHtml.slice(0, PREVIEW_CHARS)}</pre>
          </details>
        </div>
      )}
    </main>
  );
}
