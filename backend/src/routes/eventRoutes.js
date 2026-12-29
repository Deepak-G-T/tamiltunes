import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { eventLimiter } from '../middleware/rateLimiter.js';
import { queueEventSchema, recordQueueEvent } from '../controllers/eventController.js';

const router = Router();

router.post('/', requireAuth, eventLimiter, validateBody(queueEventSchema), recordQueueEvent);

export default router;
