import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const buildHeuristicSummary = (snapshot) => {
  const { repository, languages, keyFiles, readme } = snapshot;
  const langNames = languages.slice(0, 4).map((l) => l.name);
  const primaryStack = langNames.length > 0 ? langNames.join(', ') : 'not detected';

  const summaryParts = [];
  summaryParts.push(
    `${repository.fullName} is a ${repository.fork ? 'forked ' : ''}GitHub repository${repository.description ? ` described as: "${repository.description}".` : '.'}`,
  );
  summaryParts.push(`Primary languages: ${primaryStack}.`);
  if (repository.license) {
    summaryParts.push(`License: ${repository.license}.`);
  }
  if (repository.archived) {
    summaryParts.push('This repository is archived (read-only).');
  }

  const hasPackageJson = keyFiles.includes('package.json');
  const hasServer = keyFiles.some((p) => p.startsWith('server/'));
  const hasClient = keyFiles.some((p) => p.startsWith('client/'));
  const hasSrc = keyFiles.some((p) => p.startsWith('src/'));
  const hasDocker = keyFiles.includes('Dockerfile') || keyFiles.includes('docker-compose.yml') || keyFiles.includes('docker-compose.yaml');
  const hasTests = keyFiles.some((p) => p.startsWith('tests/') || p.includes('test'));

  const structureHints = [];
  if (hasClient && hasServer) structureHints.push('a split client/server layout');
  else if (hasSrc) structureHints.push('a source-driven layout (`src/`)');
  if (hasPackageJson) structureHints.push('Node.js package configuration');
  if (hasDocker) structureHints.push('Docker configuration');
  if (hasTests) structureHints.push('test-related files');
  if (structureHints.length > 0) {
    summaryParts.push(`Notable structure signals: ${structureHints.join(', ')}.`);
  }

  const readmeHint = readme
    ? 'A README is present and was used for context.'
    : 'No README content was detected; analysis is based on metadata and file structure.';
  summaryParts.push(readmeHint);

  const nextSteps = [];
  nextSteps.push('Read the README and package/build config to confirm how to run the project locally.');
  if (hasPackageJson) nextSteps.push('Inspect scripts in `package.json` and install dependencies with the project’s package manager.');
  if (hasClient && hasServer) nextSteps.push('Start backend and frontend separately and verify the API contract between them.');
  if (!hasTests) nextSteps.push('Add or locate tests before making behavioral changes.');
  nextSteps.push('Review key entry points and configuration files to understand runtime flow and environment requirements.');

  return {
    source: 'heuristic',
    summary: summaryParts.join(' '),
    highlights: [
      `Stars: ${repository.stars} | Forks: ${repository.forks} | Open issues: ${repository.openIssues}`,
      `Default branch: ${repository.defaultBranch}`,
      `Detected key files: ${keyFiles.slice(0, 6).join(', ') || 'none detected'}`,
    ],
    nextSteps: nextSteps.slice(0, 5),
  };
};

const extractResponseText = (payload) => {
  if (!payload || !Array.isArray(payload.output)) return '';
  const texts = [];
  for (const item of payload.output) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === 'output_text' && typeof part.text === 'string') {
        texts.push(part.text);
      }
    }
  }
  return texts.join('\n').trim();
};

const tryOpenAiSummary = async (snapshot) => {
  if (!env.openAiApiKey) return null;

  const prompt = {
    repository: snapshot.repository,
    languages: snapshot.languages.slice(0, 8),
    keyFiles: snapshot.keyFiles.slice(0, 20),
    readmeExcerpt: snapshot.readme.slice(0, 4000),
  };

  const body = {
    model: env.openAiModel,
    input: [
      {
        role: 'system',
        content: [
          {
            type: 'input_text',
            text: 'You are RepoMind AI. Summarize a GitHub repository for a developer. Return strict JSON with keys: summary (string), highlights (string[]), nextSteps (string[]). Be concrete and avoid guessing.',
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: `Analyze this repository snapshot:\n${JSON.stringify(prompt)}`,
          },
        ],
      },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: 'repo_analysis',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            summary: { type: 'string' },
            highlights: { type: 'array', items: { type: 'string' } },
            nextSteps: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'highlights', 'nextSteps'],
        },
      },
    },
  };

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
  if (!text) {
    throw new Error('OpenAI response did not contain text output.');
  }

  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed.summary !== 'string' || !Array.isArray(parsed.highlights) || !Array.isArray(parsed.nextSteps)) {
    throw new Error('OpenAI response JSON did not match expected shape.');
  }

  return {
    source: 'openai',
    summary: parsed.summary,
    highlights: parsed.highlights.filter((x) => typeof x === 'string').slice(0, 8),
    nextSteps: parsed.nextSteps.filter((x) => typeof x === 'string').slice(0, 8),
  };
};

export const summarizeSnapshot = async (snapshot) => {
  if (env.openAiApiKey) {
    try {
      const aiSummary = await tryOpenAiSummary(snapshot);
      if (aiSummary) return aiSummary;
    } catch (error) {
      // Fallback keeps the product usable when AI is unavailable/misconfigured.
      logger.warn({ err: { message: error.message } }, 'AI summary failed; using heuristic summary');
    }
  }
  return buildHeuristicSummary(snapshot);
};
