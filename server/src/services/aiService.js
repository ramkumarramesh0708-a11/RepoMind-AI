import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { HttpError } from '../utils/httpError.js';
import { fetchRepoCommits, fetchRepoFile, fetchRepoSnapshot } from './repoService.js';

const truncate = (text, max = 12000) => {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}\n...[truncated]` : text;
};

const extractResponseText = (payload) => {
  if (!payload || !Array.isArray(payload.output)) return '';
  const texts = [];
  for (const item of payload.output) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === 'output_text' && typeof part.text === 'string') texts.push(part.text);
    }
  }
  return texts.join('\n').trim();
};

const callOpenAI = async ({ system, user, schemaName, schema }) => {
  if (!env.openAiApiKey) return null;

  const body = {
    model: env.openAiModel,
    input: [
      { role: 'system', content: [{ type: 'input_text', text: system }] },
      { role: 'user', content: [{ type: 'input_text', text: user }] },
    ],
  };

  if (schemaName && schema) {
    body.text = {
      format: {
        type: 'json_schema',
        name: schemaName,
        strict: true,
        schema,
      },
    };
  }

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.openAiApiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`OpenAI request failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  const payload = await response.json();
  const text = extractResponseText(payload);
  if (!text) throw new Error('OpenAI response was empty.');
  return text;
};

const safeJsonParse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const describeFileType = (filePath) => {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.md')) return 'Markdown documentation';
  if (lower.endsWith('.json')) return 'JSON configuration/data';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'YAML configuration';
  if (/\.(jsx|tsx)$/.test(lower)) return 'React component/module';
  if (/\.(js|ts|mjs|cjs)$/.test(lower)) return 'JavaScript/TypeScript module';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'Stylesheet';
  if (lower.endsWith('.html')) return 'HTML document';
  if (lower.endsWith('.py')) return 'Python module';
  return 'Source/text file';
};

const extractSymbols = (content) => {
  const symbols = [];
  const patterns = [
    { type: 'function', re: /\bfunction\s+([A-Za-z0-9_$]+)/g },
    { type: 'class', re: /\bclass\s+([A-Za-z0-9_$]+)/g },
    { type: 'const', re: /\bconst\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?\(/g },
    { type: 'export', re: /\bexport\s+(?:default\s+)?(?:function|class|const|let|var)\s+([A-Za-z0-9_$]+)/g },
    { type: 'def', re: /\bdef\s+([A-Za-z0-9_]+)/g },
  ];
  for (const { type, re } of patterns) {
    let match;
    while ((match = re.exec(content)) !== null) {
      symbols.push({ type, name: match[1] });
      if (symbols.length >= 30) return symbols;
    }
  }
  // de-dup
  const seen = new Set();
  return symbols.filter((s) => {
    const k = `${s.type}:${s.name}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 20);
};

export const explainCode = async ({ repoUrl, filePath }) => {
  if (!filePath) throw new HttpError(400, 'filePath is required.');
  const { file, repository, canonicalUrl, branch } = await fetchRepoFile({ repoUrl, filePath });

  const system = 'You are RepoMind AI. Explain source code clearly for a developer. Return strict JSON with keys: explanation (string), keyPoints (string[]), risks (string[]). Be factual and based on the code.';
  const user = JSON.stringify({
    repository: repository.fullName,
    filePath: file.path,
    content: truncate(file.content, 12000),
  });
  const schema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      explanation: { type: 'string' },
      keyPoints: { type: 'array', items: { type: 'string' } },
      risks: { type: 'array', items: { type: 'string' } },
    },
    required: ['explanation', 'keyPoints', 'risks'],
  };

  if (env.openAiApiKey) {
    try {
      const text = await callOpenAI({ system, user, schemaName: 'code_explanation', schema });
      const parsed = safeJsonParse(text);
      if (parsed && typeof parsed.explanation === 'string') {
        return {
          source: 'openai',
          repository: { fullName: repository.fullName, url: canonicalUrl, branch },
          file: { path: file.path, size: file.size, url: file.url, truncated: file.truncated },
          explanation: parsed.explanation,
          keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 12) : [],
          risks: Array.isArray(parsed.risks) ? parsed.risks.slice(0, 12) : [],
        };
      }
    } catch (error) {
      logger.warn({ err: { message: error.message } }, 'AI explain failed; using heuristic');
    }
  }

  const symbols = extractSymbols(file.content || '');
  const lines = (file.content || '').split(/\r?\n/);
  const nonEmpty = lines.filter((l) => l.trim().length > 0).length;
  const imports = lines.filter((l) => /^\s*(import|from\s+|require\(|#include)/.test(l)).slice(0, 8).map((l) => l.trim());
  const keyPoints = [
    `File type: ${describeFileType(file.path)}.`,
    `Size: ${file.size} bytes, ${lines.length} lines (${nonEmpty} non-empty).`,
    symbols.length > 0 ? `Detected symbols: ${symbols.map((s) => `${s.name} (${s.type})`).slice(0, 10).join(', ')}.` : 'No obvious function/class symbols detected by heuristic scan.',
  ];
  if (imports.length > 0) keyPoints.push(`Imports/dependencies (sample): ${imports.join(' | ')}`);

  return {
    source: 'heuristic',
    repository: { fullName: repository.fullName, url: canonicalUrl, branch },
    file: { path: file.path, size: file.size, url: file.url, truncated: file.truncated },
    explanation: `${file.path} is a ${describeFileType(file.path).toLowerCase()} in ${repository.fullName}. This heuristic explanation summarizes visible structure (imports, symbols, and size). For a deeper line-by-line explanation, configure OPENAI_API_KEY on the server.`,
    keyPoints,
    risks: file.truncated ? ['File was truncated for analysis; review the full file for complete context.'] : [],
  };
};

const BUG_RULES = [
  { id: 'eval', re: /\beval\s*\(|new Function\s*\(/g, severity: 'high', message: 'Use of eval/new Function can execute arbitrary code.' },
  { id: 'hardcoded-secret', re: /\b(api[_-]?key|secret|password|token)\b\s*[:=]\s*['"][^'"]{6,}['"]/gi, severity: 'high', message: 'Possible hardcoded secret/credential.' },
  { id: 'todo-fixme', re: /\b(TODO|FIXME|HACK)\b/g, severity: 'low', message: 'TODO/FIXME/HACK marker indicates unfinished or risky logic.' },
  { id: 'console-log', re: /\bconsole\.log\s*\(/g, severity: 'low', message: 'console.log left in code (may leak info or be noisy in production).' },
  { id: 'empty-catch', re: /catch\s*\([^)]*\)\s*\{\s*\}/g, severity: 'medium', message: 'Empty catch block swallows errors.' },
  { id: 'loose-eq', re: /[^!=]==[^=]|[^!]!=[^=]/g, severity: 'low', message: 'Loose equality (==/!=) can cause unexpected type coercion.' },
  { id: 'dangerous-html', re: /dangerouslySetInnerHTML|innerHTML\s*=/g, severity: 'medium', message: 'Direct HTML injection surface; ensure content is sanitized.' },
  { id: 'shell-exec', re: /\b(child_process|execSync|exec\(|spawnSync\()\b/g, severity: 'medium', message: 'Shell/process execution detected; ensure inputs are not user-controlled.' },
];

const scanBugsHeuristic = (content, filePath) => {
  const findings = [];
  const lines = (content || '').split(/\r?\n/);
  for (const rule of BUG_RULES) {
    rule.re.lastIndex = 0;
    let match;
    while ((match = rule.re.exec(content)) !== null) {
      // compute line number
      const before = content.slice(0, match.index);
      const line = before.split(/\r?\n/).length;
      const snippet = (lines[line - 1] || '').trim().slice(0, 200);
      findings.push({
        severity: rule.severity,
        rule: rule.id,
        message: rule.message,
        filePath,
        line,
        snippet,
      });
      if (findings.length >= 50) return findings;
    }
  }
  return findings;
};

export const findBugs = async ({ repoUrl, filePath }) => {
  if (!filePath) throw new HttpError(400, 'filePath is required.');
  const { file, repository, canonicalUrl, branch } = await fetchRepoFile({ repoUrl, filePath });

  const system = 'You are RepoMind AI, a code reviewer. Find potential bugs and risky patterns. Return strict JSON with keys: summary (string), findings (array of {severity:"high"|"medium"|"low", message:string, line:number|null, suggestion:string}). Only report plausible issues.';
  const user = JSON.stringify({
    repository: repository.fullName,
    filePath: file.path,
    content: truncate(file.content, 12000),
  });
  const schema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      summary: { type: 'string' },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            severity: { type: 'string', enum: ['high', 'medium', 'low'] },
            message: { type: 'string' },
            line: { anyOf: [{ type: 'number' }, { type: 'null' }] },
            suggestion: { type: 'string' },
          },
          required: ['severity', 'message', 'line', 'suggestion'],
        },
      },
    },
    required: ['summary', 'findings'],
  };

  if (env.openAiApiKey) {
    try {
      const text = await callOpenAI({ system, user, schemaName: 'bug_findings', schema });
      const parsed = safeJsonParse(text);
      if (parsed && typeof parsed.summary === 'string') {
        return {
          source: 'openai',
          repository: { fullName: repository.fullName, url: canonicalUrl, branch },
          file: { path: file.path, size: file.size, url: file.url, truncated: file.truncated },
          summary: parsed.summary,
          findings: Array.isArray(parsed.findings) ? parsed.findings.slice(0, 50) : [],
        };
      }
    } catch (error) {
      logger.warn({ err: { message: error.message } }, 'AI bug scan failed; using heuristic');
    }
  }

  const findings = scanBugsHeuristic(file.content || '', file.path);
  const summary = findings.length > 0
    ? `Heuristic scan found ${findings.length} potential issue(s) in ${file.path}. Review each item; some may be false positives.`
    : `No obvious risky patterns detected by heuristic scan in ${file.path}. This is not a proof of correctness.`;

  return {
    source: 'heuristic',
    repository: { fullName: repository.fullName, url: canonicalUrl, branch },
    file: { path: file.path, size: file.size, url: file.url, truncated: file.truncated },
    summary,
    findings: findings.map((f) => ({
      severity: f.severity,
      message: f.message,
      line: f.line,
      suggestion: 'Review this pattern and confirm it is safe/intentional.',
      rule: f.rule,
      snippet: f.snippet,
    })),
  };
};

const buildArchitectureMermaid = (snapshot) => {
  const fullName = snapshot.repository.fullName || 'Repository';
  const tree = snapshot.tree || [];
  const topDirs = Array.from(new Set(
    tree
      .map((t) => t.path.split('/')[0])
      .filter((p) => p && !p.includes('.'))
  )).slice(0, 12);

  const hasClient = topDirs.includes('client');
  const hasServer = topDirs.includes('server');
  const hasSrc = topDirs.includes('src');
  const hasApi = topDirs.includes('api') || topDirs.includes('pages') || topDirs.includes('app');

  const lines = ['flowchart TD'];
  lines.push(`  U["Developer / User"] --> R["${fullName}"]`);

  if (hasClient && hasServer) {
    lines.push('  R --> C["client/ (React UI)"]');
    lines.push('  R --> S["server/ (Node.js API)"]');
    lines.push('  C -->|HTTP /api| S');
    lines.push('  S --> GH["GitHub / External APIs"]');
  } else if (hasClient) {
    lines.push('  R --> C["client/ (Frontend)"]');
    lines.push('  C --> EXT["External APIs"]');
  } else if (hasServer) {
    lines.push('  R --> S["server/ (Backend API)"]');
    lines.push('  S --> EXT["External Services / Data"]');
  } else if (hasSrc) {
    lines.push('  R --> SRC["src/ (Application Source)"]');
    lines.push('  SRC --> CORE["Core Logic"]');
  } else {
    lines.push('  R --> CODE["Source Files"]');
  }

  const important = (snapshot.keyFiles || []).slice(0, 8);
  important.forEach((file, idx) => {
    const id = `K${idx}`;
    const label = file.replace(/"/g, "'");
    lines.push(`  R --> ${id}["${label}"]`);
  });

  if (hasApi && !hasServer) {
    lines.push('  R --> API["API / Routes"]');
  }

  return lines.join('\n');
};

export const generateArchitecture = async ({ repoUrl }) => {
  const snapshot = await fetchRepoSnapshot(repoUrl);

  const system = 'You are RepoMind AI. Generate a concise architecture explanation and a Mermaid flowchart for the repository. Return strict JSON with keys: overview (string), mermaid (string), components (array of {name:string, responsibility:string}), notes (string[]). Mermaid must be valid flowchart TD syntax.';
  const user = JSON.stringify({
    repository: snapshot.repository,
    languages: snapshot.languages.slice(0, 8),
    keyFiles: snapshot.keyFiles.slice(0, 30),
    treeSample: (snapshot.tree || []).slice(0, 120).map((t) => t.path),
    readmeExcerpt: truncate(snapshot.readme, 4000),
  });
  const schema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      overview: { type: 'string' },
      mermaid: { type: 'string' },
      components: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: { name: { type: 'string' }, responsibility: { type: 'string' } },
          required: ['name', 'responsibility'],
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
    required: ['overview', 'mermaid', 'components', 'notes'],
  };

  if (env.openAiApiKey) {
    try {
      const text = await callOpenAI({ system, user, schemaName: 'architecture', schema });
      const parsed = safeJsonParse(text);
      if (parsed && typeof parsed.mermaid === 'string') {
        return {
          source: 'openai',
          repository: { fullName: snapshot.repository.fullName, url: snapshot.canonicalUrl, defaultBranch: snapshot.repository.defaultBranch },
          overview: parsed.overview || '',
          mermaid: parsed.mermaid,
          components: Array.isArray(parsed.components) ? parsed.components.slice(0, 20) : [],
          notes: Array.isArray(parsed.notes) ? parsed.notes.slice(0, 10) : [],
        };
      }
    } catch (error) {
      logger.warn({ err: { message: error.message } }, 'AI architecture failed; using heuristic');
    }
  }

  const mermaid = buildArchitectureMermaid(snapshot);
  const components = [];
  const top = new Set((snapshot.tree || []).map((t) => t.path.split('/')[0]));
  if (top.has('client')) components.push({ name: 'client/', responsibility: 'React frontend (UI, user interaction, API calls).' });
  if (top.has('server')) components.push({ name: 'server/', responsibility: 'Node.js/Express backend (API, business logic, integrations).' });
  if (top.has('src') && !top.has('client') && !top.has('server')) components.push({ name: 'src/', responsibility: 'Main application source code.' });
  if (components.length === 0) components.push({ name: 'Repository root', responsibility: 'Contains project source and configuration files.' });
  for (const f of (snapshot.keyFiles || []).slice(0, 6)) {
    components.push({ name: f, responsibility: 'Key configuration/entry file (inferred from filename).' });
  }

  return {
    source: 'heuristic',
    repository: { fullName: snapshot.repository.fullName, url: snapshot.canonicalUrl, defaultBranch: snapshot.repository.defaultBranch },
    overview: `Heuristic architecture view for ${snapshot.repository.fullName}. It is inferred from the repository tree and key files.`,
    mermaid,
    components,
    notes: [
      'This diagram is inferred from file/folder names (heuristic).',
      'Configure OPENAI_API_KEY on the server for a richer architecture explanation.',
    ],
  };
};

export const generateDocs = async ({ repoUrl }) => {
  const snapshot = await fetchRepoSnapshot(repoUrl);

  const system = 'You are RepoMind AI. Generate a clean README.md for the repository. Return strict JSON with keys: readmeMarkdown (string), sections (string[]). Base it on the snapshot; do not invent commands that are not evidenced.';
  const user = JSON.stringify({
    repository: snapshot.repository,
    languages: snapshot.languages.slice(0, 8),
    keyFiles: snapshot.keyFiles.slice(0, 30),
    treeSample: (snapshot.tree || []).slice(0, 120).map((t) => t.path),
    readmeExcerpt: truncate(snapshot.readme, 4000),
  });
  const schema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      readmeMarkdown: { type: 'string' },
      sections: { type: 'array', items: { type: 'string' } },
    },
    required: ['readmeMarkdown', 'sections'],
  };

  if (env.openAiApiKey) {
    try {
      const text = await callOpenAI({ system, user, schemaName: 'readme_doc', schema });
      const parsed = safeJsonParse(text);
      if (parsed && typeof parsed.readmeMarkdown === 'string') {
        return {
          source: 'openai',
          repository: { fullName: snapshot.repository.fullName, url: snapshot.canonicalUrl },
          readmeMarkdown: parsed.readmeMarkdown,
          sections: Array.isArray(parsed.sections) ? parsed.sections.slice(0, 20) : [],
        };
      }
    } catch (error) {
      logger.warn({ err: { message: error.message } }, 'AI docs generation failed; using heuristic');
    }
  }

  const repo = snapshot.repository;
  const langs = snapshot.languages.map((l) => `${l.name} (${l.percent}%)`).join(', ') || 'Not detected';
  const keyFiles = (snapshot.keyFiles || []).map((f) => `- \`${f}\``).join('\n') || '- (none detected)';
  const hasPackageJson = (snapshot.keyFiles || []).includes('package.json');
  const hasClient = (snapshot.tree || []).some((t) => t.path.startsWith('client/'));
  const hasServer = (snapshot.tree || []).some((t) => t.path.startsWith('server/'));

  const setupLines = [];
  if (hasPackageJson && !hasClient && !hasServer) {
    setupLines.push('```bash', 'npm install', 'npm run dev', '```');
  } else if (hasClient || hasServer) {
    if (hasServer) setupLines.push('```bash', 'cd server', 'npm install', 'npm run dev', '```');
    if (hasClient) setupLines.push('```bash', 'cd client', 'npm install', 'npm run dev', '```');
  } else {
    setupLines.push('Review the repository configuration files for exact setup commands.');
  }

  const readmeMarkdown = `# ${repo.fullName}

${repo.description || 'A software repository analyzed by RepoMind AI.'}

## Overview
- **Repository:** ${snapshot.canonicalUrl}
- **Default branch:** ${repo.defaultBranch}
- **Primary language:** ${repo.language || 'Not detected'}
- **Languages:** ${langs}
- **License:** ${repo.license || 'Not specified'}

## Key Files
${keyFiles}

## Setup (inferred)
${setupLines.join('\n')}

## Project Structure (top signals)
${Array.from(new Set((snapshot.tree || []).map((t) => t.path.split('/')[0]))).slice(0, 12).map((n) => `- \`${n}\``).join('\n') || '- (not detected)'}

## Notes
- This README was generated heuristically by RepoMind AI from repository metadata and structure.
- Verify commands and details against the actual source before publishing.
`;

  return {
    source: 'heuristic',
    repository: { fullName: repo.fullName, url: snapshot.canonicalUrl },
    readmeMarkdown,
    sections: ['Overview', 'Key Files', 'Setup (inferred)', 'Project Structure (top signals)', 'Notes'],
  };
};

const answerFromSnapshot = (snapshot, question) => {
  const q = (question || '').toLowerCase();
  const repo = snapshot.repository;
  const langs = snapshot.languages.map((l) => l.name).join(', ') || 'not detected';
  const topDirs = Array.from(new Set((snapshot.tree || []).map((t) => t.path.split('/')[0]))).slice(0, 10);
  const hasClient = topDirs.includes('client');
  const hasServer = topDirs.includes('server');

  if (q.includes('what') && (q.includes('project') || q.includes('repo') || q.includes('about'))) {
    return `${repo.fullName} is a GitHub repository${repo.description ? `: ${repo.description}` : ''}. Primary languages: ${langs}. Default branch: ${repo.defaultBranch}.`;
  }
  if (q.includes('tech') || q.includes('stack') || q.includes('language')) {
    return `Detected languages: ${langs}. Key files include ${(snapshot.keyFiles || []).slice(0, 8).join(', ') || 'none detected'}.`;
  }
  if (q.includes('run') || q.includes('start') || q.includes('setup') || q.includes('install')) {
    if (hasClient && hasServer) {
      return 'This looks like a split client/server project. Install and run server (`cd server && npm install && npm run dev`) and client (`cd client && npm install && npm run dev`). Verify exact scripts in package.json files.';
    }
    if ((snapshot.keyFiles || []).includes('package.json')) {
      return 'A package.json was detected. Typical steps: `npm install` then check scripts (`npm run dev` / `npm start`). Verify the actual scripts in package.json.';
    }
    return 'I could not confirm exact run commands from structure alone. Check README and build config files for setup instructions.';
  }
  if (q.includes('folder') || q.includes('structure') || q.includes('architecture')) {
    return `Top-level structure signals: ${topDirs.join(', ') || 'none detected'}. Key files: ${(snapshot.keyFiles || []).slice(0, 10).join(', ') || 'none detected'}.`;
  }
  if (q.includes('entry') || q.includes('main')) {
    const candidates = (snapshot.keyFiles || []).filter((f) => /main|index|app|server/i.test(f)).slice(0, 10);
    return candidates.length ? `Likely entry/config files: ${candidates.join(', ')}.` : 'No obvious entry files detected by name; check src/, server/, or package.json scripts.';
  }
  return `I can answer based on repository metadata and structure. ${repo.fullName} uses ${langs}. Top-level areas: ${topDirs.join(', ') || 'n/a'}. Try asking about setup, architecture, tech stack, or key files. (For deeper answers, configure OPENAI_API_KEY on the server.)`;
};

export const chatAboutRepo = async ({ repoUrl, message, history = [] }) => {
  const snapshot = await fetchRepoSnapshot(repoUrl);
  const safeHistory = Array.isArray(history)
    ? history
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }))
    : [];

  if (env.openAiApiKey) {
    try {
      const context = {
        repository: snapshot.repository,
        languages: snapshot.languages.slice(0, 8),
        keyFiles: snapshot.keyFiles.slice(0, 30),
        treeSample: (snapshot.tree || []).slice(0, 120).map((t) => t.path),
        readmeExcerpt: truncate(snapshot.readme, 3000),
      };
      const input = [
        {
          role: 'system',
          content: [{ type: 'input_text', text: 'You are RepoMind AI, a helpful repository assistant. Answer based on the provided repository context. If unsure, say what to check. Be concise and practical.' }],
        },
        {
          role: 'user',
          content: [{ type: 'input_text', text: `Repository context:\n${JSON.stringify(context)}` }],
        },
        ...safeHistory.map((m) => ({
          role: m.role,
          content: [{ type: m.role === 'assistant' ? 'output_text' : 'input_text', text: m.content }],
        })),
        { role: 'user', content: [{ type: 'input_text', text: String(message || '').slice(0, 4000) }] },
      ];

      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.openAiApiKey}` },
        body: JSON.stringify({ model: env.openAiModel, input }),
      });
      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`OpenAI request failed (${response.status}): ${errText.slice(0, 200)}`);
      }
      const payload = await response.json();
      const text = extractResponseText(payload);
      if (text) {
        return {
          source: 'openai',
          repository: { fullName: snapshot.repository.fullName, url: snapshot.canonicalUrl },
          reply: text,
        };
      }
    } catch (error) {
      logger.warn({ err: { message: error.message } }, 'AI chat failed; using heuristic');
    }
  }

  return {
    source: 'heuristic',
    repository: { fullName: snapshot.repository.fullName, url: snapshot.canonicalUrl },
    reply: answerFromSnapshot(snapshot, message),
  };
};

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export const getHealthScore = async ({ repoUrl }) => {
  const snapshot = await fetchRepoSnapshot(repoUrl);
  const repo = snapshot.repository;
  const tree = snapshot.tree || [];
  const keyFiles = snapshot.keyFiles || [];
  const hasReadme = Boolean(snapshot.readme);
  const hasLicense = Boolean(repo.license);
  const hasDescription = Boolean(repo.description);
  const hasTopics = Array.isArray(repo.topics) && repo.topics.length > 0;
  const hasTests = tree.some((t) => /(^|\/)(__tests__|tests?|spec)\b/i.test(t.path));
  const hasCi = tree.some((t) => /(^|\/)\.github\/workflows\//i.test(t.path) || /gitlab-ci|jenkinsfile|azure-pipelines/i.test(t.path));
  const hasPackage = keyFiles.includes('package.json') || keyFiles.includes('pyproject.toml') || keyFiles.includes('requirements.txt') || keyFiles.includes('go.mod') || keyFiles.includes('Cargo.toml');
  const hasDocker = keyFiles.includes('Dockerfile') || keyFiles.includes('docker-compose.yml') || keyFiles.includes('docker-compose.yaml');
  const hasEnvExample = keyFiles.includes('.env.example') || tree.some((t) => t.path.endsWith('.env.example'));
  const hasSrcStructure = tree.some((t) => /^(src|client|server|app|api)\//.test(t.path));
  const recentDays = repo.updatedAt ? Math.floor((Date.now() - new Date(repo.updatedAt).getTime()) / 86400000) : null;
  const recentlyUpdated = recentDays !== null ? recentDays <= 180 : false;

  const checks = [
    { label: 'README present', score: hasReadme ? 15 : 0, max: 15, ok: hasReadme, detail: hasReadme ? 'README found.' : 'No README detected.' },
    { label: 'License', score: hasLicense ? 10 : 0, max: 10, ok: hasLicense, detail: hasLicense ? `License: ${repo.license}` : 'No license detected.' },
    { label: 'Description & topics', score: (hasDescription ? 5 : 0) + (hasTopics ? 5 : 0), max: 10, ok: hasDescription || hasTopics, detail: `${hasDescription ? 'Description set.' : 'Missing description.'} ${hasTopics ? `Topics: ${repo.topics.length}.` : 'No topics.'}` },
    { label: 'Project structure', score: hasSrcStructure ? 10 : 3, max: 10, ok: hasSrcStructure, detail: hasSrcStructure ? 'Recognizable source structure found.' : 'No common src/client/server structure detected.' },
    { label: 'Tests', score: hasTests ? 15 : 0, max: 15, ok: hasTests, detail: hasTests ? 'Test files/folders detected.' : 'No test files detected.' },
    { label: 'CI/CD', score: hasCi ? 10 : 0, max: 10, ok: hasCi, detail: hasCi ? 'CI workflow/config detected.' : 'No CI workflow detected.' },
    { label: 'Package/build config', score: hasPackage ? 10 : 0, max: 10, ok: hasPackage, detail: hasPackage ? 'Build/package config detected.' : 'No common package/build config detected.' },
    { label: 'Environment template', score: hasEnvExample ? 5 : 0, max: 5, ok: hasEnvExample, detail: hasEnvExample ? '.env.example detected.' : 'No .env.example detected.' },
    { label: 'Containerization', score: hasDocker ? 5 : 0, max: 5, ok: hasDocker, detail: hasDocker ? 'Docker config detected.' : 'No Docker config detected.' },
    { label: 'Recent maintenance', score: recentlyUpdated ? 10 : 3, max: 10, ok: recentlyUpdated, detail: recentDays === null ? 'Update date unknown.' : `Last updated ${recentDays} day(s) ago.` },
  ];

  const total = clamp(checks.reduce((sum, c) => sum + c.score, 0), 0, 100);
  const grade = total >= 90 ? 'A' : total >= 80 ? 'B' : total >= 70 ? 'C' : total >= 60 ? 'D' : 'F';
  const recommendations = checks.filter((c) => !c.ok).map((c) => `Improve: ${c.label}. ${c.detail}`);

  return {
    source: 'heuristic',
    repository: { fullName: repo.fullName, url: snapshot.canonicalUrl, defaultBranch: repo.defaultBranch },
    score: total,
    grade,
    checks,
    recommendations: recommendations.slice(0, 8),
    summary: `${repo.fullName} scored ${total}/100 (${grade}) based on repository metadata and structure signals.`,
  };
};


const SECURITY_RULES = [
  { id: 'hardcoded-secret', re: /\b(api[_-]?key|secret|password|token)\b\s*[:=]\s*['"][^'"]{6,}['"]/gi, severity: 'high', message: 'Possible hardcoded secret.' },
  { id: 'eval', re: /\beval\s*\(|new Function\s*\(/g, severity: 'high', message: 'Dynamic code execution (eval/new Function).' },
  { id: 'sql-concat', re: /(SELECT|INSERT|UPDATE|DELETE).{0,80}(\+|\$\{)/gi, severity: 'high', message: 'Possible SQL query string concatenation.' },
  { id: 'dangerous-html', re: /dangerouslySetInnerHTML|innerHTML\s*=/g, severity: 'medium', message: 'Potential XSS sink (raw HTML injection).' },
  { id: 'child-process', re: /\b(exec\(|execSync\(|spawn\(|spawnSync\(|child_process)\b/g, severity: 'medium', message: 'Process execution detected; validate inputs.' },
  { id: 'insecure-http', re: /http:\/\/[^\s'"`)]+/g, severity: 'low', message: 'Insecure http:// URL found.' },
  { id: 'weak-crypto', re: /\b(md5|sha1)\b/gi, severity: 'medium', message: 'Weak hash algorithm reference (MD5/SHA1).' },
  { id: 'cors-star', re: /origin\s*:\s*['"]\*['"]|Access-Control-Allow-Origin\s*[:=]\s*['"]\*['"]/g, severity: 'medium', message: 'Wildcard CORS detected.' },
];

const scanContent = (content, filePath, rules = SECURITY_RULES) => {
  const findings = [];
  const lines = (content || '').split(/\r?\n/);
  for (const rule of rules) {
    rule.re.lastIndex = 0;
    let match;
    while ((match = rule.re.exec(content)) !== null) {
      const line = content.slice(0, match.index).split(/\r?\n/).length;
      findings.push({
        severity: rule.severity,
        rule: rule.id,
        message: rule.message,
        filePath,
        line,
        snippet: (lines[line - 1] || '').trim().slice(0, 200),
      });
      if (findings.length >= 100) return findings;
    }
  }
  return findings;
};

export const securityScan = async ({ repoUrl, filePath }) => {
  const snapshot = await fetchRepoSnapshot(repoUrl);
  const targets = [];
  if (filePath) {
    const fileRes = await fetchRepoFile({ repoUrl, filePath });
    targets.push(fileRes.file);
  } else {
    const candidatePaths = (snapshot.tree || [])
      .filter((t) => t.type === 'blob')
      .map((t) => t.path)
      .filter((p) => /\.(js|jsx|ts|tsx|mjs|cjs|py|go|java|rb|php|cs|html)$/i.test(p))
      .filter((p) => !/node_modules|dist\/|build\/|\.min\./i.test(p))
      .slice(0, 5);
    for (const p of candidatePaths) {
      try {
        const fileRes = await fetchRepoFile({ repoUrl, filePath: p });
        targets.push(fileRes.file);
      } catch {
        // skip unreadable files
      }
    }
  }

  const findings = [];
  for (const file of targets) {
    findings.push(...scanContent(file.content || '', file.path));
  }

  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  const riskScore = clamp(100 - (counts.high * 15 + counts.medium * 7 + counts.low * 2), 0, 100);

  return {
    source: 'heuristic',
    repository: { fullName: snapshot.repository.fullName, url: snapshot.canonicalUrl },
    scannedFiles: targets.map((t) => ({ path: t.path, size: t.size })),
    summary: `Scanned ${targets.length} file(s). Found ${findings.length} potential security issue(s).`,
    riskScore,
    counts,
    findings: findings.slice(0, 100),
  };
};

export const codeReview = async ({ repoUrl, filePath }) => {
  if (!filePath) throw new HttpError(400, 'filePath is required.');
  const { file, repository, canonicalUrl, branch } = await fetchRepoFile({ repoUrl, filePath });
  const securityFindings = scanContent(file.content || '', file.path);
  const lines = (file.content || '').split(/\r?\n/);
  const longLines = lines
    .map((l, i) => ({ line: i + 1, length: l.length }))
    .filter((l) => l.length > 140)
    .slice(0, 5);

  const suggestions = [];
  if (securityFindings.some((f) => f.rule === 'console-log')) {
    suggestions.push({
      title: 'Remove debug logging',
      filePath: file.path,
      before: "console.log('debug', value);",
      after: "// Use a structured logger at appropriate level (debug/info) and avoid logging sensitive data.",
      reason: 'Prevents noisy logs and accidental data leakage.',
    });
  }
  if (securityFindings.some((f) => f.rule === 'hardcoded-secret')) {
    suggestions.push({
      title: 'Move secret to environment variable',
      filePath: file.path,
      before: "const apiKey = 'sk_live_xxxxx';",
      after: "const apiKey = process.env.API_KEY;\nif (!apiKey) throw new Error('API_KEY is required');",
      reason: 'Secrets must not be committed in source code.',
    });
  }
  if (longLines.length > 0) {
    suggestions.push({
      title: 'Break up long lines',
      filePath: file.path,
      before: 'const result = veryLongExpression(/* ... */); // > 140 chars',
      after: 'const result = veryLongExpression(\n  /* split arguments for readability */\n);',
      reason: 'Improves readability and reviewability.',
    });
  }
  if (suggestions.length === 0) {
    suggestions.push({
      title: 'Add explicit input/error handling where needed',
      filePath: file.path,
      before: 'const data = await fetchData(input);\nreturn data.value;',
      after: 'if (!input) throw new Error("input is required");\nconst data = await fetchData(input);\nif (!data || typeof data.value !== "string") {\n  throw new Error("Unexpected response shape");\n}\nreturn data.value;',
      reason: 'Defensive checks make failures easier to diagnose.',
    });
  }

  return {
    source: 'heuristic',
    repository: { fullName: repository.fullName, url: canonicalUrl, branch },
    file: { path: file.path, size: file.size, url: file.url, truncated: file.truncated },
    summary: `Code review completed for ${file.path}. Found ${securityFindings.length} potential issue(s) and ${suggestions.length} suggestion(s).`,
    quality: {
      lines: lines.length,
      nonEmptyLines: lines.filter((l) => l.trim()).length,
      longLineCount: longLines.length,
    },
    findings: securityFindings.slice(0, 50),
    suggestions,
  };
};

export const getKnowledgeGraph = async ({ repoUrl }) => {
  const snapshot = await fetchRepoSnapshot(repoUrl);
  const tree = snapshot.tree || [];
  const nodes = [];
  const edges = [];
  const addNode = (id, label, type, meta = {}) => {
    if (nodes.some((n) => n.id === id)) return;
    nodes.push({ id, label, type, ...meta });
  };
  const addEdge = (source, target, label = 'contains') => {
    if (!source || !target || source === target) return;
    const key = `${source}|${target}|${label}`;
    if (edges.some((e) => `${e.source}|${e.target}|${e.label}` === key)) return;
    edges.push({ source, target, label });
  };

  const repoId = `repo:${snapshot.repository.fullName}`;
  addNode(repoId, snapshot.repository.fullName, 'repo');

  const topDirs = Array.from(new Set(tree.map((t) => t.path.split('/')[0]).filter(Boolean))).slice(0, 20);
  for (const dir of topDirs) {
    const id = `dir:${dir}`;
    addNode(id, dir, 'directory');
    addEdge(repoId, id, 'contains');
  }

  for (const file of (snapshot.keyFiles || []).slice(0, 20)) {
    const id = `file:${file}`;
    addNode(id, file, 'file');
    const top = file.split('/')[0];
    if (topDirs.includes(top)) addEdge(`dir:${top}`, id, 'contains');
    else addEdge(repoId, id, 'contains');
  }

  for (const lang of (snapshot.languages || []).slice(0, 6)) {
    const id = `lang:${lang.name}`;
    addNode(id, `${lang.name} (${lang.percent}%)`, 'language');
    addEdge(repoId, id, 'uses');
  }

  // Try to enrich with package.json dependencies (real data)
  const packagePath = (snapshot.tree || []).find((t) => t.path === 'package.json' || t.path.endsWith('/package.json'))?.path;
  if (packagePath) {
    try {
      const pkgFile = await fetchRepoFile({ repoUrl, filePath: packagePath });
      const pkg = JSON.parse(pkgFile.file.content || '{}');
      const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }).slice(0, 12);
      for (const dep of deps) {
        const id = `dep:${dep}`;
        addNode(id, dep, 'dependency');
        addEdge(repoId, id, 'depends_on');
      }
    } catch {
      // ignore package parsing/fetch issues
    }
  }

  return {
    source: 'heuristic',
    repository: { fullName: snapshot.repository.fullName, url: snapshot.canonicalUrl },
    stats: { nodes: nodes.length, edges: edges.length },
    nodes: nodes.slice(0, 120),
    edges: edges.slice(0, 200),
  };
};

export const getCommitIntelligence = async ({ repoUrl }) => {
  const { commits, canonicalUrl, owner, repo } = await fetchRepoCommits({ repoUrl, perPage: 20 });
  const byAuthor = {};
  let bugFixes = 0;
  let features = 0;
  let docs = 0;
  let chores = 0;
  const recent = commits.slice(0, 20).map((c) => {
    const msg = c.message || '';
    const lower = msg.toLowerCase();
    if (/\b(fix|bug|hotfix|patch)\b/.test(lower)) bugFixes += 1;
    else if (/\b(feat|feature|add|implement)\b/.test(lower)) features += 1;
    else if (/\b(doc|readme)\b/.test(lower)) docs += 1;
    else if (/\b(chore|refactor|ci|build|deps)\b/.test(lower)) chores += 1;
    byAuthor[c.author] = (byAuthor[c.author] || 0) + 1;
    return { ...c, message: msg.split('\n')[0].slice(0, 140) };
  });

  const topAuthors = Object.entries(byAuthor)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));

  return {
    source: 'heuristic',
    repository: { fullName: `${owner}/${repo}`, url: canonicalUrl },
    summary: `Analyzed ${recent.length} recent commits. Feature-related: ${features}, fixes: ${bugFixes}, docs: ${docs}, chores/refactors: ${chores}.`,
    stats: { total: recent.length, features, bugFixes, docs, chores },
    topAuthors,
    commits: recent,
  };
};

export const generateTests = async ({ repoUrl, filePath }) => {
  if (!filePath) throw new HttpError(400, 'filePath is required.');
  const { file, repository, canonicalUrl, branch } = await fetchRepoFile({ repoUrl, filePath });
  const symbols = extractSymbols(file.content || '');
  const isReact = /\.(jsx|tsx)$/.test(file.path) || /from\s+['"]react['"]/.test(file.content || '');
  const isApi = /express|router|req,\s*res|Request|Response/.test(file.content || '');
  const baseName = file.path.split('/').pop().replace(/\.[^.]+$/, '');

  let testCode = '';
  if (isReact) {
    testCode = `import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import ${baseName} from './${baseName}';

describe('${baseName}', () => {
  it('renders without crashing', () => {
    render(<${baseName} />);
    // Replace with a real assertion based on component output
    expect(document.body).toBeTruthy();
  });
});
`;
  } else if (isApi) {
    testCode = `import { describe, it, expect } from 'vitest';
// import request from 'supertest';
// import { createApp } from '../app.js';

describe('${baseName} API', () => {
  it('returns a success response for a valid request', async () => {
    // const app = createApp();
    // const res = await request(app).get('/api/health');
    // expect(res.status).toBe(200);
    expect(true).toBe(true);
  });

  it('rejects invalid input', async () => {
    // Add a request with invalid body and assert 400 response
    expect(true).toBe(true);
  });
});
`;
  } else {
    const symbolNames = symbols.length ? symbols.map((s) => s.name).slice(0, 3) : [baseName];
    testCode = `import { describe, it, expect } from 'vitest';
// import { ${symbolNames.join(', ')} } from './${baseName}';

describe('${baseName}', () => {
${symbolNames.map((name) => `  it('handles expected behavior for ${name}', () => {
    // Arrange
    // const input = ...;

    // Act
    // const result = ${name}(input);

    // Assert
    // expect(result).toEqual(expected);
    expect(true).toBe(true);
  });`).join('\n\n')}
});
`;
  }

  const cases = [
    { name: 'Happy path', description: `Valid input produces expected output for ${baseName}.` },
    { name: 'Invalid input', description: 'Invalid/missing input is rejected or handled safely.' },
    { name: 'Edge case', description: 'Boundary values and empty states behave correctly.' },
  ];
  if (symbols.length) cases.push({ name: 'Symbol coverage', description: `Cover key symbols: ${symbols.slice(0, 5).map((s) => s.name).join(', ')}.` });

  return {
    source: 'heuristic',
    repository: { fullName: repository.fullName, url: canonicalUrl, branch },
    file: { path: file.path, size: file.size, url: file.url, truncated: file.truncated },
    summary: `Generated a starter test plan and test scaffold for ${file.path}.`,
    cases,
    testCode,
  };
};

export const runWorkflow = async ({ repoUrl, filePath }) => {
  const [analysis, health, commits] = await Promise.all([
    fetchRepoSnapshot(repoUrl).then(async (snapshot) => {
      const summary = await summarizeSnapshot(snapshot);
      return { repository: snapshot.repository.fullName, summary: summary.summary, source: summary.source };
    }),
    getHealthScore({ repoUrl }),
    getCommitIntelligence({ repoUrl }),
  ]);

  let codeReviewResult = null;
  let securityResult = null;
  if (filePath) {
    [codeReviewResult, securityResult] = await Promise.all([
      codeReview({ repoUrl, filePath }),
      securityScan({ repoUrl, filePath }),
    ]);
  } else {
    securityResult = await securityScan({ repoUrl });
  }

  const steps = [
    { id: 'analyze', title: 'Repository Analysis', status: 'done', output: analysis.summary },
    { id: 'health', title: 'Health Score', status: 'done', output: `Score ${health.score}/100 (${health.grade})` },
    { id: 'commits', title: 'Commit Intelligence', status: 'done', output: commits.summary },
    { id: 'security', title: 'Security Scan', status: 'done', output: securityResult.summary },
    { id: 'review', title: 'AI Code Review', status: codeReviewResult ? 'done' : 'skipped', output: codeReviewResult ? codeReviewResult.summary : 'Skipped (no file selected).' },
  ];

  return {
    source: 'heuristic',
    repository: { fullName: analysis.repository, url: (await fetchRepoSnapshot(repoUrl)).canonicalUrl },
    summary: 'Multi-agent workflow completed using repository data and heuristic analysis agents.',
    steps,
    results: { health, commits, security: securityResult, codeReview: codeReviewResult },
  };
};
