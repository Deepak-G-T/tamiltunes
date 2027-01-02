import { Router } from 'express';
import {
  getCanonicalSong,
  getCanonicalAlbum,
  getCanonicalArtist,
  getCanonicalMovie,
  listCanonicalMovies,
  searchCanonicalCatalogue,
  getUniverseGraph,
} from '../modules/catalog/catalogService.js';

const router = Router();

const sendNotFound = (res, entity) =>
  res.status(404).json({ success: false, code: 'NOT_FOUND', message: `${entity} not found` });

const sendValidationError = (res, message) =>
  res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message });

const MAX_RELEASE_YEAR = new Date().getUTCFullYear() + 2;
const MIN_RELEASE_YEAR = 1900;
const MAX_DECADE = Math.floor(MAX_RELEASE_YEAR / 10) * 10;

function parseClampedLimit(raw, defaultValue = 20, max = 50) {
  if (raw === undefined || raw === '') return { ok: true, value: defaultValue };
  if (typeof raw !== 'string') return { ok: false, message: 'limit must be an integer' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: defaultValue };
  if (!/^-?\d+$/.test(trimmed)) return { ok: false, message: 'limit must be an integer' };
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) return { ok: false, message: 'limit must be an integer' };
  return { ok: true, value: Math.min(max, Math.max(1, n)) };
}

function parseReleaseYear(raw) {
  if (raw === undefined || raw === '') return { ok: true, value: undefined };
  if (typeof raw !== 'string') return { ok: false, message: `year must be a four-digit integer between ${MIN_RELEASE_YEAR} and ${MAX_RELEASE_YEAR}` };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (!/^\d{4}$/.test(trimmed)) {
    return { ok: false, message: `year must be a four-digit integer between ${MIN_RELEASE_YEAR} and ${MAX_RELEASE_YEAR}` };
  }
  const n = Number(trimmed);
  if (n < MIN_RELEASE_YEAR || n > MAX_RELEASE_YEAR) {
    return { ok: false, message: `year must be between ${MIN_RELEASE_YEAR} and ${MAX_RELEASE_YEAR}` };
  }
  return { ok: true, value: n };
}

function parseDecade(raw) {
  if (raw === undefined || raw === '') return { ok: true, value: undefined };
  if (typeof raw !== 'string') return { ok: false, message: `decade must be a valid four-digit decade between ${MIN_RELEASE_YEAR} and ${MAX_DECADE}` };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (!/^\d{4}$/.test(trimmed)) {
    return { ok: false, message: `decade must be a valid four-digit decade between ${MIN_RELEASE_YEAR} and ${MAX_DECADE}` };
  }
  const n = Number(trimmed);
  if (n % 10 !== 0 || n < MIN_RELEASE_YEAR || n > MAX_DECADE) {
    return { ok: false, message: `decade must be a valid four-digit decade (multiple of 10) between ${MIN_RELEASE_YEAR} and ${MAX_DECADE}` };
  }
  return { ok: true, value: n };
}

router.get('/catalog/search', async (req, res, next) => {
  try {
    if (req.query.q !== undefined && typeof req.query.q !== 'string') {
      return sendValidationError(res, 'q must be a single string');
    }
    const q = String(req.query.q || '').trim();
    const limitParsed = parseClampedLimit(req.query.limit, 20, 50);
    if (!limitParsed.ok) return sendValidationError(res, limitParsed.message);
    const data = await searchCanonicalCatalogue(q, { limit: limitParsed.value });
    res.json({ success: true, data, meta: { query: q, limit: limitParsed.value } });
  } catch (err) { next(err); }
});

router.get('/catalog/songs/:id', async (req, res, next) => {
  try {
    const data = await getCanonicalSong(req.params.id);
    if (!data) return sendNotFound(res, 'Song');
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

router.get('/catalog/albums/:id', async (req, res, next) => {
  try {
    const data = await getCanonicalAlbum(req.params.id);
    if (!data) return sendNotFound(res, 'Album');
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

router.get('/catalog/artists/:id', async (req, res, next) => {
  try {
    const data = await getCanonicalArtist(req.params.id);
    if (!data) return sendNotFound(res, 'Artist');
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

router.get('/catalog/movies', async (req, res, next) => {
  try {
    const yearParsed = parseReleaseYear(req.query.year);
    if (!yearParsed.ok) return sendValidationError(res, yearParsed.message);

    const decadeParsed = parseDecade(req.query.decade);
    if (!decadeParsed.ok) return sendValidationError(res, decadeParsed.message);

    const limitParsed = parseClampedLimit(req.query.limit, 20, 50);
    if (!limitParsed.ok) return sendValidationError(res, limitParsed.message);

    const data = await listCanonicalMovies({
      year: yearParsed.value,
      decade: decadeParsed.value,
      limit: limitParsed.value,
    });
    res.json({ success: true, data, meta: { count: data.length, limit: limitParsed.value } });
  } catch (err) { next(err); }
});

router.get('/catalog/movies/:id', async (req, res, next) => {
  try {
    const data = await getCanonicalMovie(req.params.id);
    if (!data) return sendNotFound(res, 'Movie');
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

router.get('/universe/:entityType/:id', async (req, res, next) => {
  try {
    const allowed = new Set(['song', 'album', 'artist', 'movie']);
    const entityType = String(req.params.entityType || '').toLowerCase();
    if (!allowed.has(entityType)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid entityType' });
    }
    const data = await getUniverseGraph(entityType, req.params.id);
    if (!data) return sendNotFound(res, entityType);
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

export default router;
