import { useEffect, useMemo, useState } from 'react';
import {
  analyzeRepository,
  chatAboutRepo,
  explainCode,
  findBugs,
  generateArchitecture,
  generateDocs,
  generateTests,
  getCodeReview,
  getCommitIntelligence,
  getHealthScore,
  getKnowledgeGraph,
  getSecurityScan,
  runWorkflow,
} from '../../services/apiClient.js';

const NAV = [
  { id: 'overview', label: 'Overview', icon: '01' },
  { id: 'health', label: 'Health Score', icon: '02' },
  { id: 'review', label: 'Code Review', icon: '03' },
  { id: 'explain', label: 'Code Explainer', icon: '04' },
  { id: 'graph', label: 'Knowledge Graph', icon: '05' },
  { id: 'workflow', label: 'Multi-Agent Workflow', icon: '06' },
  { id: 'security', label: 'Security Scanner', icon: '07' },
  { id: 'commits', label: 'Commit Intelligence', icon: '08' },
  { id: 'tests', label: 'Test Generator', icon: '09' },
  { id: 'docs', label: 'Documentation', icon: '10' },
  { id: 'chat', label: 'Repository Chat', icon: '11' },
];

const EXAMPLE_REPO = 'https://github.com/facebook/react';
const HISTORY_KEY = 'repomind_history';

const loadHistory = () => {
  try { const raw = localStorage.getItem(HISTORY_KEY); const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed : []; } catch { return []; }
};
const saveHistory = (items) => { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 8))); } catch { /* ignore */ } };

function useAction() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setLoading(true); setError('');
    try { return await fn(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); return null; }
    finally { setLoading(false); }
  };
  return { loading, error, setError, run };
}

function Badge({ tone = '', children }) {
  return <span className={`badge ${tone ? `badge-${tone}` : ''}`}>{children}</span>;
}

function Panel({ title, description, action, children }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h3 className="panel-title">{title}</h3>
          {description ? <p className="panel-desc">{description}</p> : null}
        </div>
        {action ? <div>{action}</div> : null}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function StatCard({ label, value, meta }) {
  return (
    <div className="panel metric-card">
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {meta ? <div className="metric-meta">{meta}</div> : null}
    </div>
  );
}

function BarChart({ items, valueKey = 'value', labelKey = 'label', max = null, color = 'var(--primary)' }) {
  const computedMax = max || Math.max(1, ...items.map((i) => Number(i[valueKey]) || 0));
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {items.map((item) => {
        const val = Number(item[valueKey]) || 0;
        const pct = Math.max(2, (val / computedMax) * 100);
        return (
          <div key={item[labelKey]} style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12 }}>
              <span style={{ color: '#E4E4E7', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item[labelKey]}</span>
              <span style={{ color: 'var(--text-muted)' }}>{item.displayValue ?? val}</span>
            </div>
            <div style={{ height: 8, background: '#27272A', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 999, transition: 'width .3s ease' }} />
            </div>
          </div>
        );
      })}
      {items.length === 0 ? <div className="muted small">No data available.</div> : null}
    </div>
  );
}

function ScoreRing({ score = 0, grade = '-' }) {
  const radius = 54;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (Math.max(0, Math.min(100, score)) / 100) * circ;
  const color = score >= 80 ? 'var(--success)' : score >= 60 ? 'var(--warning)' : 'var(--danger)';
  return (
    <div style={{ position: 'relative', width: 140, height: 140 }}>
      <svg width="140" height="140" viewBox="0 0 140 140">
        <circle cx="70" cy="70" r={radius} stroke="#27272A" strokeWidth="10" fill="none" />
        <circle cx="70" cy="70" r={radius} stroke={color} strokeWidth="10" fill="none" strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={offset} transform="rotate(-90 70 70)" style={{ transition: 'stroke-dashoffset .4s ease' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <div>
          <div style={{ fontSize: 28, fontWeight: 800 }}>{score}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Grade {grade}</div>
        </div>
      </div>
    </div>
  );
}

function GraphView({ graph }) {
  const nodes = graph?.nodes || [];
  const edges = graph?.edges || [];
  const width = 900;
  const height = 460;
  const center = { x: width / 2, y: height / 2 };
  const groups = {
    repo: nodes.filter((n) => n.type === 'repo'),
    directory: nodes.filter((n) => n.type === 'directory'),
    file: nodes.filter((n) => n.type === 'file'),
    language: nodes.filter((n) => n.type === 'language'),
    dependency: nodes.filter((n) => n.type === 'dependency'),
  };
  const positions = new Map();
  const placeRing = (arr, radius, startAngle = -Math.PI / 2) => {
    arr.forEach((n, i) => {
      const angle = startAngle + (i / Math.max(arr.length, 1)) * Math.PI * 2;
      positions.set(n.id, { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
    });
  };
  groups.repo.forEach((n) => positions.set(n.id, center));
  placeRing(groups.directory, 120);
  placeRing(groups.file, 200, -Math.PI / 2.2);
  placeRing(groups.language, 170, Math.PI / 3);
  placeRing(groups.dependency, 200, Math.PI / 1.2);

  const colorFor = (type) => ({
    repo: '#8B5CF6', directory: '#22D3EE', file: '#A1A1AA', language: '#34D399', dependency: '#FBBF24',
  }[type] || '#A1A1AA');

  return (
    <div style={{ width: '100%', overflow: 'auto', border: '1px solid var(--border)', borderRadius: 12, background: '#0d0d10' }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', minWidth: 700 }}>
        {edges.map((e, i) => {
          const a = positions.get(e.source);
          const b = positions.get(e.target);
          if (!a || !b) return null;
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />;
        })}
        {nodes.map((n) => {
          const p = positions.get(n.id) || center;
          const r = n.type === 'repo' ? 26 : n.type === 'directory' ? 18 : 12;
          return (
            <g key={n.id}>
              <circle cx={p.x} cy={p.y} r={r} fill={colorFor(n.type)} fillOpacity={n.type === 'file' ? 0.25 : 0.18} stroke={colorFor(n.type)} strokeWidth="1.5" />
              <text x={p.x} y={p.y + r + 14} textAnchor="middle" fontSize="10" fill="#D4D4D8">
                {(n.label || '').length > 22 ? `${n.label.slice(0, 20)}…` : n.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function DiffView({ before, after, title }) {
  return (
    <div className="grid-2">
      <div>
        <div className="small muted" style={{ marginBottom: 8 }}>{title || 'Before'}</div>
        <pre className="code-block">{before || '(no before snippet)'}</pre>
      </div>
      <div>
        <div className="small muted" style={{ marginBottom: 8 }}>After</div>
        <pre className="code-block">{after || '(no after snippet)'}</pre>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [activeNav, setActiveNav] = useState('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [repoUrl, setRepoUrl] = useState('');
  const [history, setHistory] = useState(() => loadHistory());
  const [analysis, setAnalysis] = useState(null);

  const analyzeAction = useAction();
  const healthAction = useAction();
  const reviewAction = useAction();
  const graphAction = useAction();
  const workflowAction = useAction();
  const securityAction = useAction();
  const commitsAction = useAction();
  const testsAction = useAction();
  const docsAction = useAction();
  const explainAction = useAction();
  const bugsAction = useAction();
  const chatAction = useAction();

  const [selectedFile, setSelectedFile] = useState('');
  const [health, setHealth] = useState(null);
  const [review, setReview] = useState(null);
  const [graph, setGraph] = useState(null);
  const [workflow, setWorkflow] = useState(null);
  const [security, setSecurity] = useState(null);
  const [commits, setCommits] = useState(null);
  const [tests, setTests] = useState(null);
  const [docs, setDocs] = useState(null);
  const [explain, setExplain] = useState(null);
  const [bugs, setBugs] = useState(null);
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState([{ role: 'assistant', content: 'Ask about this repository: setup, architecture, risks, files, or next steps.' }]);
  const [copyStatus, setCopyStatus] = useState('');

  const files = useMemo(() => analysis?.files || [], [analysis]);
  const currentRepo = analysis?.repository?.url || repoUrl.trim();

  const resetFeatureResults = () => {
    setHealth(null); setReview(null); setGraph(null); setWorkflow(null); setSecurity(null);
    setCommits(null); setTests(null); setDocs(null); setExplain(null); setBugs(null);
    setMessages([{ role: 'assistant', content: 'Ask about this repository: setup, architecture, risks, files, or next steps.' }]);
  };

  const onAnalyze = async (urlOverride) => {
    const target = (urlOverride || repoUrl).trim();
    if (!target) { analyzeAction.setError('Enter a GitHub repository URL.'); return; }
    setRepoUrl(target);
    const data = await analyzeAction.run(() => analyzeRepository(target));
    if (!data) return;
    setAnalysis(data);
    setSelectedFile((prev) => prev && data.files?.includes(prev) ? prev : (data.files?.[0] || ''));
    resetFeatureResults();
    const entry = {
      url: data.repository.url,
      name: data.repository.fullName,
      analyzedAt: data.meta?.analyzedAt || new Date().toISOString(),
    };
    const next = [entry, ...history.filter((h) => h.url !== entry.url)].slice(0, 8);
    setHistory(next);
    saveHistory(next);
  };

  useEffect(() => { if (!selectedFile && files.length > 0) setSelectedFile(files[0]); }, [files, selectedFile]);

  const ensureRepo = () => {
    if (!currentRepo) { analyzeAction.setError('Analyze a repository first.'); return false; }
    return true;
  };

  const runHealth = async () => { if (!ensureRepo()) return; const d = await healthAction.run(() => getHealthScore(currentRepo)); if (d) setHealth(d); };
  const runReview = async () => { if (!ensureRepo() || !selectedFile) return; const d = await reviewAction.run(() => getCodeReview(currentRepo, selectedFile)); if (d) setReview(d); };
  const runGraph = async () => { if (!ensureRepo()) return; const d = await graphAction.run(() => getKnowledgeGraph(currentRepo)); if (d) setGraph(d); };
  const runWorkflowAction = async () => { if (!ensureRepo()) return; const d = await workflowAction.run(() => runWorkflow(currentRepo, selectedFile || undefined)); if (d) { setWorkflow(d); if (d.results?.health) setHealth(d.results.health); if (d.results?.commits) setCommits(d.results.commits); if (d.results?.security) setSecurity(d.results.security); if (d.results?.codeReview) setReview(d.results.codeReview); } };
  const runSecurity = async () => { if (!ensureRepo()) return; const d = await securityAction.run(() => getSecurityScan(currentRepo, selectedFile || undefined)); if (d) setSecurity(d); };
  const runCommits = async () => { if (!ensureRepo()) return; const d = await commitsAction.run(() => getCommitIntelligence(currentRepo)); if (d) setCommits(d); };
  const runTests = async () => { if (!ensureRepo() || !selectedFile) return; const d = await testsAction.run(() => generateTests(currentRepo, selectedFile)); if (d) setTests(d); };
  const runDocs = async () => { if (!ensureRepo()) return; const d = await docsAction.run(() => generateDocs(currentRepo)); if (d) setDocs(d); };
  const runExplain = async () => { if (!ensureRepo() || !selectedFile) return; const d = await explainAction.run(() => explainCode(currentRepo, selectedFile)); if (d) setExplain(d); };
  const runBugs = async () => { if (!ensureRepo() || !selectedFile) return; const d = await bugsAction.run(() => findBugs(currentRepo, selectedFile)); if (d) setBugs(d); };

  const onSendChat = async (e) => {
    e.preventDefault();
    const message = chatInput.trim();
    if (!message || !ensureRepo() || chatAction.loading) return;
    const next = [...messages, { role: 'user', content: message }];
    setMessages(next);
    setChatInput('');
    const historyPayload = next.slice(-10).map((m) => ({ role: m.role, content: m.content }));
    const d = await chatAction.run(() => chatAboutRepo(currentRepo, message, historyPayload.slice(0, -1)));
    setMessages((prev) => [...prev, { role: 'assistant', content: d?.reply || 'No response generated.' }]);
  };

  const copyDocs = async () => {
    if (!docs?.readmeMarkdown) return;
    try { await navigator.clipboard.writeText(docs.readmeMarkdown); setCopyStatus('Copied'); }
    catch { setCopyStatus('Copy failed'); }
    setTimeout(() => setCopyStatus(''), 1500);
  };

  const languageChart = (analysis?.languages || []).slice(0, 6).map((l) => ({ label: l.name, value: l.percent, displayValue: `${l.percent}%` }));
  const commitChart = commits ? [
    { label: 'Features', value: commits.stats.features },
    { label: 'Bug fixes', value: commits.stats.bugFixes },
    { label: 'Docs', value: commits.stats.docs },
    { label: 'Chores/Refactors', value: commits.stats.chores },
  ] : [];
  const securityChart = security ? [
    { label: 'High', value: security.counts?.high || 0, displayValue: security.counts?.high || 0 },
    { label: 'Medium', value: security.counts?.medium || 0, displayValue: security.counts?.medium || 0 },
    { label: 'Low', value: security.counts?.low || 0, displayValue: security.counts?.low || 0 },
  ] : [];

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="brand">
            <div className="brand-mark">RM</div>
            <div className="brand-text">
              <div className="brand-name">RepoMind AI</div>
              <div className="brand-sub">Engineering Workspace</div>
            </div>
          </div>
          <button className="collapse-btn" onClick={() => setSidebarCollapsed((v) => !v)} aria-label="Toggle sidebar">
            {sidebarCollapsed ? '>' : '<'}
          </button>
        </div>

        <div className="repo-select-wrap">
          <label htmlFor="repoHistory">Repository</label>
          <select
            id="repoHistory"
            className="repo-select"
            value={currentRepo || ''}
            onChange={(e) => { if (e.target.value) { setRepoUrl(e.target.value); onAnalyze(e.target.value); } }}
          >
            <option value="">{history.length ? 'Select recent repository...' : 'No analyzed repositories yet'}</option>
            {history.map((h) => <option key={h.url} value={h.url}>{h.name}</option>)}
          </select>
        </div>

        <div>
          <div className="sidebar-section-title">Workspace</div>
          <nav className="nav">
            {NAV.map((item) => (
              <button key={item.id} className={`nav-item ${activeNav === item.id ? 'active' : ''}`} onClick={() => setActiveNav(item.id)}>
                <span className="nav-icon">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div>
          <div className="sidebar-section-title">Analysis history</div>
          <div className="history-list">
            {history.length === 0 ? <div className="muted small" style={{ padding: '0 8px' }}>No history yet.</div> : null}
            {history.map((h) => (
              <button key={h.url} className={`history-item ${currentRepo === h.url ? 'active' : ''}`} onClick={() => { setRepoUrl(h.url); onAnalyze(h.url); }}>
                <div className="history-item-name">{h.name}</div>
                <div className="history-item-meta">{new Date(h.analyzedAt).toLocaleString()}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-footer-text">Dark workspace • Real GitHub-backed analysis • Keys stay on server</div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <p className="page-eyebrow">RepoMind AI</p>
            <h1 className="page-title">Software Engineering Workspace</h1>
            <p className="page-subtitle">Analyze repositories, review code, visualize architecture, scan security risks, and chat with your codebase using real repository data.</p>
          </div>
          <div className="topbar-actions">
            <button className="btn btn-ghost" onClick={() => { setRepoUrl(EXAMPLE_REPO); }}>Use example</button>
            <button className="btn btn-primary" onClick={() => onAnalyze()} disabled={analyzeAction.loading}>
              {analyzeAction.loading ? 'Analyzing...' : 'Analyze repository'}
            </button>
          </div>
        </div>

        <div className="stack">
          <Panel title="Repository selector" description="Analyze a public GitHub repository to power all workspace features.">
            <div className="row">
              <div className="field">
                <label className="label" htmlFor="repoUrl">GitHub repository URL</label>
                <input id="repoUrl" className="input" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo" />
              </div>
              <button className="btn btn-primary" onClick={() => onAnalyze()} disabled={analyzeAction.loading}>{analyzeAction.loading ? 'Analyzing...' : 'Analyze'}</button>
            </div>
            {analyzeAction.error ? <div className="error-box" style={{ marginTop: 12 }}>{analyzeAction.error}</div> : null}
            {analysis ? (
              <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Badge tone="primary">{analysis.repository.fullName}</Badge>
                <Badge tone="cyan">{analysis.repository.defaultBranch}</Badge>
                <Badge>{analysis.files?.length || 0} source files indexed</Badge>
                <Badge>{analysis.meta?.treeItemsScanned || 0} tree items scanned</Badge>
              </div>
            ) : <p className="muted small" style={{ marginTop: 12 }}>No repository analyzed yet.</p>}
          </Panel>

          {activeNav === 'overview' && (
            <>
              <div className="grid-4">
                <StatCard label="Stars" value={analysis?.repository?.stars ?? '—'} meta="GitHub stargazers" />
                <StatCard label="Forks" value={analysis?.repository?.forks ?? '—'} meta="Repository forks" />
                <StatCard label="Open issues" value={analysis?.repository?.openIssues ?? '—'} meta="Issue tracker signal" />
                <StatCard label="Files indexed" value={analysis?.files?.length ?? '—'} meta="Selectable source files" />
              </div>

              <div className="grid-2">
                <Panel title="Repository summary" description="Real metadata and structure analysis from GitHub.">
                  {analysis ? (
                    <div className="stack" style={{ gap: 12 }}>
                      <p style={{ margin: 0, color: '#D4D4D8', lineHeight: 1.8, fontSize: 14 }}>{analysis.analysis?.summary}</p>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {(analysis.repository?.topics || []).map((t) => <Badge key={t}>{t}</Badge>)}
                      </div>
                      <div className="divider" />
                      <div className="small muted">Key files: {(analysis.keyFiles || []).slice(0, 10).join(', ') || 'None detected'}</div>
                    </div>
                  ) : <div className="muted">Analyze a repository to see the summary.</div>}
                </Panel>

                <Panel title="Language breakdown" description="Based on GitHub language bytes.">
                  <BarChart items={languageChart} max={100} color="linear-gradient(90deg, #8B5CF6, #22D3EE)" />
                </Panel>
              </div>

              <Panel title="Quick actions" description="Run real workspace analyses for the selected repository.">
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button className="btn" onClick={() => { setActiveNav('health'); runHealth(); }} disabled={!analysis || healthAction.loading}>Run health score</button>
                  <button className="btn" onClick={() => { setActiveNav('security'); runSecurity(); }} disabled={!analysis || securityAction.loading}>Run security scan</button>
                  <button className="btn" onClick={() => { setActiveNav('commits'); runCommits(); }} disabled={!analysis || commitsAction.loading}>Fetch commit intelligence</button>
                  <button className="btn" onClick={() => { setActiveNav('graph'); runGraph(); }} disabled={!analysis || graphAction.loading}>Build knowledge graph</button>
                  <button className="btn btn-primary" onClick={() => { setActiveNav('workflow'); runWorkflowAction(); }} disabled={!analysis || workflowAction.loading}>Run multi-agent workflow</button>
                </div>
              </Panel>
            </>
          )}

          {activeNav === 'health' && (
            <Panel title="Repository Health Score" description="Computed from real repository metadata and structure signals." action={<button className="btn btn-primary" onClick={runHealth} disabled={healthAction.loading || !analysis}>{healthAction.loading ? 'Calculating...' : 'Calculate health'}</button>}>
              {healthAction.error ? <div className="error-box">{healthAction.error}</div> : null}
              {!health ? <div className="muted">Run the health check to see score and recommendations.</div> : (
                <div className="stack">
                  <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
                    <ScoreRing score={health.score} grade={health.grade} />
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{health.repository.fullName}</div>
                      <p className="muted" style={{ margin: 0, lineHeight: 1.7 }}>{health.summary}</p>
                    </div>
                  </div>
                  <div className="grid-2">
                    <div className="panel" style={{ padding: 16 }}>
                      <div className="label" style={{ marginBottom: 12 }}>Checks</div>
                      <div className="stack" style={{ gap: 10 }}>
                        {health.checks.map((c) => (
                          <div key={c.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                            <div>
                              <div style={{ fontSize: 13, fontWeight: 600 }}>{c.label}</div>
                              <div className="small muted" style={{ marginTop: 4 }}>{c.detail}</div>
                            </div>
                            <Badge tone={c.ok ? 'success' : 'warning'}>{c.score}/{c.max}</Badge>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="panel" style={{ padding: 16 }}>
                      <div className="label" style={{ marginBottom: 12 }}>Recommendations</div>
                      {health.recommendations?.length ? (
                        <ul style={{ margin: 0, paddingLeft: 18, color: '#D4D4D8', lineHeight: 1.8, fontSize: 14 }}>
                          {health.recommendations.map((r, i) => <li key={i}>{r}</li>)}
                        </ul>
                      ) : <div className="muted">No major recommendations. Looking good.</div>}
                    </div>
                  </div>
                </div>
              )}
            </Panel>
          )}

          {activeNav === 'review' && (
            <Panel title="AI Code Review" description="Review a selected file for quality and risk. Includes before/after suggestions." action={<button className="btn btn-primary" onClick={runReview} disabled={reviewAction.loading || !analysis || !selectedFile}>{reviewAction.loading ? 'Reviewing...' : 'Run code review'}</button>}>
              <div className="stack">
                <div className="field">
                  <label className="label">File to review</label>
                  <select className="select" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)}>
                    <option value="">Select a file...</option>
                    {files.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                {reviewAction.error ? <div className="error-box">{reviewAction.error}</div> : null}
                {review ? (
                  <div className="stack">
                    <div className="info-box">{review.summary}</div>
                    <div className="grid-3">
                      <StatCard label="Lines" value={review.quality?.lines ?? 0} meta="Total lines" />
                      <StatCard label="Non-empty" value={review.quality?.nonEmptyLines ?? 0} meta="Non-empty lines" />
                      <StatCard label="Findings" value={review.findings?.length ?? 0} meta="Potential issues" />
                    </div>
                    <div>
                      <div className="label" style={{ marginBottom: 10 }}>Findings (file + line)</div>
                      <div className="stack" style={{ gap: 10 }}>
                        {(review.findings || []).length === 0 ? <div className="muted">No findings detected.</div> : null}
                        {(review.findings || []).map((f, i) => (
                          <div key={i} className="panel" style={{ padding: 14 }}>
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                              <Badge tone={f.severity === 'high' ? 'danger' : f.severity === 'medium' ? 'warning' : 'cyan'}>{f.severity}</Badge>
                              <span className="small muted">{f.filePath}:{f.line || '?'}</span>
                              <span className="small muted">{f.rule}</span>
                            </div>
                            <div style={{ fontSize: 14, color: '#E4E4E7' }}>{f.message}</div>
                            {f.snippet ? <pre className="code-block" style={{ marginTop: 10 }}>{f.snippet}</pre> : null}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="label" style={{ marginBottom: 10 }}>Before / After suggestions</div>
                      <div className="stack">
                        {(review.suggestions || []).map((s, i) => (
                          <div key={i} className="panel" style={{ padding: 16 }}>
                            <div style={{ fontWeight: 700, marginBottom: 6 }}>{s.title}</div>
                            <div className="small muted" style={{ marginBottom: 12 }}>{s.reason}</div>
                            <DiffView before={s.before} after={s.after} title="Before" />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : <div className="muted">Select a file and run a review.</div>}
              </div>
            </Panel>
          )}

          {activeNav === 'graph' && (
            <Panel title="Interactive Codebase Knowledge Graph" description="Built from real repository structure, key files, languages, and detected dependencies." action={<button className="btn btn-primary" onClick={runGraph} disabled={graphAction.loading || !analysis}>{graphAction.loading ? 'Building...' : 'Build graph'}</button>}>
              {graphAction.error ? <div className="error-box">{graphAction.error}</div> : null}
              {!graph ? <div className="muted">Build the graph to visualize repository relationships.</div> : (
                <div className="stack">
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Badge tone="primary">{graph.stats?.nodes || 0} nodes</Badge>
                    <Badge tone="cyan">{graph.stats?.edges || 0} edges</Badge>
                    <Badge>Source: {graph.source}</Badge>
                  </div>
                  <GraphView graph={graph} />
                  <div className="small muted">Node types: repo (purple), directory (cyan), file (gray), language (green), dependency (amber).</div>
                </div>
              )}
            </Panel>
          )}

          {activeNav === 'workflow' && (
            <Panel title="Multi-Agent AI Workflow" description="Runs coordinated analysis steps (analysis, health, commits, security, code review) using real repository data." action={<button className="btn btn-primary" onClick={runWorkflowAction} disabled={workflowAction.loading || !analysis}>{workflowAction.loading ? 'Running workflow...' : 'Run workflow'}</button>}>
              <div className="stack">
                <div className="field">
                  <label className="label">Optional file for code review step</label>
                  <select className="select" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)}>
                    <option value="">(No file selected - skip code review)</option>
                    {files.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                {workflowAction.error ? <div className="error-box">{workflowAction.error}</div> : null}
                {!workflow ? <div className="muted">Run the workflow to see agent outputs.</div> : (
                  <div className="stack">
                    <div className="info-box">{workflow.summary}</div>
                    <div className="stack" style={{ gap: 10 }}>
                      {workflow.steps.map((step) => (
                        <div key={step.id} className="panel" style={{ padding: 14 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', marginBottom: 6 }}>
                            <div style={{ fontWeight: 700, fontSize: 14 }}>{step.title}</div>
                            <Badge tone={step.status === 'done' ? 'success' : 'warning'}>{step.status}</Badge>
                          </div>
                          <div className="small muted" style={{ lineHeight: 1.7 }}>{step.output}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Panel>
          )}

          {activeNav === 'security' && (
            <Panel title="Security Scanner" description="Scans selected file or top source files for risky patterns (real heuristic scan)." action={<button className="btn btn-primary" onClick={runSecurity} disabled={securityAction.loading || !analysis}>{securityAction.loading ? 'Scanning...' : 'Run security scan'}</button>}>
              <div className="stack">
                <div className="field">
                  <label className="label">File scope (optional)</label>
                  <select className="select" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)}>
                    <option value="">Scan top source files (repo-level)</option>
                    {files.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                {securityAction.error ? <div className="error-box">{securityAction.error}</div> : null}
                {!security ? <div className="muted">Run a scan to see findings.</div> : (
                  <div className="stack">
                    <div className="grid-4">
                      <StatCard label="Risk score" value={security.riskScore} meta="Higher is better" />
                      <StatCard label="High" value={security.counts?.high || 0} meta="High severity findings" />
                      <StatCard label="Medium" value={security.counts?.medium || 0} meta="Medium severity findings" />
                      <StatCard label="Low" value={security.counts?.low || 0} meta="Low severity findings" />
                    </div>
                    <div className="grid-2">
                      <div className="panel" style={{ padding: 16 }}>
                        <div className="label" style={{ marginBottom: 12 }}>Severity distribution</div>
                        <BarChart items={securityChart} color="#F87171" />
                      </div>
                      <div className="panel" style={{ padding: 16 }}>
                        <div className="label" style={{ marginBottom: 12 }}>Scanned files</div>
                        <ul style={{ margin: 0, paddingLeft: 18, color: '#D4D4D8', lineHeight: 1.8, fontSize: 13 }}>
                          {(security.scannedFiles || []).map((f) => <li key={f.path}><code>{f.path}</code></li>)}
                        </ul>
                      </div>
                    </div>
                    <div className="stack" style={{ gap: 10 }}>
                      {(security.findings || []).length === 0 ? <div className="muted">No findings detected in scanned files.</div> : null}
                      {(security.findings || []).map((f, i) => (
                        <div key={i} className="panel" style={{ padding: 14 }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                            <Badge tone={f.severity === 'high' ? 'danger' : f.severity === 'medium' ? 'warning' : 'cyan'}>{f.severity}</Badge>
                            <span className="small muted">{f.filePath}:{f.line}</span>
                            <span className="small muted">{f.rule}</span>
                          </div>
                          <div style={{ fontSize: 14 }}>{f.message}</div>
                          {f.snippet ? <pre className="code-block" style={{ marginTop: 10 }}>{f.snippet}</pre> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Panel>
          )}

          {activeNav === 'explain' && (
            <Panel title="AI Code Explainer / Bug Finder" description="Preserved feature: explain a selected file and scan it for potential bugs with file/line references." >
              <div className="stack">
                <div className="field">
                  <label className="label">Source file</label>
                  <select className="select" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)}>
                    <option value="">Select a file...</option>
                    {files.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button className="btn btn-primary" onClick={runExplain} disabled={explainAction.loading || !analysis || !selectedFile}>{explainAction.loading ? 'Explaining...' : 'Explain code'}</button>
                  <button className="btn" onClick={runBugs} disabled={bugsAction.loading || !analysis || !selectedFile}>{bugsAction.loading ? 'Scanning...' : 'Find bugs'}</button>
                </div>
                {explainAction.error ? <div className="error-box">{explainAction.error}</div> : null}
                {bugsAction.error ? <div className="error-box">{bugsAction.error}</div> : null}
                <div className="grid-2">
                  <div className="panel" style={{ padding: 16 }}>
                    <div className="label" style={{ marginBottom: 10 }}>Explanation</div>
                    {!explain ? <div className="muted small">Run code explainer.</div> : (
                      <div className="stack" style={{ gap: 10 }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Badge tone="cyan">{explain.file?.path}</Badge><Badge>{explain.source}</Badge></div>
                        <p style={{ margin: 0, lineHeight: 1.8, fontSize: 14, color: '#D4D4D8' }}>{explain.explanation}</p>
                        {(explain.keyPoints || []).length ? <ul style={{ margin: 0, paddingLeft: 18, color: '#D4D4D8', lineHeight: 1.8, fontSize: 13 }}>{explain.keyPoints.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
                      </div>
                    )}
                  </div>
                  <div className="panel" style={{ padding: 16 }}>
                    <div className="label" style={{ marginBottom: 10 }}>Bug findings</div>
                    {!bugs ? <div className="muted small">Run bug finder.</div> : (
                      <div className="stack" style={{ gap: 10 }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Badge tone="cyan">{bugs.file?.path}</Badge><Badge>{bugs.source}</Badge></div>
                        <p className="small muted" style={{ margin: 0 }}>{bugs.summary}</p>
                        {(bugs.findings || []).map((f, i) => (
                          <div key={i} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 10, background: '#121215' }}>
                            <div style={{ display: 'flex', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                              <Badge tone={f.severity === 'high' ? 'danger' : f.severity === 'medium' ? 'warning' : 'cyan'}>{f.severity}</Badge>
                              <span className="small muted">Line {f.line || '?'}</span>
                            </div>
                            <div style={{ fontSize: 13, color: '#E4E4E7' }}>{f.message}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </Panel>
          )}

          {activeNav === 'commits' && (
            <Panel title="GitHub Commit Intelligence" description="Real commit history fetched from GitHub and summarized by type and authors." action={<button className="btn btn-primary" onClick={runCommits} disabled={commitsAction.loading || !analysis}>{commitsAction.loading ? 'Loading...' : 'Fetch commits'}</button>}>
              {commitsAction.error ? <div className="error-box">{commitsAction.error}</div> : null}
              {!commits ? <div className="muted">Fetch commit intelligence for this repository.</div> : (
                <div className="stack">
                  <div className="info-box">{commits.summary}</div>
                  <div className="grid-2">
                    <div className="panel" style={{ padding: 16 }}>
                      <div className="label" style={{ marginBottom: 12 }}>Commit categories</div>
                      <BarChart items={commitChart} color="linear-gradient(90deg, #8B5CF6, #22D3EE)" />
                    </div>
                    <div className="panel" style={{ padding: 16 }}>
                      <div className="label" style={{ marginBottom: 12 }}>Top authors</div>
                      <BarChart items={(commits.topAuthors || []).map((a) => ({ label: a.name, value: a.count }))} color="#22D3EE" />
                    </div>
                  </div>
                  <div className="panel" style={{ padding: 16 }}>
                    <div className="label" style={{ marginBottom: 12 }}>Recent commits</div>
                    <div style={{ overflow: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                        <thead>
                          <tr style={{ textAlign: 'left', color: 'var(--text-muted)' }}>
                            <th style={{ padding: '8px', borderBottom: '1px solid var(--border)' }}>SHA</th>
                            <th style={{ padding: '8px', borderBottom: '1px solid var(--border)' }}>Message</th>
                            <th style={{ padding: '8px', borderBottom: '1px solid var(--border)' }}>Author</th>
                            <th style={{ padding: '8px', borderBottom: '1px solid var(--border)' }}>Date</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(commits.commits || []).map((c) => (
                            <tr key={c.sha}>
                              <td style={{ padding: '8px', borderBottom: '1px solid var(--border)', color: 'var(--primary-2)' }}><code>{c.shortSha}</code></td>
                              <td style={{ padding: '8px', borderBottom: '1px solid var(--border)', color: '#E4E4E7' }}>{c.message}</td>
                              <td style={{ padding: '8px', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>{c.author}</td>
                              <td style={{ padding: '8px', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>{c.date ? new Date(c.date).toLocaleDateString() : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </Panel>
          )}

          {activeNav === 'tests' && (
            <Panel title="Test Case Generator" description="Generates a starter test plan and scaffold for a selected source file." action={<button className="btn btn-primary" onClick={runTests} disabled={testsAction.loading || !analysis || !selectedFile}>{testsAction.loading ? 'Generating...' : 'Generate tests'}</button>}>
              <div className="stack">
                <div className="field">
                  <label className="label">Source file</label>
                  <select className="select" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)}>
                    <option value="">Select a file...</option>
                    {files.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                {testsAction.error ? <div className="error-box">{testsAction.error}</div> : null}
                {!tests ? <div className="muted">Select a file and generate tests.</div> : (
                  <div className="stack">
                    <div className="info-box">{tests.summary}</div>
                    <div className="panel" style={{ padding: 16 }}>
                      <div className="label" style={{ marginBottom: 10 }}>Suggested test cases</div>
                      <ul style={{ margin: 0, paddingLeft: 18, color: '#D4D4D8', lineHeight: 1.8, fontSize: 14 }}>
                        {(tests.cases || []).map((c, i) => <li key={i}><strong>{c.name}:</strong> <span className="muted">{c.description}</span></li>)}
                      </ul>
                    </div>
                    <div>
                      <div className="label" style={{ marginBottom: 10 }}>Generated test scaffold</div>
                      <pre className="code-block">{tests.testCode}</pre>
                    </div>
                  </div>
                )}
              </div>
            </Panel>
          )}

          {activeNav === 'docs' && (
            <Panel title="Documentation Generator" description="Generate a README draft from real repository context." action={<div style={{ display:'flex', gap:8, flexWrap:'wrap' }}><button className="btn btn-primary" onClick={runDocs} disabled={docsAction.loading || !analysis}>{docsAction.loading ? 'Generating...' : 'Generate docs'}</button><button className="btn" onClick={copyDocs} disabled={!docs?.readmeMarkdown}>{copyStatus || 'Copy'}</button></div>}>
              {docsAction.error ? <div className="error-box">{docsAction.error}</div> : null}
              {!docs ? <div className="muted">Generate documentation for the analyzed repository.</div> : (
                <div className="stack">
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Badge tone="primary">README draft</Badge><Badge>{docs.source}</Badge></div>
                  <pre className="code-block">{docs.readmeMarkdown}</pre>
                </div>
              )}
            </Panel>
          )}

          {activeNav === 'chat' && (
            <Panel title="Repository Chat" description="Ask questions grounded in real repository metadata, structure, and README context.">
              <div className="stack">
                <div style={{ minHeight: 260, maxHeight: 420, overflow: 'auto', padding: 12, borderRadius: 12, background: '#101013', border: '1px solid var(--border)', display: 'grid', gap: 10 }}>
                  {messages.map((m, i) => (
                    <div key={i} style={{ justifySelf: m.role === 'user' ? 'end' : 'start', maxWidth: '85%', padding: '10px 12px', borderRadius: 12, background: m.role === 'user' ? 'rgba(139,92,246,0.18)' : '#18181B', border: '1px solid ' + (m.role === 'user' ? 'rgba(139,92,246,0.28)' : 'var(--border)') }}>
                      <div className="small muted" style={{ marginBottom: 4, textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 700 }}>{m.role === 'user' ? 'You' : 'RepoMind AI'}</div>
                      <div style={{ fontSize: 14, lineHeight: 1.7, whiteSpace: 'pre-wrap', color: '#E4E4E7' }}>{m.content}</div>
                    </div>
                  ))}
                  {chatAction.loading ? <div className="muted small">RepoMind AI is thinking...</div> : null}
                </div>
                {chatAction.error ? <div className="error-box">{chatAction.error}</div> : null}
                <form onSubmit={onSendChat} className="row">
                  <div className="field">
                    <label className="label" htmlFor="chatInput">Ask a question</label>
                    <input id="chatInput" className="input" value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="How is this project structured?" disabled={!analysis || chatAction.loading} />
                  </div>
                  <button className="btn btn-primary" type="submit" disabled={!analysis || chatAction.loading || !chatInput.trim()}>Send</button>
                </form>
              </div>
            </Panel>
          )}
        </div>
      </main>
    </div>
  );
}
