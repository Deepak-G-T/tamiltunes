/**
 * TamilTune 2.0 Phase 1 — Canonical Catalogue Normalizer.
 * Reuses existing compilation filtering and never fabricates missing credits or years.
 */
import { isCompilationAlbumName, decodeHtmlEntities, normalizeReleaseYear } from '../../services/music/songMetadata.js';

export const TRUST_SCORES = {
  editorial: 1.0,
  itunes: 0.9,
  jiosaavn: 0.85,
  youtube: 0.7,
  community: 0.4,
};

export function normalizeEntityName(value) {
  const clean = decodeHtmlEntities(value || '');
  if (!clean) return '';
  return clean
    .toLowerCase()
    .replace(/\(\s*from\s+["'“‘]?[^)"'”’]+["'”’]?\s*\)/gi, ' ')
    .replace(/\(\s*original\s+(?:motion\s+picture\s+)?soundtrack\s*\)/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Collapses common Tanglish transliteration variants for alias matching.
 * Kept separate from exact normalized names so exact matches always win.
 */
export function collapseTransliteration(value) {
  return normalizeEntityName(value)
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/th/g, 'd')
    .replace(/dh/g, 'd')
    .replace(/kh/g, 'k')
    .replace(/zh/g, 'l')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1')
    .trim();
}

export function detectScript(value) {
  const s = String(value || '');
  if (/[\u0B80-\u0BFF]/.test(s)) return 'ta';
  return 'en';
}

export function classifyAlbumMembership(albumName) {
  const clean = decodeHtmlEntities(albumName || '');
  if (!clean) return 'single';
  if (isCompilationAlbumName(clean)) return 'compilation';
  if (/\b(?:original\s+(?:motion\s+picture\s+)?soundtrack|ost)\b/i.test(clean)) return 'soundtrack';
  if (/\b(?:remaster(?:ed)?|deluxe|anniversary|expanded|re-?release|reissue)\b/i.test(clean)) return 'reissue';
  return 'original';
}

/**
 * Sanitizes incoming entity metadata without inventing missing fields.
 */
export function sanitizeMovieInput(input = {}) {
  const title = decodeHtmlEntities(input.title || '');
  const year = normalizeReleaseYear(input.releaseYear ?? input.year);
  return {
    title,
    normalizedTitle: normalizeEntityName(title),
    language: String(input.language || 'tamil').toLowerCase().trim() || 'tamil',
    releaseYear: year,
    datePrecision: year ? (input.datePrecision || 'year') : null,
    posterUrl: typeof input.posterUrl === 'string' && input.posterUrl.trim() ? input.posterUrl.trim() : null,
    synopsis: typeof input.synopsis === 'string' && input.synopsis.trim() ? input.synopsis.trim() : null,
    tmdbId: typeof input.tmdbId === 'string' && input.tmdbId.trim() ? input.tmdbId.trim() : null,
    sourceId: typeof input.sourceId === 'string' && input.sourceId.trim() ? input.sourceId.trim() : null,
    confidence: Number.isFinite(Number(input.confidence)) ? Math.min(1, Math.max(0, Number(input.confidence))) : 0.5,
    isVerified: Boolean(input.isVerified),
  };
}
