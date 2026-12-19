import { useEffect, useMemo, useState } from 'react';
import {
  chatAboutRepo,
  explainCode,
  findBugs,
  generateArchitecture,
  generateDocs,
} from '../../services/apiClient.js';
import styles from './AiWorkspace.module.css';

const TABS = [
  { id: 'explain', label: 'Code Explainer' },
  { id: 'bugs', label: 'Bug Finder' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'docs', label: 'Docs Generator' },
  { id: 'chat', label: 'Dev Chatbot' },
];

function useAsyncAction() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setLoading(true);
    setError('');
    try {
      return await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
      return null;
    } finally {
      setLoading(false);
    }
  };
  return { loading, error, setError, run };
}

function SourceBadge({ source }) {
  if (!source) return null;
  return <span className={styles.sourceBadge}>{source === 'openai' ? 'AI' : 'Heuristic'}</span>;
}

function FilePicker({ files, value, onChange, disabled }) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>Select a source file</span>
      <select
        className={styles.select}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || files.length === 0}
      >
        <option value="">{files.length === 0 ? 'No files available (analyze a repo first)' : 'Choose a file...'}</option>
        {files.map((file) => (
          <option key={file} value={file}>{file}</option>
        ))}
      </select>
    </label>
  );
}

function LoadingLine({ text }) {
  return <p className={styles.loadingLine} aria-live="polite">{text}</p>;
}

function ErrorBox({ message }) {
  if (!message) return null;
  return <div className={styles.errorBox} role="alert">{message}</div>;
}

function MermaidBlock({ chart }) {
  const [svg, setSvg] = useState('');
  const [renderError, setRenderError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSvg('');
    setRenderError('');

    const render = async () => {
      if (!chart) return;
      try {
        const mod = await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs');
        const mermaid = mod.default;
        mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'strict' });
        const id = `mmd-${Math.random().toString(36).slice(2, 10)}`;
        const { svg: rendered } = await mermaid.render(id, chart);
        if (!cancelled) setSvg(rendered);
      } catch (err) {
        if (!cancelled) setRenderError('Could not render diagram preview. The Mermaid source is shown below.');
      }
    };

    render();
    return () => { cancelled = true; };
  }, [chart]);

  return (
    <div>
      {svg ? <div className={styles.mermaidPreview} dangerouslySetInnerHTML={{ __html: svg }} /> : null}
      {renderError ? <p className={styles.muted}>{renderError}</p> : null}
      <pre className={styles.codeBlock}><code>{chart}</code></pre>
    </div>
  );
}

export default function AiWorkspace({ repoUrl, files }) {
  const [activeTab, setActiveTab] = useState('explain');
  const [selectedFile, setSelectedFile] = useState('');

  // Explain
  const explainAction = useAsyncAction();
  const [explainResult, setExplainResult] = useState(null);

  // Bugs
  const bugsAction = useAsyncAction();
  const [bugsResult, setBugsResult] = useState(null);

  // Architecture
  const archAction = useAsyncAction();
  const [archResult, setArchResult] = useState(null);

  // Docs
  const docsAction = useAsyncAction();
  const [docsResult, setDocsResult] = useState(null);
  const [copyStatus, setCopyStatus] = useState('');

  // Chat
  const chatAction = useAsyncAction();
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState([
    { role: 'assistant', content: 'Ask me about this repository (setup, architecture, files, tech stack, where to start).' },
  ]);

  const fileOptions = useMemo(() => (Array.isArray(files) ? files : []), [files]);

  useEffect(() => {
    // Reset results when repo changes.
    setExplainResult(null);
    setBugsResult(null);
    setArchResult(null);
    setDocsResult(null);
    setMessages([{ role: 'assistant', content: 'Ask me about this repository (setup, architecture, files, tech stack, where to start).' }]);
    setSelectedFile('');
    setCopyStatus('');
    explainAction.setError('');
    bugsAction.setError('');
    archAction.setError('');
    docsAction.setError('');
    chatAction.setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoUrl]);

  const handleExplain = async () => {
    if (!repoUrl || !selectedFile) return;
    const data = await explainAction.run(() => explainCode(repoUrl, selectedFile));
    if (data) setExplainResult(data);
  };

  const handleBugs = async () => {
    if (!repoUrl || !selectedFile) return;
    const data = await bugsAction.run(() => findBugs(repoUrl, selectedFile));
    if (data) setBugsResult(data);
  };

  const handleArchitecture = async () => {
    if (!repoUrl) return;
    const data = await archAction.run(() => generateArchitecture(repoUrl));
    if (data) setArchResult(data);
  };

  const handleDocs = async () => {
    if (!repoUrl) return;
    const data = await docsAction.run(() => generateDocs(repoUrl));
    if (data) setDocsResult(data);
  };

  const handleCopyDocs = async () => {
    if (!docsResult?.readmeMarkdown) return;
    try {
      await navigator.clipboard.writeText(docsResult.readmeMarkdown);
      setCopyStatus('Copied!');
    } catch {
      setCopyStatus('Copy failed. Select and copy manually.');
    }
    setTimeout(() => setCopyStatus(''), 2000);
  };

  const handleSendChat = async (e) => {
    e.preventDefault();
    const message = chatInput.trim();
    if (!message || !repoUrl || chatAction.loading) return;

    const nextMessages = [...messages, { role: 'user', content: message }];
    setMessages(nextMessages);
    setChatInput('');

    const history = nextMessages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    const data = await chatAction.run(() => chatAboutRepo(repoUrl, message, history.slice(0, -1)));
    if (data?.reply) {
      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply, source: data.source }]);
    } else {
      setMessages((prev) => [...prev, { role: 'assistant', content: 'Sorry, I could not generate a response. Please try again.' }]);
    }
  };

  return (
    <section className={styles.workspace} aria-labelledby="workspace-heading">
      <div className={styles.header}>
        <div>
          <p className={styles.eyebrow}>AI Workspace</p>
          <h2 id="workspace-heading">Work with this repository</h2>
          <p className={styles.subtext}>Use AI tools on <strong>{repoUrl || 'the analyzed repository'}</strong>.</p>
        </div>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="AI features">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`${styles.tab} ${activeTab === tab.id ? styles.tabActive : ''}`}
            onClick={() => setActiveTab(tab.id)}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className={styles.panel}>
        {(activeTab === 'explain' || activeTab === 'bugs') && (
          <FilePicker files={fileOptions} value={selectedFile} onChange={setSelectedFile} disabled={explainAction.loading || bugsAction.loading} />
        )}

        {activeTab === 'explain' && (
          <div className={styles.toolPanel}>
            <div className={styles.toolHeader}>
              <div>
                <h3 className={styles.toolTitle}>AI Code Explainer</h3>
                <p className={styles.toolDesc}>Select a source file and get a clear explanation of what it does.</p>
              </div>
              <button type="button" className={styles.primaryBtn} onClick={handleExplain} disabled={!selectedFile || explainAction.loading || !repoUrl}>
                {explainAction.loading ? 'Explaining...' : 'Explain file'}
              </button>
            </div>
            {explainAction.loading ? <LoadingLine text="Reading and explaining the selected file..." /> : null}
            <ErrorBox message={explainAction.error} />
            {explainResult ? (
              <div className={styles.resultBlock}>
                <div className={styles.resultMeta}>
                  <span className={styles.fileTag}>{explainResult.file?.path}</span>
                  <SourceBadge source={explainResult.source} />
                </div>
                <p className={styles.paragraph}>{explainResult.explanation}</p>
                {explainResult.keyPoints?.length > 0 && (
                  <>
                    <h4 className={styles.subheading}>Key points</h4>
                    <ul className={styles.list}>{explainResult.keyPoints.map((p, i) => <li key={i}>{p}</li>)}</ul>
                  </>
                )}
                {explainResult.risks?.length > 0 && (
                  <>
                    <h4 className={styles.subheading}>Risks / notes</h4>
                    <ul className={styles.list}>{explainResult.risks.map((p, i) => <li key={i}>{p}</li>)}</ul>
                  </>
                )}
              </div>
            ) : null}
          </div>
        )}

        {activeTab === 'bugs' && (
          <div className={styles.toolPanel}>
            <div className={styles.toolHeader}>
              <div>
                <h3 className={styles.toolTitle}>Bug Finder AI</h3>
                <p className={styles.toolDesc}>Scan a selected file for potential bugs and risky patterns.</p>
              </div>
              <button type="button" className={styles.primaryBtn} onClick={handleBugs} disabled={!selectedFile || bugsAction.loading || !repoUrl}>
                {bugsAction.loading ? 'Scanning...' : 'Find bugs'}
              </button>
            </div>
            {bugsAction.loading ? <LoadingLine text="Scanning the selected file for issues..." /> : null}
            <ErrorBox message={bugsAction.error} />
            {bugsResult ? (
              <div className={styles.resultBlock}>
                <div className={styles.resultMeta}>
                  <span className={styles.fileTag}>{bugsResult.file?.path}</span>
                  <SourceBadge source={bugsResult.source} />
                </div>
                <p className={styles.paragraph}>{bugsResult.summary}</p>
                {bugsResult.findings?.length > 0 ? (
                  <div className={styles.findings}>
                    {bugsResult.findings.map((f, i) => (
                      <div key={i} className={styles.finding}>
                        <div className={styles.findingTop}>
                          <span className={`${styles.severity} ${styles[`sev_${f.severity}`] || ''}`}>{f.severity || 'info'}</span>
                          <span className={styles.findingLine}>{f.line ? `Line ${f.line}` : 'Line n/a'}</span>
                        </div>
                        <p className={styles.findingMsg}>{f.message}</p>
                        {f.suggestion ? <p className={styles.findingSuggestion}><strong>Suggestion:</strong> {f.suggestion}</p> : null}
                        {f.snippet ? <pre className={styles.snippet}><code>{f.snippet}</code></pre> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={styles.muted}>No issues reported.</p>
                )}
              </div>
            ) : null}
          </div>
        )}

        {activeTab === 'architecture' && (
          <div className={styles.toolPanel}>
            <div className={styles.toolHeader}>
              <div>
                <h3 className={styles.toolTitle}>Architecture Visualizer</h3>
                <p className={styles.toolDesc}>Generate a Mermaid architecture diagram from the repository structure.</p>
              </div>
              <button type="button" className={styles.primaryBtn} onClick={handleArchitecture} disabled={archAction.loading || !repoUrl}>
                {archAction.loading ? 'Generating...' : 'Generate architecture'}
              </button>
            </div>
            {archAction.loading ? <LoadingLine text="Analyzing structure and generating diagram..." /> : null}
            <ErrorBox message={archAction.error} />
            {archResult ? (
              <div className={styles.resultBlock}>
                <div className={styles.resultMeta}>
                  <span className={styles.fileTag}>{archResult.repository?.fullName}</span>
                  <SourceBadge source={archResult.source} />
                </div>
                {archResult.overview ? <p className={styles.paragraph}>{archResult.overview}</p> : null}
                {archResult.mermaid ? <MermaidBlock chart={archResult.mermaid} /> : null}
                {archResult.components?.length > 0 && (
                  <>
                    <h4 className={styles.subheading}>Components</h4>
                    <div className={styles.components}>
                      {archResult.components.map((c, i) => (
                        <div key={i} className={styles.componentCard}>
                          <div className={styles.componentName}>{c.name}</div>
                          <div className={styles.componentResp}>{c.responsibility}</div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                {archResult.notes?.length > 0 && (
                  <ul className={styles.list}>{archResult.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                )}
              </div>
            ) : null}
          </div>
        )}

        {activeTab === 'docs' && (
          <div className={styles.toolPanel}>
            <div className={styles.toolHeader}>
              <div>
                <h3 className={styles.toolTitle}>Documentation Generator</h3>
                <p className={styles.toolDesc}>Generate a README draft from the repository metadata and structure.</p>
              </div>
              <div className={styles.btnRow}>
                <button type="button" className={styles.primaryBtn} onClick={handleDocs} disabled={docsAction.loading || !repoUrl}>
                  {docsAction.loading ? 'Generating...' : 'Generate README'}
                </button>
                <button type="button" className={styles.secondaryBtn} onClick={handleCopyDocs} disabled={!docsResult?.readmeMarkdown}>
                  {copyStatus || 'Copy Markdown'}
                </button>
              </div>
            </div>
            {docsAction.loading ? <LoadingLine text="Generating documentation..." /> : null}
            <ErrorBox message={docsAction.error} />
            {docsResult ? (
              <div className={styles.resultBlock}>
                <div className={styles.resultMeta}>
                  <span className={styles.fileTag}>README.md (draft)</span>
                  <SourceBadge source={docsResult.source} />
                </div>
                <pre className={styles.codeBlock}><code>{docsResult.readmeMarkdown}</code></pre>
              </div>
            ) : null}
          </div>
        )}

        {activeTab === 'chat' && (
          <div className={styles.toolPanel}>
            <div className={styles.toolHeader}>
              <div>
                <h3 className={styles.toolTitle}>Developer Chatbot</h3>
                <p className={styles.toolDesc}>Ask questions about the analyzed repository.</p>
              </div>
            </div>
            <div className={styles.chatBox}>
              <div className={styles.messages} aria-live="polite">
                {messages.map((m, i) => (
                  <div key={i} className={`${styles.message} ${m.role === 'user' ? styles.messageUser : styles.messageAssistant}`}>
                    <div className={styles.messageRole}>{m.role === 'user' ? 'You' : 'RepoMind AI'}</div>
                    <div className={styles.messageContent}>{m.content}</div>
                  </div>
                ))}
                {chatAction.loading ? <div className={styles.muted}>RepoMind AI is thinking...</div> : null}
              </div>
              <ErrorBox message={chatAction.error} />
              <form className={styles.chatForm} onSubmit={handleSendChat}>
                <input
                  className={styles.chatInput}
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="e.g. How do I run this project?"
                  disabled={!repoUrl || chatAction.loading}
                  maxLength={4000}
                />
                <button type="submit" className={styles.primaryBtn} disabled={!repoUrl || chatAction.loading || !chatInput.trim()}>
                  Send
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
