import { useState } from 'react';
import { browser } from 'wxt/browser';
import { auditCapture } from '../../lib/audit/engine';
import type { AuditReport } from '../../lib/audit/types';
import { collectPage } from '../../lib/capture';
import { fixableFindings, type Framework } from '../../lib/prompt/build';
import type { FetchedResource, PageCapture } from '../../lib/types';
import { AiPanel } from './AiPanel';
import { FindingsList } from './FindingsList';
import { FixPrompt } from './FixPrompt';
import { ScoreCard } from './ScoreCard';

const ACCESS_ERROR =
  "GeoLens has no access to this page. Click the GeoLens toolbar icon on this tab, then capture again. Chrome internal pages and the Web Store can't be audited.";
const UNSUPPORTED_ERROR =
  'Could not capture this page. Only http and https pages are supported.';

interface CaptureState {
  id: number;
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
      <h3>{label}</h3>
      <dl className="resource-dl">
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
          <pre>{`curl -sIL '${resource.url.replace(/'/g, "'\\''")}'`}</pre>
        </div>
      )}
    </section>
  );
}

export function App() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CaptureState | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [framework, setFramework] = useState<Framework>('auto');
  const [captureSeq, setCaptureSeq] = useState(0);

  function handleToggleFinding(id: string): void {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function handleCapture(): Promise<void> {
    setResult(null);
    setError(null);
    setSelectedIds(new Set());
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

      const nextId = captureSeq + 1;
      setCaptureSeq(nextId);
      setSelectedIds(new Set(fixableFindings(report).map((f) => f.id)));
      setResult({ id: nextId, capture, report, elapsedMs });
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
        <div role="alert" className="alert">
          <p>{error.message}</p>
          {error.detail && <pre>{error.detail}</pre>}
        </div>
      )}

      {result && (
        <>
          <ScoreCard report={result.report} />
          <FindingsList
            report={result.report}
            selectedIds={selectedIds}
            onToggle={handleToggleFinding}
          />
          <FixPrompt
            pageUrl={result.capture.url}
            report={result.report}
            selectedIds={selectedIds}
            framework={framework}
            onFrameworkChange={setFramework}
          />
          <AiPanel
            captureId={result.id}
            capture={result.capture}
            report={result.report}
          />

          <details className="card debug-details">
            <summary>Debug details</summary>
            <div className="debug-content">
              <section>
                <h3>Capture</h3>
                <p>URL: {result.capture.url}</p>
                <p>Elapsed: {result.elapsedMs} ms</p>
              </section>

              <section>
                <h3>Approximate visible words</h3>
                <p>
                  Raw:{' '}
                  {result.report.words.raw === null
                    ? 'unavailable'
                    : result.report.words.raw.toLocaleString()}
                </p>
                <p>Rendered: {result.report.words.rendered.toLocaleString()}</p>
              </section>

              <ResourceSummary label="raw" resource={result.capture.raw} />
              <ResourceSummary label="robots.txt" resource={result.capture.robotsTxt} />
              <ResourceSummary label="llms.txt" resource={result.capture.llmsTxt} />
            </div>
          </details>
        </>
      )}
    </main>
  );
}
