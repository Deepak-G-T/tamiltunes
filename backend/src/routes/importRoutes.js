import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { importMatchSchema, matchImportController } from '../controllers/importController.js';

const router = Router();

// Sized for 15 requests per full 300-row import (20 rows/request), allowing several imports per window.
const importMatchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many import match requests, please try again later.' },
});

router.post('/match', requireAuth, importMatchLimiter, validateBody(importMatchSchema), matchImportController);

export default router;
