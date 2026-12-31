import {registerDirectImports} from '../controllers/directImportController.js';
import { Router } from 'express';
import {
  getPlaylists,
  createPlaylist,
  getPlaylistById,
  updatePlaylist,
  deletePlaylist,
  addSongToPlaylist,
  bulkAddSongsToPlaylist,
  removeSongFromPlaylist,
  createPlaylistSchema,
  updatePlaylistSchema,
  addSongSchema,
  bulkAddSongsSchema
} from '../controllers/playlistController.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

import { playlistBulkLimiter, playlistImportLimiter } from '../middleware/rateLimiter.js';
import { fromQueueSchema, saveQueueAsPlaylist } from '../controllers/queueController.js';
import {
  parseImport,
  matchImport,
  commitImport,
  parseSchema,
  matchBatchSchema,
  commitImportSchema,
} from '../controllers/playlistImportController.js';

const router = Router();
registerDirectImports(router);

router.get('/', requireAuth, getPlaylists);
router.post('/', requireAuth, validateBody(createPlaylistSchema), createPlaylist);
router.post('/from-queue', requireAuth, playlistBulkLimiter, validateBody(fromQueueSchema), saveQueueAsPlaylist);

// Playlist import flow (requireAuth on all import endpoints)
router.post('/import/parse', requireAuth, playlistImportLimiter, validateBody(parseSchema), parseImport);
router.post('/import/match', requireAuth, playlistImportLimiter, validateBody(matchBatchSchema), matchImport);
router.post('/import/commit', requireAuth, playlistImportLimiter, validateBody(commitImportSchema), commitImport);

router.get('/:id', optionalAuth, getPlaylistById);
router.put('/:id', requireAuth, validateBody(updatePlaylistSchema), updatePlaylist);
router.delete('/:id', requireAuth, deletePlaylist);
router.post('/:id/songs/bulk', requireAuth, playlistBulkLimiter, validateBody(bulkAddSongsSchema), bulkAddSongsToPlaylist);
router.post('/:id/songs', requireAuth, validateBody(addSongSchema), addSongToPlaylist);
router.delete('/:id/songs/:songId', requireAuth, removeSongFromPlaylist);

export default router;
