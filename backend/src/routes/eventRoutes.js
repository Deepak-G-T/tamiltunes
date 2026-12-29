import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { eventLimiter } from '../middleware/rateLimiter.js';
import { queueEventSchema, recordQueueEvent } from '../controllers/eventController.js';

const router = Router();

router.post('/', requireAuth, eventLimiter, validate(queueEventSchema), recordQueueEvent);

export default router;
