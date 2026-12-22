import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_WEB_BASE = 'https://github.com';

const buildHeaders = () => {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'RepoMind-AI',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (env.githubToken) {
    headers.Authorization = `Bearer ${env.githubToken}`;
  }
  return headers;
};

const parseJsonSafe = async (response) => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const githubRequest = async (path) => {
  const response = await fetch(`${GITHUB_API_BASE}${path}`, {
    headers: buildHeaders(),
  });

  if (response.ok) {
    return response.json();
  }

  const body = await parseJsonSafe(response);
  const apiMessage = body && typeof body.message === 'string' ? body.message : '';

  if (response.status === 404) {
    throw new HttpError(404, 'Repository not found on GitHub. Check the owner/repo name.');
  }
  if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
    throw new HttpError(429, 'GitHub API rate limit exceeded. Try again later or configure GITHUB_TOKEN on the server.');
  }
  if (response.status === 401) {
    throw new HttpError(502, 'GitHub API authentication failed. Check server GITHUB_TOKEN configuration.');
  }

  throw new HttpError(502, `GitHub API request failed (${response.status})${apiMessage ? `: ${apiMessage}` : ''}`);
};

export const parseGitHubRepoUrl = (input) => {
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new HttpError(400, 'Invalid repository URL.');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new HttpError(400, 'Repository URL must use http or https.');
  }

  const host = url.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new HttpError(400, 'Only GitHub repository URLs are supported (https://github.com/owner/repo).');
  }

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new HttpError(400, 'Repository URL must include owner and repo (https://github.com/owner/repo).');
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');

  const namePattern = /^[A-Za-z0-9._-]+$/;
  if (!namePattern.test(owner) || !namePattern.test(repo)) {
    throw new HttpError(400, 'Repository owner or name contains unsupported characters.');
  }

  return {
    owner,
    repo,
    canonicalUrl: `${GITHUB_WEB_BASE}/${owner}/${repo}`,
  };
};

export const getRepository = async ({ owner, repo }) => {
  return githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
};

export const getCommits = async ({ owner, repo, perPage = 20 }) => {
  const safePerPage = Math.min(Math.max(Number(perPage) || 20, 1), 30);
  const data = await githubRequest(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=${safePerPage}`,
  );
  if (!Array.isArray(data)) return [];
  return data.map((item) => ({
    sha: item.sha,
    shortSha: typeof item.sha === 'string' ? item.sha.slice(0, 7) : '',
    message: item.commit?.message || '',
    author: item.commit?.author?.name || item.author?.login || 'Unknown',
    date: item.commit?.author?.date || null,
    url: item.html_url || null,
  }));
};

export const getLanguages = async ({ owner, repo }) => {
  return githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/languages`);
};

export const getReadme = async ({ owner, repo }) => {
  const response = await fetch(`${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`, {
    headers: {
      ...buildHeaders(),
      Accept: 'application/vnd.github.raw+json',
    },
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    // README is helpful but non-critical; don't fail the whole analysis.
    return null;
  }

  const text = await response.text();
  return typeof text === 'string' ? text : null;
};

export const getRepoTree = async ({ owner, repo, branch }) => {
  const safeBranch = encodeURIComponent(branch);
  const response = await fetch(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${safeBranch}?recursive=1`,
    { headers: buildHeaders() },
  );

  if (!response.ok) {
    return [];
  }

  const data = await parseJsonSafe(response);
  if (!data || !Array.isArray(data.tree)) {
    return [];
  }

  // Limit to avoid huge payloads; enough for structural understanding.
  return data.tree.slice(0, 500).map((item) => ({
    path: item.path,
    type: item.type,
    size: item.size ?? null,
  }));
};

const MAX_FILE_BYTES = 120_000;

export const getFileContent = async ({ owner, repo, branch, filePath }) => {
  if (!filePath || typeof filePath !== 'string') {
    throw new HttpError(400, 'File path is required.');
  }
  const normalizedPath = filePath.replace(/^\/+/, '').replace(/\\/g, '/');
  if (normalizedPath.includes('..') || normalizedPath.includes('\0')) {
    throw new HttpError(400, 'Invalid file path.');
  }

  // Use contents API to get metadata/size and base64 content when small.
  const pathEncoded = normalizedPath.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${pathEncoded}?ref=${encodeURIComponent(branch)}`,
    { headers: buildHeaders() },
  );

  if (response.status === 404) {
    throw new HttpError(404, `File not found: ${normalizedPath}`);
  }
  if (!response.ok) {
    const body = await parseJsonSafe(response);
    const apiMessage = body && typeof body.message === 'string' ? body.message : '';
    throw new HttpError(502, `GitHub API request failed (${response.status})${apiMessage ? `: ${apiMessage}` : ''}`);
  }

  const data = await response.json();
  if (!data || data.type !== 'file') {
    throw new HttpError(400, 'Requested path is not a file.');
  }
  if (typeof data.size === 'number' && data.size > MAX_FILE_BYTES) {
    // Fetch raw via git blob isn't available without auth sometimes; use raw.githubusercontent with range-like truncation by download.
    // Fall back to truncated message.
    return {
      path: data.path || normalizedPath,
      size: data.size,
      truncated: true,
      content: `[File too large to load fully (${data.size} bytes). Showing metadata only.]`,
      sha: data.sha || null,
      url: data.html_url || null,
    };
  }

  let content = '';
  if (data.encoding === 'base64' && typeof data.content === 'string') {
    content = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf-8');
  } else if (typeof data.content === 'string') {
    content = data.content;
  } else {
    content = '';
  }

  // Guard against binary/huge decoded content.
  const truncated = content.length > MAX_FILE_BYTES;
  if (truncated) {
    content = `${content.slice(0, MAX_FILE_BYTES)}\n...[truncated]`;
  }

  return {
    path: data.path || normalizedPath,
    size: data.size ?? content.length,
    truncated,
    content,
    sha: data.sha || null,
    url: data.html_url || null,
  };
};
