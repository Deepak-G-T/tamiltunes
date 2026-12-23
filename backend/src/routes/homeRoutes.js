import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { homeLimiter } from '../middleware/rateLimiter.js';
import { getHome, getHomeSection } from '../controllers/homeController.js';

const router = Router();
router.get('/', homeLimiter, optionalAuth, getHome);
router.get('/section/:id', homeLimiter, optionalAuth, getHomeSection);
export default router;
