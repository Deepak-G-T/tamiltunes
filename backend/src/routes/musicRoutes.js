import { Router } from 'express';
import {
  getHomeFeed,
  searchMusic,
  youtubeFallbackSearch,
  getSongById,
  getSongLyrics,
  getAlbumById,
  getArtistById,
  proxyStream,
  getHealth,
  reportMissingSong,
  missingSongSchema,
} from '../controllers/musicController.js';

import { songLimiter, resolveLimiter, missingSongLimiter, searchLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import { resolveSongsRoute, resolveSchema } from '../controllers/queueController.js';

const router = Router();

router.get('/home', getHomeFeed);
router.get('/search', searchLimiter, searchMusic);
router.get('/youtube-fallback', searchLimiter, youtubeFallbackSearch);
router.post('/missing-song', missingSongLimiter, validateBody(missingSongSchema), reportMissingSong);
router.post('/songs/resolve', resolveLimiter, validateBody(resolveSchema), resolveSongsRoute);
router.get('/song/:id', songLimiter, getSongById);
router.get('/songs/:id', songLimiter, getSongById);
router.get('/lyrics/:songId', songLimiter, getSongLyrics);
router.get('/albums/:id', getAlbumById);
router.get('/artists/:id', getArtistById);
router.get('/stream', proxyStream);
router.get('/health', getHealth);

export default router;
