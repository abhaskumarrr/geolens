import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  ANALYSIS_SCHEMA,
  ANALYSIS_SYSTEM_INSTRUCTION,
  type AiAnalysis,
  buildAnalysisPrompt,
  parseAnalysis,
} from '../../lib/ai/analysis';
import { distill } from '../../lib/ai/distill';
import { generate, listModels, pickDefaultModel } from '../../lib/ai/gemini';
import { isPrivateHost } from '../../lib/ai/privacy';
import type { AuditReport } from '../../lib/audit/types';
import type { PageCapture } from '../../lib/types';

const STORAGE_KEY = 'geminiKey';
const STORAGE_MODEL = 'geminiModel';
const INSUFFICIENT_TEXT_MESSAGE = 'Not enough text in the raw HTML. Fix server rendering first.';

interface AiPanelProps {
  captureId: number;
  capture: PageCapture;
  report: AuditReport;
}

interface PendingRequest {
  model: string;
  distilled: string;
  prompt: string;
  isPrivate: boolean;
}

export function AiPanel({ captureId, capture, report }: AiPanelProps) {
  const [open, setOpen] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsLoaded, setModelsLoaded] = useState(false);

  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AiAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<{ llms?: string; jsonLd?: string }>({});

  const captureIdRef = useRef(captureId);
  const requestSeqRef = useRef(0);
  captureIdRef.current = captureId;

  const isRaw2xx =
    capture.raw.status !== null && capture.raw.status >= 200 && capture.raw.status < 300;
  const canAnalyze =
    capture.raw.body !== null &&
    isRaw2xx &&
    report.words.raw !== null &&
    report.words.raw >= 30;

  useEffect(() => {
    setPending(null);
    setAnalyzing(false);
    setAnalysis(null);
    setError(null);
    setCopyStatus({});
    return () => {
      requestSeqRef.current += 1;
    };
  }, [captureId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const stored = await browser.storage.local.get([STORAGE_KEY, STORAGE_MODEL]);
        if (!active) {
          return;
        }
        const keyPresent =
          typeof stored[STORAGE_KEY] === 'string' && stored[STORAGE_KEY].trim().length > 0;
        setHasKey(keyPresent);
        if (typeof stored[STORAGE_MODEL] === 'string') {
          setSelectedModel(stored[STORAGE_MODEL]);
        }
      } finally {
        if (active) {
          setStorageReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function refreshModels(apiKey: string, preferredModel?: string): Promise<void> {
    setLoadingModels(true);
    setModelsLoaded(true);
    setError(null);
    try {
      const available = await listModels(apiKey);
      setModels(available);
      const nextModel =
        preferredModel && available.includes(preferredModel)
          ? preferredModel
          : pickDefaultModel(available) ?? '';
      setSelectedModel(nextModel);
      if (nextModel) {
        await browser.storage.local.set({ [STORAGE_MODEL]: nextModel });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Gemini models.');
    } finally {
      setLoadingModels(false);
    }
  }

  useEffect(() => {
    if (!open || !storageReady || !hasKey || modelsLoaded || loadingModels) {
      return;
    }
    void (async () => {
      const stored = await browser.storage.local.get([STORAGE_KEY, STORAGE_MODEL]);
      const apiKey = typeof stored[STORAGE_KEY] === 'string' ? stored[STORAGE_KEY].trim() : '';
      if (!apiKey) {
        setHasKey(false);
        return;
      }
      const savedModel =
        typeof stored[STORAGE_MODEL] === 'string' ? stored[STORAGE_MODEL] : undefined;
      await refreshModels(apiKey, savedModel);
    })();
  }, [open, storageReady, hasKey, modelsLoaded, loadingModels]);

  async function handleSaveKey(): Promise<void> {
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setError('Enter a Gemini API key before saving.');
      return;
    }
    await browser.storage.local.set({ [STORAGE_KEY]: trimmed });
    setKeyInput('');
    setHasKey(true);
    setError(null);
    await refreshModels(trimmed);
  }

  async function handleRemoveKey(): Promise<void> {
    await browser.storage.local.remove([STORAGE_KEY, STORAGE_MODEL]);
    setHasKey(false);
    setKeyInput('');
    setModels([]);
    setSelectedModel('');
    setModelsLoaded(false);
    setPending(null);
    setAnalysis(null);
    setError(null);
    setCopyStatus({});
  }

  async function handleModelChange(nextModel: string): Promise<void> {
    setSelectedModel(nextModel);
    setPending(null);
    await browser.storage.local.set({ [STORAGE_MODEL]: nextModel });
  }

  function handlePrepareAnalysis(): void {
    if (!canAnalyze || capture.raw.body === null) {
      return;
    }
    if (!selectedModel) {
      setError('No compatible Gemini Flash model is selected.');
      return;
    }
    setError(null);
    setAnalysis(null);
    setCopyStatus({});
    const distilled = distill(capture.raw.body);
    const prompt = buildAnalysisPrompt(distilled, capture.url);
    setPending({
      model: selectedModel,
      distilled,
      prompt,
      isPrivate: isPrivateHost(capture.url),
    });
  }

  async function handleSend(): Promise<void> {
    if (!pending) {
      return;
    }
    const reqCaptureId = captureId;
    const reqSeq = requestSeqRef.current + 1;
    requestSeqRef.current = reqSeq;
    const { model, distilled, prompt } = pending;

    setPending(null);
    setAnalyzing(true);
    setError(null);
    setAnalysis(null);
    setCopyStatus({});

    try {
      const stored = await browser.storage.local.get(STORAGE_KEY);
      const apiKey = typeof stored[STORAGE_KEY] === 'string' ? stored[STORAGE_KEY].trim() : '';
      if (!apiKey) {
        if (captureIdRef.current === reqCaptureId && requestSeqRef.current === reqSeq) {
          setHasKey(false);
          setError('No Gemini API key is saved.');
        }
        return;
      }

      const rawResponse = await generate({
        apiKey,
        model,
        systemInstruction: ANALYSIS_SYSTEM_INSTRUCTION,
        prompt,
        schema: ANALYSIS_SCHEMA,
      });

      const parsed = parseAnalysis(rawResponse, distilled, capture.url);
      if (captureIdRef.current === reqCaptureId && requestSeqRef.current === reqSeq) {
        setAnalysis(parsed);
      }
    } catch (err) {
      if (captureIdRef.current === reqCaptureId && requestSeqRef.current === reqSeq) {
        setError(err instanceof Error ? err.message : 'AI analysis failed.');
      }
    } finally {
      if (captureIdRef.current === reqCaptureId && requestSeqRef.current === reqSeq) {
        setAnalyzing(false);
      }
    }
  }

  async function handleCopyDraft(kind: 'llms' | 'jsonLd', text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus((prev) => ({ ...prev, [kind]: 'Copied' }));
    } catch {
      setCopyStatus((prev) => ({
        ...prev,
        [kind]: 'Could not copy automatically. Select the text and copy manually.',
      }));
    }
  }

  return (
    <details
      className="card ai-panel"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>AI analysis (optional)</summary>

      <div className="ai-content">
        {!hasKey ? (
          <div className="ai-section">
            <p>
              Optional Gemini analysis reviews content clarity and drafts llms.txt and JSON-LD
              using your own API key stored locally in this browser.
            </p>
            <p>
              Get a key from{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
              >
                Google AI Studio
              </a>
              .
            </p>
            <div className="field-row">
              <label htmlFor="gemini-key-input">Gemini API key</label>
              <input
                id="gemini-key-input"
                type="password"
                autoComplete="off"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Paste API key"
              />
            </div>
            <button type="button" onClick={() => void handleSaveKey()}>
              Save
            </button>
          </div>
        ) : (
          <div className="ai-section">
            <div className="key-row">
              <span className="muted">API key saved locally.</span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleRemoveKey()}
              >
                Remove
              </button>
            </div>

            <div className="field-row">
              <label htmlFor="gemini-model-select">Model</label>
              <select
                id="gemini-model-select"
                value={selectedModel}
                disabled={loadingModels || models.length === 0 || analyzing}
                onChange={(e) => void handleModelChange(e.target.value)}
              >
                {models.length === 0 ? (
                  <option value="">
                    {loadingModels ? 'Loading models…' : 'No Flash models loaded'}
                  </option>
                ) : (
                  models.map((modelName) => (
                    <option key={modelName} value={modelName}>
                      {modelName}
                    </option>
                  ))
                )}
              </select>
            </div>

            {!canAnalyze && <p className="muted">{INSUFFICIENT_TEXT_MESSAGE}</p>}

            <button
              type="button"
              disabled={!canAnalyze || !selectedModel || analyzing || loadingModels}
              onClick={handlePrepareAnalysis}
            >
              {analyzing ? 'Analyzing…' : 'Analyze with AI'}
            </button>

            {pending && (
              <div className="confirm-box">
                <p>
                  <strong>Model:</strong> {pending.model}
                </p>
                <p>
                  This is sent to Google. On the free tier it may be used to improve their models.
                </p>
                {pending.isPrivate && (
                  <p className="warning-text">
                    Warning: This URL looks like a local, private, staging, or dev host. Do not
                    send confidential or internal content.
                  </p>
                )}
                <p className="muted">Exact text to be sent:</p>
                <pre>{pending.prompt}</pre>
                <div className="copy-row">
                  <button type="button" onClick={() => void handleSend()}>
                    Send
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setPending(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="alert">
            <p>{error}</p>
          </div>
        )}

        {analysis && (
          <div className="ai-results">
            <p className="draft-label">AI draft: check every fact before publishing</p>

            <div>
              <h3>Clarity</h3>
              <p>
                <strong>Grade {analysis.clarity.grade}:</strong> {analysis.clarity.reason}
              </p>
            </div>

            <div>
              <h3>Suggested rewrites</h3>
              {analysis.rewrites.length > 0 ? (
                <ul className="findings-list">
                  {analysis.rewrites.map((rewrite, idx) => (
                    <li key={`rewrite-${idx}`} className="finding-item">
                      <p>
                        <strong>Original:</strong> {rewrite.original}
                      </p>
                      <p>
                        <strong>Suggested:</strong> {rewrite.suggested}
                      </p>
                      <p className="muted">{rewrite.reason}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No verified rewrites returned.</p>
              )}
            </div>

            <div>
              <h3>llms.txt draft</h3>
              {analysis.llmsTxt !== null ? (
                <>
                  <pre>{analysis.llmsTxt}</pre>
                  <div className="copy-row">
                    <button
                      type="button"
                      onClick={() => void handleCopyDraft('llms', analysis.llmsTxt ?? '')}
                    >
                      Copy
                    </button>
                    {copyStatus.llms && <span role="status">{copyStatus.llms}</span>}
                  </div>
                </>
              ) : (
                <p className="muted">No valid llms.txt draft returned.</p>
              )}
            </div>

            <div>
              <h3>JSON-LD draft</h3>
              {analysis.jsonLd !== null ? (
                <>
                  <pre>{analysis.jsonLd}</pre>
                  <div className="copy-row">
                    <button
                      type="button"
                      onClick={() => void handleCopyDraft('jsonLd', analysis.jsonLd ?? '')}
                    >
                      Copy
                    </button>
                    {copyStatus.jsonLd && <span role="status">{copyStatus.jsonLd}</span>}
                  </div>
                </>
              ) : (
                <p className="muted">No valid JSON-LD draft returned.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
