import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { HttpError } from '../utils/httpError.js';
import { fetchRepoFile, fetchRepoSnapshot } from './repoService.js';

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
