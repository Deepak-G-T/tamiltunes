/**
 * Official Apple iTunes Search API fallback catalogue (https://itunes.apple.com/search).
 * Free, legal, no API key required; returns 30-second AAC preview streams + verified metadata.
 */
import { musicCache } from '../cacheService.js';
import { cleanSearchTitle, detectLanguage, shouldDropLanguage } from './searchHelpers.js';

const inflightItunes = new Map();
const DEFAULT_TTL_SEC = Number(process.env.ITUNES_SEARCH_CACHE_TTL_SEC || 900);
const TIMEOUT_MS = 5000;

function upgradeArtwork(url) {
  return String(url || '').replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/600x600bb.$1');
}

export async function searchItunesFallback(
  query,
  { lang = 'all', limit = 8, fetchFn = fetch, cache = musicCache } = {}
) {
  const clean = cleanSearchTitle(query) || String(query || '').trim();
  if (!clean || clean.length < 2) return [];

  const normLang = String(lang || 'all').toLowerCase().trim() || 'all';
  const cacheKey = `itunes_fb:${normLang}:${limit}:${clean.toLowerCase()}`;
  const cached = cache?.get ? cache.get(cacheKey) : null;
  if (cached) return cached;
  if (inflightItunes.has(cacheKey)) return inflightItunes.get(cacheKey);

  const run = (async () => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const term = normLang === 'tamil' || normLang === 'all'
        ? (clean.toLowerCase().includes('tamil') ? clean : `${clean} tamil`)
        : `${clean} ${normLang}`;
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=IN&limit=${Math.min(15, Math.max(1, limit))}`;
      const res = await fetchFn(url, { signal: controller.signal });
      if (!res?.ok) return [];
      const json = await res.json();
      const rawResults = Array.isArray(json?.results) ? json.results : [];

      const songs = [];
      for (const item of rawResults) {
        if (!item?.trackId || !item?.trackName) continue;
        const song = {
          id: `itunes_${item.trackId}`,
          title: String(item.trackName).trim(),
          artist: String(item.artistName || 'Unknown Artist').trim(),
          singers: String(item.artistName || 'Unknown Artist').trim(),
          album: String(item.collectionName || 'Single').trim(),
          genre: item.primaryGenreName ? String(item.primaryGenreName).trim() : undefined,
          year: item.releaseDate ? String(item.releaseDate).slice(0, 4) : undefined,
          duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30,
          image: upgradeArtwork(item.artworkUrl100 || item.artworkUrl60 || ''),
          streamUrl: item.previewUrl || null,
          isPlayable: Boolean(item.previewUrl),
          previewOnly: true,
          provider: 'itunes',
          source: 'audio',
        };
        song.language = detectLanguage(song);
        if (normLang === 'tamil' && shouldDropLanguage(song, clean.toLowerCase())) continue;
        songs.push(song);
      }

      if (cache?.set && songs.length > 0) {
        cache.set(cacheKey, songs, DEFAULT_TTL_SEC);
      }
      return songs;
    } catch {
      return [];
    } finally {
      clearTimeout(tid);
      inflightItunes.delete(cacheKey);
    }
  })();

  inflightItunes.set(cacheKey, run);
  return run;
}
