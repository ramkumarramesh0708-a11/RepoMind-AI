import {
  chatAboutRepo,
  explainCode,
  findBugs,
  generateArchitecture,
  generateDocs,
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
