import { fetchRepoSnapshot } from './repoService.js';
import { summarizeSnapshot } from './summaryService.js';

const isSelectableSourceFile = (path) => {
  if (!path || typeof path !== 'string') return false;
  if (path.startsWith('node_modules/') || path.startsWith('dist/') || path.startsWith('build/')) return false;
  return /\.(js|jsx|ts|tsx|mjs|cjs|py|java|go|rs|rb|php|cs|cpp|c|h|hpp|json|md|yml|yaml|toml|sql|sh|css|scss|html)$/i.test(path);
};

export const analyzeRepository = async ({ repoUrl }) => {
  const snapshot = await fetchRepoSnapshot(repoUrl);
  const analysis = await summarizeSnapshot(snapshot);

  const files = (snapshot.tree || [])
    .filter((item) => item.type === 'blob' && isSelectableSourceFile(item.path))
    .map((item) => item.path)
    .slice(0, 300);

  return {
    repository: {
      ...snapshot.repository,
      owner: snapshot.owner,
      repo: snapshot.repo,
      url: snapshot.canonicalUrl,
    },
    languages: snapshot.languages,
    keyFiles: snapshot.keyFiles,
    files,
    readme: {
      excerpt: snapshot.readme,
      available: Boolean(snapshot.readme),
    },
    analysis,
    meta: {
      analyzedAt: new Date().toISOString(),
      treeItemsScanned: snapshot.treeCount,
    },
  };
};
