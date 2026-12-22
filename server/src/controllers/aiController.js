import {
  chatAboutRepo,
  codeReview,
  explainCode,
  findBugs,
  generateArchitecture,
  generateDocs,
  generateTests,
  getCommitIntelligence,
  getHealthScore,
  getKnowledgeGraph,
  runWorkflow,
  securityScan,
} from '../services/aiService.js';
import { fetchRepoFile } from '../services/repoService.js';

export const explainHandler = async (req, res, next) => {
  try {
    const data = await explainCode(req.body);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
};

export const bugsHandler = async (req, res, next) => {
  try {
    const data = await findBugs(req.body);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
};

export const architectureHandler = async (req, res, next) => {
  try {
    const data = await generateArchitecture(req.body);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
};

export const docsHandler = async (req, res, next) => {
  try {
    const data = await generateDocs(req.body);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
};

export const chatHandler = async (req, res, next) => {
  try {
    const data = await chatAboutRepo(req.body);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
};

export const fileHandler = async (req, res, next) => {
  try {
    const data = await fetchRepoFile(req.body);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
};
export const healthScoreHandler = async (req, res, next) => { try { res.status(200).json({ data: await getHealthScore(req.body) }); } catch (e) { next(e); } };
export const codeReviewHandler = async (req, res, next) => { try { res.status(200).json({ data: await codeReview(req.body) }); } catch (e) { next(e); } };
export const knowledgeGraphHandler = async (req, res, next) => { try { res.status(200).json({ data: await getKnowledgeGraph(req.body) }); } catch (e) { next(e); } };
export const workflowHandler = async (req, res, next) => { try { res.status(200).json({ data: await runWorkflow(req.body) }); } catch (e) { next(e); } };
export const securityScanHandler = async (req, res, next) => { try { res.status(200).json({ data: await securityScan(req.body) }); } catch (e) { next(e); } };
export const commitsHandler = async (req, res, next) => { try { res.status(200).json({ data: await getCommitIntelligence(req.body) }); } catch (e) { next(e); } };
export const testsHandler = async (req, res, next) => { try { res.status(200).json({ data: await generateTests(req.body) }); } catch (e) { next(e); } };
