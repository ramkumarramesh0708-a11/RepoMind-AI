import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../middlewares/validate.js';
import {
  architectureHandler,
  bugsHandler,
  chatHandler,
  codeReviewHandler,
  commitsHandler,
  docsHandler,
  explainHandler,
  fileHandler,
  healthScoreHandler,
  knowledgeGraphHandler,
  securityScanHandler,
  testsHandler,
  workflowHandler,
} from '../controllers/aiController.js';

const router = Router();

const repoUrlSchema = z.object({
  repoUrl: z.string().trim().min(1, 'Repository URL is required').max(500),
});

const fileSchema = repoUrlSchema.extend({
  filePath: z.string().trim().min(1, 'filePath is required').max(500),
});

const optionalFileSchema = repoUrlSchema.extend({
  filePath: z.string().trim().min(1).max(500).optional(),
});

const chatSchema = repoUrlSchema.extend({
  message: z.string().trim().min(1, 'Message is required').max(4000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(4000),
      }),
    )
    .max(20)
    .optional()
    .default([]),
});

router.post('/ai/explain', validateBody(fileSchema), explainHandler);
router.post('/ai/bugs', validateBody(fileSchema), bugsHandler);
router.post('/ai/architecture', validateBody(repoUrlSchema), architectureHandler);
router.post('/ai/docs', validateBody(repoUrlSchema), docsHandler);
router.post('/ai/chat', validateBody(chatSchema), chatHandler);
router.post('/repo/file', validateBody(fileSchema), fileHandler);

// Premium workspace features
router.post('/ai/health-score', validateBody(repoUrlSchema), healthScoreHandler);
router.post('/ai/code-review', validateBody(fileSchema), codeReviewHandler);
router.post('/ai/knowledge-graph', validateBody(repoUrlSchema), knowledgeGraphHandler);
router.post('/ai/workflow', validateBody(optionalFileSchema), workflowHandler);
router.post('/ai/security-scan', validateBody(optionalFileSchema), securityScanHandler);
router.post('/ai/commits', validateBody(repoUrlSchema), commitsHandler);
router.post('/ai/tests', validateBody(fileSchema), testsHandler);

export default router;
