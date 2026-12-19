import styles from './AnalysisResult.module.css';

function formatDate(isoString) {
  if (!isoString) return 'Unknown';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function Stat({ label, value }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}

export default function AnalysisResult({ result }) {
  const { repository, languages, keyFiles, readme, analysis, meta } = result;

  return (
    <div className={styles.result} aria-label="Repository analysis result">
      <div className={styles.summaryCard}>
        <div className={styles.summaryTop}>
          <div>
            <p className={styles.repoLabel}>Repository</p>
            <h3 className={styles.repoName}>
              <a href={repository.url} target="_blank" rel="noreferrer noopener">
                {repository.fullName}
              </a>
            </h3>
            {repository.description ? <p className={styles.description}>{repository.description}</p> : null}
          </div>
          <span className={styles.sourceBadge} title="Summary generation source">
            {analysis.source === 'openai' ? 'AI summary' : 'Heuristic summary'}
          </span>
        </div>

        <div className={styles.statsRow}>
          <Stat label="Stars" value={repository.stars} />
          <Stat label="Forks" value={repository.forks} />
          <Stat label="Open issues" value={repository.openIssues} />
          <Stat label="Default branch" value={repository.defaultBranch || '—'} />
        </div>

        <div className={styles.metaLine}>
          <span>License: <strong>{repository.license || 'Not specified'}</strong></span>
          <span>Updated: <strong>{formatDate(repository.updatedAt)}</strong></span>
          {repository.language ? <span>Primary: <strong>{repository.language}</strong></span> : null}
        </div>

        {repository.topics && repository.topics.length > 0 ? (
          <div className={styles.topics} aria-label="Topics">
            {repository.topics.map((topic) => (
              <span key={topic} className={styles.topic}>{topic}</span>
            ))}
          </div>
        ) : null}
      </div>

      <div className={styles.grid}>
        <article className={styles.card}>
          <h4 className={styles.cardTitle}>Summary</h4>
          <p className={styles.summaryText}>{analysis.summary}</p>
          {analysis.highlights && analysis.highlights.length > 0 ? (
            <ul className={styles.list}>
              {analysis.highlights.map((item, index) => (
                <li key={`${index}-${item.slice(0, 24)}`}>{item}</li>
              ))}
            </ul>
          ) : null}
        </article>

        <article className={styles.card}>
          <h4 className={styles.cardTitle}>Next steps</h4>
          {analysis.nextSteps && analysis.nextSteps.length > 0 ? (
            <ol className={styles.orderedList}>
              {analysis.nextSteps.map((step, index) => (
                <li key={`${index}-${step.slice(0, 24)}`}>{step}</li>
              ))}
            </ol>
          ) : (
            <p className={styles.muted}>No next steps generated.</p>
          )}
        </article>

        <article className={styles.card}>
          <h4 className={styles.cardTitle}>Languages</h4>
          {languages && languages.length > 0 ? (
            <div className={styles.languages}>
              {languages.map((lang) => (
                <div key={lang.name} className={styles.languageRow}>
                  <div className={styles.languageHeader}>
                    <span className={styles.languageName}>{lang.name}</span>
                    <span className={styles.languagePercent}>{lang.percent}%</span>
                  </div>
                  <div className={styles.barTrack} aria-hidden="true">
                    <div className={styles.barFill} style={{ width: `${Math.max(lang.percent, 1)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className={styles.muted}>No language data available.</p>
          )}
        </article>

        <article className={styles.card}>
          <h4 className={styles.cardTitle}>Key files & structure signals</h4>
          {keyFiles && keyFiles.length > 0 ? (
            <ul className={styles.fileList}>
              {keyFiles.map((file) => (
                <li key={file} className={styles.fileItem}>
                  <code>{file}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>No key files detected.</p>
          )}
        </article>
      </div>

      <details className={styles.readmeDetails}>
        <summary className={styles.readmeSummary}>
          README excerpt {readme?.available ? '' : '(not available)'}
        </summary>
        <pre className={styles.readmePre}>{readme?.excerpt || 'No README content was found for this repository.'}</pre>
      </details>

      <p className={styles.footerMeta}>
        Analyzed at {formatDate(meta?.analyzedAt)} · scanned {meta?.treeItemsScanned ?? 0} tree items
      </p>
    </div>
  );
}
