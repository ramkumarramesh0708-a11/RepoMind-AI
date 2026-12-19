import { useState } from 'react';
import { analyzeRepository } from '../../services/apiClient.js';
import AnalysisResult from '../../components/AnalysisResult.jsx';
import AiWorkspace from '../workspace/AiWorkspace.jsx';
import styles from './RepoAnalyzer.module.css';

const EXAMPLE_REPO = 'https://github.com/facebook/react';

function normalizeInput(value) {
  return value.trim();
}

export default function RepoAnalyzer() {
  const [repoUrl, setRepoUrl] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const normalized = normalizeInput(repoUrl);

    if (!normalized) {
      setError('Enter a GitHub repository URL.');
      setResult(null);
      return;
    }

    setIsLoading(true);
    setError('');
    setResult(null);

    try {
      const data = await analyzeRepository(normalized);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze repository.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleUseExample = () => {
    setRepoUrl(EXAMPLE_REPO);
    setError('');
  };

  return (
    <section className={styles.panel} aria-labelledby="analyzer-heading">
      <div className={styles.panelHeader}>
        <div>
          <p className={styles.panelEyebrow}>Repository analyzer</p>
          <h2 id="analyzer-heading">Analyze a GitHub repository</h2>
        </div>
        <button type="button" className={styles.ghostButton} onClick={handleUseExample} disabled={isLoading}>
          Use example
        </button>
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <label className={styles.label} htmlFor="repoUrl">
          GitHub repository URL
        </label>
        <div className={styles.inputRow}>
          <input
            id="repoUrl"
            name="repoUrl"
            type="url"
            className={styles.input}
            placeholder="https://github.com/owner/repo"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            disabled={isLoading}
            required
          />
          <button type="submit" className={styles.primaryButton} disabled={isLoading}>
            {isLoading ? 'Analyzing...' : 'Analyze'}
          </button>
        </div>
        <p className={styles.hint}>Public GitHub repositories work out of the box. Private/rate-limited cases may need a server `GITHUB_TOKEN`.</p>
      </form>

      {error ? (
        <div className={styles.error} role="alert">
          <strong>Could not analyze repository.</strong>
          <span>{error}</span>
        </div>
      ) : null}

      {isLoading ? (
        <div className={styles.loading} aria-live="polite">
          <div className={styles.spinner} aria-hidden="true" />
          <div>
            <p className={styles.loadingTitle}>Analyzing repository...</p>
            <p className={styles.loadingText}>Fetching metadata, languages, and key files.</p>
          </div>
        </div>
      ) : null}

      {result ? <AnalysisResult result={result} /> : null}
      {result ? <AiWorkspace repoUrl={result?.repository?.url || normalizeInput(repoUrl)} files={result?.files || []} /> : null}
    </section>
  );
}
