import type { AuditReport, Finding } from '../../lib/audit/types';
import { fixableFindings } from '../../lib/prompt/build';

interface FindingsListProps {
  report: AuditReport;
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

function FindingBody({ finding }: { finding: Finding }) {
  return (
    <div className="finding-body">
      <div className="finding-header">
        <span className={`badge badge-${finding.severity.toLowerCase()}`}>
          {finding.severity}
        </span>
        <span className="finding-title">{finding.title}</span>
      </div>
      <p className="finding-text">{finding.detail}</p>
      <p className="finding-text">
        <strong>Fix:</strong> {finding.fix}
      </p>
      {finding.evidence.length > 0 && (
        <ul className="evidence-list">
          {finding.evidence.map((item, idx) => (
            <li key={`${finding.id}-${idx}`}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function FindingsList({ report, selectedIds, onToggle }: FindingsListProps) {
  const fixable = fixableFindings(report);
  const fixableIds = new Set(fixable.map((f) => f.id));
  const other = report.findings.filter((f) => !fixableIds.has(f.id));

  return (
    <section className="card">
      <h2>Findings</h2>

      {fixable.length > 0 ? (
        <ul className="findings-list">
          {fixable.map((finding) => (
            <li key={finding.id} className="finding-item">
              <label className="finding-label">
                <input
                  type="checkbox"
                  checked={selectedIds.has(finding.id)}
                  onChange={() => onToggle(finding.id)}
                />
                <FindingBody finding={finding} />
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No fixable issues found.</p>
      )}

      {other.length > 0 && (
        <div className="other-findings">
          <h3>Notes</h3>
          <ul className="findings-list">
            {other.map((finding) => (
              <li key={finding.id} className="finding-item">
                <FindingBody finding={finding} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
