import type { AuditReport } from '../../lib/audit/types';

export function ScoreCard({ report }: { report: AuditReport }) {
  return (
    <section className="card">
      <div className="score-row">
        <span className="score-label">Score</span>
        <span className="score-value">
          {report.score === null ? 'not available' : report.score}
        </span>
      </div>

      <dl className="categories">
        <div className="category-item">
          <dt>Access</dt>
          <dd>
            {report.categories.access.earned}/{report.categories.access.possible}
          </dd>
        </div>
        <div className="category-item">
          <dt>Content</dt>
          <dd>
            {report.categories.content.earned}/{report.categories.content.possible}
          </dd>
        </div>
        <div className="category-item">
          <dt>Structure</dt>
          <dd>
            {report.categories.structure.earned}/{report.categories.structure.possible}
          </dd>
        </div>
      </dl>

      {report.warnings.length > 0 && (
        <div className="notice">
          <h3>Warnings</h3>
          <ul>
            {report.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {report.unverified.length > 0 && (
        <div className="notice">
          <h3>Unverified</h3>
          <ul>
            {report.unverified.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
