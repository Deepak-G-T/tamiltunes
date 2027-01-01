import CryptoJS from 'crypto-js';
import { MusicProvider } from './musicProvider.js';
import { config } from '../../config/env.js';
import { buildSearchQueryVariants, detectLanguage, normalizeSearchLang } from './searchHelpers.js';
import { isCompilationAlbumName, isValidSongArtworkUrl, normalizeJioSaavnMetadata, normalizeReleaseYear } from './songMetadata.js';
import { ProviderCircuitBreaker, ProviderError, withExponentialBackoff } from './providerResilience.js';

const DES_KEY = CryptoJS.enc.Utf8.parse('38346591');

const QUALITY_SUFFIX_RE = /_(?:96|160|320)\.mp4$/;

export const deriveSaavnVariants = (rawUrl, has320kbps) => {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.startsWith('http')) {
    return { low: null, normal: null, high: null, defaultUrl: null };
  }
  if (!QUALITY_SUFFIX_RE.test(rawUrl)) {
    return { low: null, normal: null, high: null, defaultUrl: rawUrl };
  }
  const low = rawUrl.replace(QUALITY_SUFFIX_RE, '_96.mp4');
  const normal = rawUrl.replace(QUALITY_SUFFIX_RE, '_160.mp4');
  // Never fabricate 320kbps when provider explicitly marks 320kbps=false
  const allowHigh = has320kbps !== false;
  const high = allowHigh ? rawUrl.replace(QUALITY_SUFFIX_RE, '_320.mp4') : null;
  return {
    low,
    normal,
    high,
    defaultUrl: high || normal || low,
  };
};

// Decrypt JioSaavn media URLs following cyberboysumanjay/JioSaavnAPI implementation
export const decryptMediaVariants = (encryptedMediaUrl, has320kbps) => {
  if (!encryptedMediaUrl) return { low: null, normal: null, high: null, defaultUrl: null };
  try {
    const decrypted = CryptoJS.DES.decrypt(
      { ciphertext: CryptoJS.enc.Base64.parse(encryptedMediaUrl.trim()) },
      DES_KEY,
      {
        mode: CryptoJS.mode.ECB,
        padding: CryptoJS.pad.Pkcs7
      }
    );
    const rawUrl = decrypted.toString(CryptoJS.enc.Utf8).trim();
    if (!rawUrl || !rawUrl.startsWith('http')) {
      return { low: null, normal: null, high: null, defaultUrl: null };
    }
    return deriveSaavnVariants(rawUrl, has320kbps);
  } catch (err) {
    return { low: null, normal: null, high: null, defaultUrl: null };
  }
};

export const decryptMediaUrl = (encryptedMediaUrl, has320kbps) =>
  decryptMediaVariants(encryptedMediaUrl, has320kbps).defaultUrl;

// Simple HTML entity decoder
const decodeHtml = (html) => {
  if (!html) return '';
  return html
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&copy;/g, '©');
};

const sanitizeImage = (url) => {
  if (!url || typeof url !== 'string') return null;
  const upgraded = url.trim().replace(/150x150\.jpg/, '500x500.jpg').replace(/50x50\.jpg/, '500x500.jpg');
  return isValidSongArtworkUrl(upgraded) ? upgraded : null;
};

export class JioSaavnProvider extends MusicProvider {
  constructor({
    baseUrl = config.jiosaavnApiUrl,
    fallbackUrls = config.jiosaavnFallbackUrls,
    pythonServiceUrl = config.jiosaavnPythonUrl,
    timeoutMs = config.jiosaavnTimeoutMs,
    recoveryBudgetMs,
    fetchFn = (...args) => fetch(...args),
    circuitBreaker = new ProviderCircuitBreaker({
      name: 'jiosaavn',
      failureThreshold: config.providerCbFailureThreshold,
      cooldownMs: config.providerCbCooldownMs,
    }),
  } = {}) {
    super('jiosaavn');
    this.pythonServiceUrl = typeof pythonServiceUrl === 'string' ? pythonServiceUrl.trim() : '';
    this.baseUrl = baseUrl;
    this.fallbackUrls = Array.isArray(fallbackUrls) ? fallbackUrls : [];
    this.timeoutMs = timeoutMs;
    this.recoveryBudgetMs = Number.isFinite(Number(recoveryBudgetMs))
      ? Math.max(1000, Number(recoveryBudgetMs))
      : Math.min(12000, Math.max(4000, Math.round(timeoutMs * 1.5)));
    this.fetchFn = fetchFn;
    this.circuitBreaker = circuitBreaker;
    this._lastError = null;
    this.cache = new Map();
    this.cacheTimeoutMs = 15 * 60 * 1000; // 15 mins cache
    this.searchCache = new Map();
    this.searchCacheTimeoutMs = 3 * 60 * 1000; // 3 mins search cache
    this._inFlight = 0;
    this._maxConcurrent = 4;
    this._queue = [];
  }

  getHealth() {
    return this.circuitBreaker.getStatus();
  }

  isCircuitOpen() {
    return this.circuitBreaker.getStatus().state === 'OPEN';
  }

  async _withLimit(fn) {
    if (this._inFlight >= this._maxConcurrent) {
      await new Promise((resolve) => this._queue.push(resolve));
    }
    this._inFlight += 1;
    try {
      return await fn();
    } finally {
      this._inFlight -= 1;
      const next = this._queue.shift();
      if (next) next();
    }
  }

  _formatSong(raw) {
    if (!raw) return null;
    const meta = normalizeJioSaavnMetadata(raw);
    const duration = parseInt(raw.duration || raw.more_info?.duration || 0, 10);
    const image = sanitizeImage(raw.image || raw.more_info?.image);

    const has320Raw = raw['320kbps'] ?? raw.more_info?.['320kbps'];
    const has320kbps = has320Raw === false || has320Raw === 'false'
      ? false
      : (has320Raw === true || has320Raw === 'true' ? true : undefined);

    // Stream URL: direct media_url (from cyberboysumanjay service) OR decrypted from encrypted_media_url
    let streamVariants = null;
    let streamUrl = raw.media_url || null;
    if (streamUrl) {
      const derived = deriveSaavnVariants(streamUrl, has320kbps);
      if (derived.low || derived.normal || derived.high) {
        streamVariants = { low: derived.low, normal: derived.normal, high: derived.high };
        streamUrl = derived.defaultUrl;
      }
    } else {
      const encUrl = raw.encrypted_media_url || raw.more_info?.encrypted_media_url;
      const decrypted = decryptMediaVariants(encUrl, has320kbps);
      if (decrypted.low || decrypted.normal || decrypted.high) {
        streamVariants = { low: decrypted.low, normal: decrypted.normal, high: decrypted.high };
      }
      streamUrl = decrypted.defaultUrl;
    }
    if (!streamUrl && raw.media_preview_url) {
      streamUrl = raw.media_preview_url;
    }

    const playCount = parseInt(raw.play_count || raw.more_info?.play_count || 0, 10) || 0;

    const rawAlbumId = raw.more_info?.album_id ?? raw.album_id ?? raw.albumid ?? null;
    const albumId = rawAlbumId != null && String(rawAlbumId).trim()
      ? (String(rawAlbumId).startsWith('album_') ? String(rawAlbumId).trim() : `album_${String(rawAlbumId).trim()}`)
      : null;

    return {
      id: `saavn_${raw.id}`,
      providerId: meta.providerId,
      title: meta.title,
      canonicalTitle: meta.canonicalTitle,
      primaryArtist: meta.primaryArtist,
      featuredArtists: meta.featuredArtists,
      artist: meta.artist,
      singers: meta.singers,
      composer: meta.composer,
      lyricist: meta.lyricist,
      playCount,
      album: meta.album,
      ...(albumId ? { albumId } : {}),
      movie: meta.movie,
      duration: duration > 0 ? duration : 210,
      ...(duration > 0 ? {} : { durationEstimated: true }), // 210 is a guess: identity checks treat it as unknown
      ...(raw.isrc || raw.more_info?.isrc ? { isrc: String(raw.isrc || raw.more_info.isrc) } : {}),
      image,
      year: meta.year,
      streamUrl: streamUrl || null,
      ...(streamVariants ? { streamVariants } : {}),
      language: detectLanguage(raw),
      provider: 'jiosaavn',
      source: 'audio',
      isPlayable: !!streamUrl,
      licenseNotice: 'High-Quality Tamil Audio Stream (cyberboysumanjay/JioSaavnAPI)'
    };
  }

  async getLyrics(rawId) {
    const cleanId = String(rawId || '').replace(/^saavn_/, '').trim();
    if (!cleanId) return null;
    try {
      const data = await this._fetchDirect('lyrics.getLyrics', { lyrics_id: cleanId });
      const rawLyrics = data?.lyrics || data?.data?.lyrics || null;
      if (typeof rawLyrics !== 'string' || !rawLyrics.trim()) return null;
      return rawLyrics;
    } catch {
      return null;
    }
  }

  async _fetchDirect(callName, params = {}) {
    const searchParams = new URLSearchParams({
      __call: callName,
      _format: 'json',
      _marker: '0',
      api_version: '4',
      ctx: 'web6dot0',
      cc: 'in', // Force India geo-availability for complete Tamil catalogue
      ...params
    });

    const endpoints = [...new Set([this.baseUrl, ...this.fallbackUrls].filter(Boolean))];
    const queryStr = searchParams.toString();
    const cacheKey = `${endpoints[0] || ''}::${queryStr}`;
    const cached = this.cache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < this.cacheTimeoutMs) {
      return cached.data;
    }

    if (!this.circuitBreaker.canRequest()) {
      this._lastError = new ProviderError('JioSaavn circuit breaker open', {
        provider: 'jiosaavn',
        kind: 'circuit_open',
        retryable: false,
      });
      return cached?.data || null;
    }

    let lastErr = null;
    const recoveryStartedAt = Date.now();
    for (const endpoint of endpoints) {
      if (Date.now() - recoveryStartedAt >= this.recoveryBudgetMs) {
        break;
      }
      const url = `${endpoint}?${queryStr}`;
      try {
        const data = await withExponentialBackoff(
          async () => {
            const startedAt = Date.now();
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);
            let res;
            try {
              res = await this._withLimit(() =>
                this.fetchFn(url, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    Accept: 'application/json',
                    'X-Forwarded-For': '103.208.71.1',
                    'Client-IP': '103.208.71.1'
                  },
                  signal: controller.signal
                })
              );
            } catch (fetchErr) {
              if (fetchErr?.name === 'AbortError') {
                throw new ProviderError(`JioSaavn request timeout [${callName}]`, {
                  provider: 'jiosaavn',
                  kind: 'timeout',
                  retryable: true,
                });
              }
              throw new ProviderError(fetchErr?.message || 'JioSaavn network error', {
                provider: 'jiosaavn',
                kind: 'network',
                retryable: true,
              });
            } finally {
              clearTimeout(timeoutId);
            }

            if (res.status === 401 || res.status === 403) {
              throw new ProviderError(`JioSaavn authorization error: HTTP ${res.status}`, {
                provider: 'jiosaavn',
                kind: 'auth',
                statusCode: res.status,
                retryable: false,
              });
            }
            if (!res.ok) {
              throw new ProviderError(`JioSaavn HTTP error: ${res.status}`, {
                provider: 'jiosaavn',
                kind: 'http',
                statusCode: res.status,
                retryable: res.status === 429 || res.status >= 500,
              });
            }

            const text = await res.text();
            let parsed;
            try {
              parsed = JSON.parse(text);
            } catch {
              try {
                const cleaned = text.replace(/^[^{]*(\{.*\})[^}]*$/, '$1');
                parsed = JSON.parse(cleaned);
              } catch {
                throw new ProviderError(`Invalid JioSaavn JSON for [${callName}]`, {
                  provider: 'jiosaavn',
                  kind: 'format',
                  statusCode: res.status,
                  retryable: false,
                });
              }
            }

            if (!parsed || typeof parsed !== 'object') {
              throw new ProviderError(`Unexpected JioSaavn payload shape for [${callName}]`, {
                provider: 'jiosaavn',
                kind: 'format',
                statusCode: res.status,
                retryable: false,
              });
            }

            this.circuitBreaker.recordSuccess(Date.now() - startedAt);
            this._lastError = null;
            return parsed;
          },
          {
            maxRetries: 1,
            baseDelayMs: 300,
            maxDelayMs: 1200,
            shouldRetry: (err) => err?.retryable === true && (Date.now() - recoveryStartedAt) < this.recoveryBudgetMs,
          }
        );

        this.cache.set(cacheKey, { data, timestamp: Date.now() });
        return data;
      } catch (err) {
        lastErr = err instanceof ProviderError
          ? err
          : new ProviderError(err?.message || 'JioSaavn fetch error', { provider: 'jiosaavn', kind: 'network' });
        console.warn(`JioSaavn direct fetch error [${callName}] (${endpoint}):`, lastErr.message);
      }
    }

    if (lastErr) {
      this.circuitBreaker.recordFailure(lastErr);
      this._lastError = lastErr;
    }
    return cached?.data || null;
  }

  async searchSongs(query, limit = 25, { fast = false, lang = 'all' } = {}) {
    const qLower = query.toLowerCase().trim();
    const normLang = normalizeSearchLang(lang);
    const cacheKey = `${qLower}:${limit}:${fast ? 'f' : 's'}:${normLang}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < this.searchCacheTimeoutMs) {
      return cached.songs;
    }

    const variants = buildSearchQueryVariants(query);
    const primary = variants[0] || query;
    const langHintQuery = normLang !== 'all'
      ? (qLower.includes(normLang) ? primary : `${primary} ${normLang}`)
      : null;

    // Fast mode (used by bulk playlist import): try 1 primary call first; only fan out if empty
    let searchResponses;
    let autoData = null;
    if (fast) {
      const firstRes = await this._fetchDirect('search.getResults', { q: primary, p: '1', n: '15' }).catch(() => null);
      if (firstRes?.results?.length > 0) {
        searchResponses = [firstRes];
      } else {
        const fallbacks = [langHintQuery || `${primary} tamil`, variants[1]].filter(Boolean).slice(0, 2);
        searchResponses = await Promise.all(
          fallbacks.map((q) =>
            this._fetchDirect('search.getResults', { q, p: '1', n: '15' }).catch(() => null)
          )
        );
        if (!firstRes && searchResponses.every((r) => r === null)) {
          throw new Error('Provider search unavailable');
        }
      }
    } else {
      // Cap upstream search calls per query: <= 5 normal, <= 7 with page 2 / complementary query
      const searchQueries = [primary];
      if (langHintQuery && langHintQuery.toLowerCase() !== primary.toLowerCase()) {
        searchQueries.push(langHintQuery);
      }
      if (variants[1] && !searchQueries.some((x) => x.toLowerCase() === variants[1].toLowerCase())) {
        searchQueries.push(variants[1]);
      } else if (variants[2] && !searchQueries.some((x) => x.toLowerCase() === variants[2].toLowerCase())) {
        searchQueries.push(variants[2]);
      }

      [searchResponses, autoData] = await Promise.all([
        Promise.all(
          searchQueries.slice(0, 3).map((q) =>
            this._fetchDirect('search.getResults', { q, p: '1', n: '20' }).catch(() => null)
          )
        ),
        this._fetchDirect('autocomplete.get', { query: variants[1] || primary, includeMetaTags: '1' }).catch(() => null),
      ]);
      if (searchResponses.every((r) => r === null) && autoData === null) {
        throw new Error('Provider search unavailable');
      }
    }

    const candidateIdList = [];
    const seenIds = new Set();

    const trackId = (id) => {
      if (!id || seenIds.has(id)) return;
      seenIds.add(id);
      candidateIdList.push(id);
    };

    for (const res of searchResponses) {
      for (const r of (res?.results || [])) trackId(r.id);
    }
    for (const s of (autoData?.songs?.data || [])) trackId(s.id);

    const fetchDetailsBatch = async (ids) => {
      if (!ids.length) return [];
      const detailsData = await this._fetchDirect('song.getDetails', { pids: ids.join(',') }).catch(() => null);
      if (!detailsData) return [];
      if (Array.isArray(detailsData.songs)) return detailsData.songs;
      return Object.values(detailsData).filter((v) => v && typeof v === 'object' && v.id);
    };

    // Fetch full song details (batch 1: up to 30 IDs)
    const rawSongs = await fetchDetailsBatch(candidateIdList.slice(0, 30));
    let formatted = rawSongs.map((c) => this._formatSong(c)).filter(Boolean);
    // Prefer original soundtrack/single releases over compilation/collection albums when multiple results exist
    formatted.sort((a, b) => {
      const aComp = isCompilationAlbumName(a.album) ? 1 : 0;
      const bComp = isCompilationAlbumName(b.album) ? 1 : 0;
      return aComp - bComp;
    });

    // Complementary or page-2 fetch (keeps total calls <= 7)
    if (!fast && formatted.length > 0) {
      if (normLang !== 'all') {
        const nonMatching = formatted.filter((s) => s.language !== normLang).length;
        if (nonMatching / formatted.length > 0.30) {
          const page2Query = langHintQuery || variants[1] || primary;
          const p2Res = await this._fetchDirect('search.getResults', { q: page2Query, p: '2', n: '20' }).catch(() => null);
          const newIds = [];
          for (const r of (p2Res?.results || [])) {
            if (r?.id && !seenIds.has(r.id)) { seenIds.add(r.id); newIds.push(r.id); }
          }
          if (newIds.length > 0) {
            const p2Raw = await fetchDetailsBatch(newIds.slice(0, 20));
            const mergedById = new Map(formatted.map((s) => [s.id, s]));
            for (const s of p2Raw.map((c) => this._formatSong(c)).filter(Boolean)) {
              if (!mergedById.has(s.id)) mergedById.set(s.id, s);
            }
            formatted = [...mergedById.values()];
          }
        }
      } else if (formatted.length >= 2) {
        const counts = new Map();
        for (const s of formatted) {
          counts.set(s.language, (counts.get(s.language) || 0) + 1);
        }
        const tamilCount = counts.get('tamil') || 0;
        let dominantLang = null;
        let dominantCount = 0;
        for (const [k, v] of counts.entries()) {
          if (v > dominantCount) { dominantLang = k; dominantCount = v; }
        }
        const needsTamilDubFetch = tamilCount < 5 && !qLower.includes('tamil');
        const needsExtraLangFetch = dominantLang && dominantCount / formatted.length >= 0.70;
        if (needsTamilDubFetch || needsExtraLangFetch) {
          const extraHint = needsTamilDubFetch || dominantLang !== 'tamil' ? `${primary} tamil` : `${primary} telugu`;
          if (!qLower.includes('tamil') && (!qLower.includes('telugu') || extraHint.endsWith('tamil'))) {
            const extraRes = await this._fetchDirect('search.getResults', { q: extraHint, p: '1', n: '15' }).catch(() => null);
            const newIds = [];
            for (const r of (extraRes?.results || [])) {
              if (r?.id && !seenIds.has(r.id)) { seenIds.add(r.id); newIds.push(r.id); }
            }
            if (newIds.length > 0) {
              const extraRaw = await fetchDetailsBatch(newIds.slice(0, 15));
              const mergedById = new Map(formatted.map((s) => [s.id, s]));
              for (const s of extraRaw.map((c) => this._formatSong(c)).filter(Boolean)) {
                if (!mergedById.has(s.id)) mergedById.set(s.id, s);
              }
              formatted = [...mergedById.values()];
            }
          }
        }
      }
    }

    if (normLang !== 'all') {
      formatted = formatted.filter((s) => s.language === normLang);
    }

    // For "All", prioritize Tamil first, then playable tracks; for specific lang, playable first
    formatted.sort((a, b) => {
      if (normLang === 'all') {
        const aTamil = a.language === 'tamil' ? 1 : 0;
        const bTamil = b.language === 'tamil' ? 1 : 0;
        if (bTamil !== aTamil) return bTamil - aTamil;
      }
      return (b.isPlayable ? 1 : 0) - (a.isPlayable ? 1 : 0);
    });

    if (formatted.length > 0) {
      const out = formatted.slice(0, limit);
      this.searchCache.set(cacheKey, { at: Date.now(), songs: out });
      return out;
    }

    // 2. Configured microservice fallback if explicitly set
    if (this.pythonServiceUrl) {
      try {
        const fallbackQuery = langHintQuery || primary;
        const pyUrl = `${this.pythonServiceUrl}/song/?query=${encodeURIComponent(fallbackQuery)}`;
        const pyController = new AbortController();
        const pyTimeout = setTimeout(() => pyController.abort(), 3000);
        const res = await this.fetchFn(pyUrl, { signal: pyController.signal });
        clearTimeout(pyTimeout);

        if (res.ok) {
          const songsJson = await res.json();
          if (Array.isArray(songsJson) && songsJson.length > 0) {
            let pyFormatted = songsJson.map((s) => this._formatSong(s)).filter((s) => s && s.streamUrl);
            if (normLang !== 'all') pyFormatted = pyFormatted.filter((s) => s.language === normLang);
            if (pyFormatted.length > 0) {
              return pyFormatted.slice(0, limit);
            }
          }
        }
      } catch (err) {}
    }

    return [];
  }

  async searchAlbums(query, limit = 20, lang = 'all') {
    const qLower = query.toLowerCase();
    const normLang = normalizeSearchLang(lang);
    const queries = normLang !== 'all'
      ? [qLower.includes(normLang) ? query : `${query} ${normLang}`]
      : (qLower.includes('tamil') ? [query] : [`${query} tamil`, query]);

    const responses = await Promise.all(
      queries.map((q) =>
        this._fetchDirect('search.getAlbumResults', {
          q,
          p: '1',
          n: limit.toString()
        }).catch(() => null)
      )
    );

    const byId = new Map();
    for (const data of responses) {
      for (const a of (data?.results || [])) {
        if (!a?.id) continue;
        const id = `album_${a.id}`;
        if (byId.has(id)) continue;
        byId.set(id, {
          id,
          name: decodeHtml(a.title || a.name || a.album),
          title: decodeHtml(a.title || a.name || a.album),
          artist: decodeHtml(a.music || a.primary_artists || a.artist || 'Various Artists'),
          year: normalizeReleaseYear(a.year),
          language: detectLanguage(a),
          image: sanitizeImage(a.image)
        });
      }
    }
    return [...byId.values()].slice(0, limit);
  }

  async searchArtists(query, limit = 20) {
    const data = await this._fetchDirect('search.getArtistResults', {
      q: query,
      p: '1',
      n: limit.toString()
    });

    if (!data || !data.results) return [];
    return data.results.map((art) => ({
      id: `artist_${art.id || encodeURIComponent(art.name)}`,
      name: decodeHtml(art.name),
      role: 'Tamil Artist & Composer',
      image: sanitizeImage(art.image)
    }));
  }

  async searchTracks(query, options = {}) {
    return this.search(query, options.type || 'all', options);
  }

  async search(query, type = 'all', options = {}) {
    const [songs, albums, artists] = await Promise.all([
      type === 'all' || type === 'songs' ? this.searchSongs(query, 25, { fast: Boolean(options?.fast), lang: options?.lang }) : Promise.resolve([]),
      type === 'all' || type === 'albums' ? this.searchAlbums(query, 10, options?.lang) : Promise.resolve([]),
      type === 'all' || type === 'artists' ? this.searchArtists(query, 6) : Promise.resolve([])
    ]);

    return { songs, albums, artists };
  }

  async getSong(id) {
    return this.getSongById(id);
  }

  /**
   * Provider-side recommendations (JioSaavn `reco.getreco`), used as candidates for the radio.
   * UNTESTED against the live API: it can only be checked from a network that reaches JioSaavn.
   */
  async getRecommendations(id, limit = 30, language = 'tamil') {
    const pid = String(id).replace(/^saavn_/, '');
    if (!pid) return [];
    const langParam = String(language || 'tamil').toLowerCase().trim() || 'tamil';
    const data = await this._fetchDirect('reco.getreco', { pid, language: langParam });
    const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.songs) ? data.songs : [];
    return list.map((raw) => this._formatSong(raw)).filter(Boolean).slice(0, limit);
  }

  async getSongById(id) {
    const cleanId = id.replace(/^saavn_/, '');
    // Try configured Python microservice first if explicitly enabled
    if (this.pythonServiceUrl) {
      try {
        const pyController = new AbortController();
        const pyTimeout = setTimeout(() => pyController.abort(), 2500);
        const res = await this.fetchFn(`${this.pythonServiceUrl}/song/get/?id=${cleanId}`, { signal: pyController.signal });
        clearTimeout(pyTimeout);
        if (res.ok) {
          const raw = await res.json();
          if (raw && !raw.error) return this._formatSong(raw);
        }
      } catch (e) {}
    }

    // Direct fallback
    const rawData = await this._fetchDirect('song.getDetails', { pids: cleanId });
    if (rawData) {
      if (Array.isArray(rawData.songs) && rawData.songs.length > 0) {
        return this._formatSong(rawData.songs[0]);
      }
      if (rawData[cleanId]) {
        return this._formatSong(rawData[cleanId]);
      }
    }
    return null;
  }

  async getAlbum(id) {
    const rawId = id.replace(/^album_/, '');
    const data = await this._fetchDirect('content.getAlbumDetails', { albumid: rawId });

    if (!data) return null;

    const canonicalAlbumId = `album_${data.id || rawId}`;
    const canonicalAlbumName = decodeHtml(data.name || data.title);
    const songs = (data.songs || data.list || [])
      .map((s) => this._formatSong(s))
      .filter(Boolean)
      .map((s) => ({
        ...s,
        albumId: s.albumId || canonicalAlbumId,
        album: s.album || canonicalAlbumName,
      }));
    return {
      id: canonicalAlbumId,
      name: canonicalAlbumName,
      title: canonicalAlbumName,
      artist: decodeHtml(data.primary_artists || data.music || 'Various Artists'),
      year: normalizeReleaseYear(data.year),
      image: sanitizeImage(data.image),
      songs
    };
  }

  async getArtist(id) {
    const rawId = id.replace(/^artist_/, '');
    const data = await this._fetchDirect('artist.getArtistPageDetails', { artistId: rawId });

    if (!data) return null;

    const topSongs = (data.topSongs?.songs || data.topSongs || [])
      .slice(0, 15)
      .map((s) => this._formatSong(s))
      .filter(Boolean);

    const albums = (data.topAlbums?.albums || data.topAlbums || [])
      .slice(0, 8)
      .map((a) => ({
        id: `album_${a.id}`,
        name: decodeHtml(a.title || a.name),
        title: decodeHtml(a.title || a.name),
        artist: decodeHtml(data.name),
        image: sanitizeImage(a.image)
      }));

    return {
      id: `artist_${data.artistId || rawId}`,
      name: decodeHtml(data.name),
      role: 'Tamil Artist',
      image: sanitizeImage(data.image),
      topSongs,
      albums
    };
  }

  async healthCheck() {
    try {
      let pyStatus = 'offline';
      try {
        const pyRes = await fetch(`${this.pythonServiceUrl}/song/?query=Vikram%20Tamil`);
        if (pyRes.ok) pyStatus = 'online';
      } catch (e) {}

      return {
        status: 'healthy',
        provider: this.name,
        pythonService: pyStatus,
        decryption: 'cyberboysumanjay_DES_ECB_active',
        timestamp: new Date().toISOString()
      };
    } catch (e) {
      return { status: 'degraded', provider: this.name, error: e.message };
    }
  }
}
