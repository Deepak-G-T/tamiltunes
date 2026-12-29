import api from './api';

export async function sendQueueEvent({ songId, type, playedSeconds = 0, source = 'queue' }) {
  if (!songId || !type) return null;
  try {
    const token = typeof window !== 'undefined' ? localStorage.getItem('tamiltunes_token') : null;
    if (!token) return null;
    const { data } = await api.post('/events', {
      songId,
      type,
      playedSeconds: Math.max(0, Math.floor(Number(playedSeconds) || 0)),
      source,
    });
    return data;
  } catch {
    return null;
  }
}

export async function fetchSmartQueue({ seedId, limit = 20, explain = Boolean(import.meta.env?.DEV) } = {}) {
  if (!seedId) return [];
  try {
    const params = { seed: seedId, limit };
    if (explain) params.explain = '1';
    const { data } = await api.get('/music/queue', { params });
    return Array.isArray(data?.data) ? data.data : [];
  } catch {
    return [];
  }
}
