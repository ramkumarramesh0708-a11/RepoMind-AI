import { analyzeRepository } from '../services/analyzeService.js';

export const analyzeRepoHandler = async (req, res, next) => {
  try {
    const result = await analyzeRepository({ repoUrl: req.body.repoUrl });
    res.status(200).json({ data: result });
  } catch (error) {
    next(error);
  }
};
