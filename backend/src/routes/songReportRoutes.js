import express from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { songReportLimiter } from '../middleware/rateLimiter.js';
import { submitSongReport } from '../controllers/songReportController.js';

const router = express.Router();

router.post('/songs/:id/report', optionalAuth, songReportLimiter, submitSongReport);

export default router;
