import RepoAnalyzer from './features/analyzer/RepoAnalyzer.jsx';

function App() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="brand-mark" aria-hidden="true">RM</div>
        <div>
          <p className="eyebrow">RepoMind AI</p>
          <h1>Understand a repository in seconds.</h1>
          <p className="subtitle">
            Paste a public GitHub repository URL to get a structured overview, key files, and practical next steps.
          </p>
        </div>
      </header>
      <main>
        <RepoAnalyzer />
      </main>
      <footer className="app-footer">
        <span>Built with React + Node.js</span>
        <span className="footer-muted">Analysis runs on the server; keys stay server-side.</span>
      </footer>
    </div>
  );
}

export default App;
