import express from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import {
  getDiscoveryHome,
  getDiscoveryRecommendations,
  getSimilarTracks,
  getSongDna,
  getDiscoveryFeedback,
  postDiscoveryFeedback,
  postMoodSession,
  getMusicMemories,
  getTimeMachine,
  postDiscoveryAssistant,
  deleteAssistantSession,
  getDiscoveryAiHealth,
  getLivingPlaylist,
  getPreferences,
  updatePreferences,
  deleteDiscoveryHistory,
} from '../controllers/discoveryController.js';

const router = express.Router();

router.get('/home', optionalAuth, getDiscoveryHome);
router.get('/recommendations', optionalAuth, getDiscoveryRecommendations);
router.get('/similar/:trackId', optionalAuth, getSimilarTracks);
router.get('/song-dna/:trackId', optionalAuth, getSongDna);
router.get('/time-machine', optionalAuth, getTimeMachine);
router.get('/living-playlist', optionalAuth, getLivingPlaylist);
router.post('/assistant', optionalAuth, postDiscoveryAssistant);
router.delete('/assistant/session', optionalAuth, deleteAssistantSession);
router.get('/ai-health', optionalAuth, getDiscoveryAiHealth);

// User-owned & consent-gated endpoints
router.get('/feedback', requireAuth, getDiscoveryFeedback);
router.post('/feedback', requireAuth, postDiscoveryFeedback);
router.post('/mood-session', optionalAuth, postMoodSession);
router.get('/memories', requireAuth, getMusicMemories);
router.get('/preferences', requireAuth, getPreferences);
router.put('/preferences', requireAuth, updatePreferences);
router.delete('/history', requireAuth, deleteDiscoveryHistory);

export default router;
