import api from './api';

export const discoveryApi = {
  getHome: () => api.get('/discovery/home').then((r) => r.data.data),
  getRecommendations: (params = {}) => api.get('/discovery/recommendations', { params }).then((r) => r.data.data),
  getSimilar: (trackId, limit = 15) => api.get(`/discovery/similar/${encodeURIComponent(trackId)}`, { params: { limit } }).then((r) => r.data.data),
  getSongDna: (trackId) => api.get(`/discovery/song-dna/${encodeURIComponent(trackId)}`).then((r) => r.data.data),
  getFeedback: () => api.get('/discovery/feedback').then((r) => r.data.data),
  sendFeedback: (trackId, feedbackType) => api.post('/discovery/feedback', { trackId, feedbackType }).then((r) => r.data.data),
  startMoodSession: (mood, intensity = 0.7, journeySteps = null, excludeIds = []) =>
    api.post('/discovery/mood-session', { mood, intensity, journeySteps, excludeIds }).then((r) => r.data.data),
  getMemories: (q = '') => api.get('/discovery/memories', { params: q ? { q } : {} }).then((r) => r.data.data),
  getTimeMachine: (params = {}) => api.get('/discovery/time-machine', { params }).then((r) => r.data.data),
  askAssistant: (message, currentTrackId = null, { sessionId = null, reset = false, filterPatch = null } = {}) =>
    api.post('/discovery/assistant', { message, currentTrackId, sessionId, reset, filterPatch }).then((r) => r.data.data),
  resetAssistantSession: (sessionId = null) =>
    api.delete('/discovery/assistant/session', { data: { sessionId } }).then((r) => r.data),
  getLivingPlaylist: (mood = null) =>
    api.get('/discovery/living-playlist', { params: mood ? { mood } : {} }).then((r) => r.data.data),
  getPreferences: () => api.get('/discovery/preferences').then((r) => r.data.data),
  updatePreferences: (prefs) => api.put('/discovery/preferences', prefs).then((r) => r.data.data),
  clearHistory: () => api.delete('/discovery/history').then((r) => r.data),
};
