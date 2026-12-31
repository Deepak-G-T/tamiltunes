import { Router } from 'express';
import rateLimit from 'express-rate-limit';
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

const router = Router();

const bulkAddLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many bulk playlist updates, please try again later.' }
});

router.get('/', requireAuth, getPlaylists);
router.post('/', requireAuth, validateBody(createPlaylistSchema), createPlaylist);
router.get('/:id', optionalAuth, getPlaylistById);
router.put('/:id', requireAuth, validateBody(updatePlaylistSchema), updatePlaylist);
router.delete('/:id', requireAuth, deletePlaylist);
router.post('/:id/songs/bulk', requireAuth, bulkAddLimiter, validateBody(bulkAddSongsSchema), bulkAddSongsToPlaylist);
router.post('/:id/songs', requireAuth, validateBody(addSongSchema), addSongToPlaylist);
router.delete('/:id/songs/:songId', requireAuth, removeSongFromPlaylist);

export default router;
