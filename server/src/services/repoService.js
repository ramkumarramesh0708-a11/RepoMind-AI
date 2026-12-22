import {
  getCommits,
  getFileContent,
  getLanguages,
  getReadme,
  getRepoTree,
  getRepository,
  parseGitHubRepoUrl,
} from '../integrations/githubClient.js';

const truncate = (text, maxLength) => {
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength).trim()}\n...[truncated]`;
};

const normalizeLanguages = (languages) => {
  const entries = Object.entries(languages || {});
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([name, bytes]) => ({
      name,
      bytes,
      percent: total > 0 ? Number(((bytes / total) * 100).toFixed(1)) : 0,
    }));
};

const pickKeyFiles = (tree) => {
  const importantNames = new Set([
    'README.md',
    'readme.md',
    'package.json',
    'pnpm-workspace.yaml',
    'yarn.lock',
    'package-lock.json',
    'Dockerfile',
    'docker-compose.yml',
    'docker-compose.yaml',
    '.env.example',
    'tsconfig.json',
    'vite.config.ts',
    'vite.config.js',
    'next.config.js',
    'next.config.mjs',
    'webpack.config.js',
    'pyproject.toml',
    'requirements.txt',
    'go.mod',
    'Cargo.toml',
    'pom.xml',
    'build.gradle',
    'Makefile',
  ]);

  const importantPaths = [];
  const topLevelDirs = new Set();
  const topLevelFiles = [];

  for (const item of tree) {
    if (!item.path || item.path.includes('node_modules/')) continue;

    const parts = item.path.split('/');
    if (parts.length === 1) {
      if (item.type === 'tree') topLevelDirs.add(item.path);
      if (item.type === 'blob') topLevelFiles.push(item.path);
    }

    const base = parts[parts.length - 1];
    if (item.type === 'blob' && (importantNames.has(base) || importantNames.has(item.path))) {
      importantPaths.push(item.path);
    }
  }

  // Include a few top-level source dirs/files for orientation.
  const preferredDirs = ['src', 'client', 'server', 'app', 'api', 'apps', 'packages', 'lib', 'tests', 'docs'];
  for (const dir of preferredDirs) {
    if (topLevelDirs.has(dir)) importantPaths.push(`${dir}/`);
  }
  for (const file of topLevelFiles.slice(0, 8)) {
    importantPaths.push(file);
  }

  return Array.from(new Set(importantPaths)).slice(0, 20);
};

const mapSnapshot = ({ owner, repo, canonicalUrl, repository, languages, readme, tree }) => ({
  owner,
  repo,
  canonicalUrl,
  repository: {
    name: repository.name,
    fullName: repository.full_name,
    description: repository.description || '',
    defaultBranch: repository.default_branch || 'main',
    language: repository.language || null,
    stars: repository.stargazers_count ?? 0,
    forks: repository.forks_count ?? 0,
    openIssues: repository.open_issues_count ?? 0,
    topics: Array.isArray(repository.topics) ? repository.topics.slice(0, 12) : [],
    license: repository.license?.spdx_id || repository.license?.name || null,
    updatedAt: repository.updated_at || null,
    homepage: repository.homepage || null,
    archived: Boolean(repository.archived),
    fork: Boolean(repository.fork),
  },
  languages: normalizeLanguages(languages),
  keyFiles: pickKeyFiles(tree),
  readme: truncate(readme || '', 6000),
  treeCount: tree.length,
  tree: tree.map((item) => ({ path: item.path, type: item.type, size: item.size ?? null })),
});

export const fetchRepoSnapshot = async (repoUrl) => {
  const { owner, repo, canonicalUrl } = parseGitHubRepoUrl(repoUrl);

  const repository = await getRepository({ owner, repo });
  const [languages, readme, tree] = await Promise.all([
    getLanguages({ owner, repo }),
    getReadme({ owner, repo }),
    getRepoTree({ owner, repo, branch: repository.default_branch || 'main' }),
  ]);

  return mapSnapshot({ owner, repo, canonicalUrl, repository, languages, readme, tree });
};

export const fetchRepoFile = async ({ repoUrl, filePath }) => {
  const { owner, repo, canonicalUrl } = parseGitHubRepoUrl(repoUrl);
  const repository = await getRepository({ owner, repo });
  const branch = repository.default_branch || 'main';
  const file = await getFileContent({ owner, repo, branch, filePath });
  return {
    owner,
    repo,
    canonicalUrl,
    branch,
    repository: { fullName: repository.full_name, defaultBranch: branch },
    file,
  };
};

export const fetchRepoCommits = async ({ repoUrl, perPage = 20 }) => {
  const { owner, repo, canonicalUrl } = parseGitHubRepoUrl(repoUrl);
  const commits = await getCommits({ owner, repo, perPage });
  return { owner, repo, canonicalUrl, commits };
};
