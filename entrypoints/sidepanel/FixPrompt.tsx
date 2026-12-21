import { useEffect, useState } from 'react';
import type { AuditReport } from '../../lib/audit/types';
import { buildFixPrompt, type Framework } from '../../lib/prompt/build';

interface FixPromptProps {
  pageUrl: string;
  report: AuditReport;
  selectedIds: ReadonlySet<string>;
  framework: Framework;
  onFrameworkChange: (framework: Framework) => void;
}

export function FixPrompt({
  pageUrl,
  report,
  selectedIds,
  framework,
  onFrameworkChange,
}: FixPromptProps) {
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const prompt = buildFixPrompt({ pageUrl, report, selectedIds, framework });

  useEffect(() => {
    setCopyMessage(null);
  }, [prompt]);

  async function handleCopy(): Promise<void> {
    if (!prompt) {
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyMessage('Copied');
    } catch {
      setCopyMessage('Could not copy automatically. Select the text above and copy it manually.');
    }
  }

  return (
    <section className="card">
      <h2>Fix prompt</h2>
      <div className="field-row">
        <label htmlFor="framework-select">Framework</label>
        <select
          id="framework-select"
          value={framework}
          onChange={(e) => onFrameworkChange(e.target.value as Framework)}
        >
          <option value="auto">Auto-detect</option>
          <option value="nextjs">Next.js</option>
          <option value="astro">Astro</option>
          <option value="wordpress">WordPress</option>
          <option value="static">Static HTML</option>
        </select>
      </div>

      <textarea
        className="prompt-preview"
        readOnly
        rows={10}
        value={prompt}
        placeholder="Select one or more fixable findings to generate a prompt."
        aria-label="Generated fix prompt"
      />

      <div className="copy-row">
        <button type="button" onClick={() => void handleCopy()} disabled={prompt.length === 0}>
          Copy prompt
        </button>
        {copyMessage && <span role="status">{copyMessage}</span>}
      </div>
    </section>
  );
}
