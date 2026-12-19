import { Router } from 'express';
import { z } from 'zod';
import { analyzeRepoHandler } from '../controllers/analyzeController.js';
import { validateBody } from '../middlewares/validate.js';

const router = Router();

const analyzeSchema = z.object({
  repoUrl: z.string().trim().min(1, 'Repository URL is required').max(500, 'Repository URL is too long'),
});

router.post('/analyze', validateBody(analyzeSchema), analyzeRepoHandler);

export default router;
