const DEFAULT_ERROR_MESSAGE = 'Something went wrong. Please try again.';

const parseErrorMessage = async (response) => {
  try {
    const data = await response.json();
    if (data?.error?.message) return data.error.message;
    if (typeof data?.message === 'string') return data.message;
  } catch {
    // Ignore JSON parse errors and fall back to status text.
  }
  return response.statusText || DEFAULT_ERROR_MESSAGE;
};

async function postJson(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const message = await parseErrorMessage(response);
    throw new Error(message);
  }

  const payload = await response.json();
  if (!payload || !payload.data) {
    throw new Error('Unexpected server response.');
  }
  return payload.data;
}

export async function analyzeRepository(repoUrl) {
  return postJson('/api/analyze', { repoUrl });
}

export async function explainCode(repoUrl, filePath) {
  return postJson('/api/ai/explain', { repoUrl, filePath });
}

export async function findBugs(repoUrl, filePath) {
  return postJson('/api/ai/bugs', { repoUrl, filePath });
}

export async function generateArchitecture(repoUrl) {
  return postJson('/api/ai/architecture', { repoUrl });
}

export async function generateDocs(repoUrl) {
  return postJson('/api/ai/docs', { repoUrl });
}

export async function chatAboutRepo(repoUrl, message, history = []) {
  return postJson('/api/ai/chat', { repoUrl, message, history });
}

export async function getHealthScore(repoUrl) { return postJson('/api/ai/health-score', { repoUrl }); }
export async function getCodeReview(repoUrl, filePath) { return postJson('/api/ai/code-review', { repoUrl, filePath }); }
export async function getKnowledgeGraph(repoUrl) { return postJson('/api/ai/knowledge-graph', { repoUrl }); }
export async function runWorkflow(repoUrl, filePath) { return postJson('/api/ai/workflow', filePath ? { repoUrl, filePath } : { repoUrl }); }
export async function getSecurityScan(repoUrl, filePath) { return postJson('/api/ai/security-scan', filePath ? { repoUrl, filePath } : { repoUrl }); }
export async function getCommitIntelligence(repoUrl) { return postJson('/api/ai/commits', { repoUrl }); }
export async function generateTests(repoUrl, filePath) { return postJson('/api/ai/tests', { repoUrl, filePath }); }
