import { JioSaavnProvider } from './jiosaavnProvider.js';
import { YouTubeIframeProvider, searchYouTubeFallbackDetailed, isYouTubeQuotaExhausted } from './youtubeIframeProvider.js';
import { searchItunesFallback } from './itunesProvider.js';
import { LocalAudioProvider, CURATED_TAMIL_SONGS, CURATED_ALBUMS, CURATED_ARTISTS } from './localAudioProvider.js';
import { musicCache } from '../cacheService.js';
import { config } from '../../config/env.js';
import { db, usingPostgres } from '../../prisma/client.js';
import { cleanSearchTitle, detectLanguage, normalizeSearchLang } from './searchHelpers.js';
import { ProviderError } from './providerResilience.js';
import { isCompilationAlbumName, isValidSongArtworkUrl, mergeMetadataFieldByField } from './songMetadata.js';
import { isSameSong, releaseRank } from '../related/identity.js';
import { collapseSongGroups } from '../dedupe/songGroups.js';
import { rerankSongs, suggestDidYouMean } from '../search/matcher.js';

const inflightSearchRequests = new Map();

// Recognized official Tamil cinema distributors, indie channels, and devotional labels
const OFFICIAL_LABELS = [
  'sony', 'saregama', 'think music', 'divo', 'lahari', 't-series',
  'zee music', 'muzik247', 'star music', 'ayngaran', 'five star',
  'mass audios', 'sun pictures', 'lyca', 'trend music', 'noise and grains',
  'ananda audio', 'anand audio', 'rajshri', 'tips', 'universal', 'warner', 'think indie',
  'dvo', 'aditya music', 'v creations', 'gemini', 'junglee music', 'trendmusic',
  'symphony', 'giri', 'ramana', 'divine',
  'eros', 'yrf', 'yash raj', 'dharma', 'venus', 'shemaroo', 'ishtar',
  'satyam', 'manorama', 'mrt music', 'silly monks', 'mango music',
  'atlantic', 'republic', 'interscope', 'columbia', 'rca', 'emi', 'virgin'
];

// Short junk filter for obvious spam audio formats, amateur meme songs, and remix variants
const SPAM_PATTERNS = [
  /whatsapp\s+status/i,
  /status\s+video/i,
  /status\s+la\s+potu/i,
  /bass\s+boosted/i,
  /karaoke/i,
  /slowed\s*(?:and|n|&|\+)?\s*reverb(?:ed)?/i,
  /speed\s*up/i,
  /\b(dj\s+)?remix\b/i,
  /\b(remake|mashup|trap\s*mix|trap\s*remix|club\s*mix|chill\s*trap|lo-?fi|flip)\b/i,
  /ringtone/i,
  /bgm\s+cut/i,
  /trending\s+version/i,
  /salem\s+gana/i,
  /trending\s+gana/i,
  /gana\s+surya/i,
  /gana\s+suriya/i,
  /gana\s+velu/i,
  /\b(snippet|preview|teaser|short\s+version|reel\s+version|instagram\s+reel|shorts\s+version|ringtone\s+cut)\b/i
];

export const MIN_FULL_SONG_DURATION_SEC = 120;
const SHORT_ALLOWED_PATTERN = /\b(theme|bgm|intro|interlude|instrumental|overture)\b/i;

/**
 * True when a song matches spam/remix/trending-version/snippet patterns.
 */
export const isSpamTrack = (song) => {
  if (!song) return true;
  const combined = `${song.title || ''} ${song.artist || ''} ${song.album || ''} ${song.singers || ''}`.toLowerCase();
  return SPAM_PATTERNS.some((pattern) => pattern.test(combined));
};

/**
 * True when a track is unsuitable for Home Trending / Featured promotion:
 * either matches spam/incomplete patterns OR has a known duration shorter than
 * MIN_FULL_SONG_DURATION_SEC (120s) without being a theme/instrumental/interlude.
 */
export const isIncompleteForRecommendation = (song) => {
  if (!song) return true;
  if (isSpamTrack(song)) return true;
  const dur = Number(song.duration);
  if (Number.isFinite(dur) && dur > 0 && dur < MIN_FULL_SONG_DURATION_SEC) {
    const title = String(song.title || '');
    if (!SHORT_ALLOWED_PATTERN.test(title)) {
      return true;
    }
  }
  return false;
};

// Top authentic Tamil music directors, singers, poets, indie artists, and lyricists
const RECOGNIZED_TAMIL_ARTISTS = [
  'anirudh', 'a.r. rahman', 'ar rahman', 'rahman', 'yuvan', 'ilaiyaraaja', 'ilayaraja',
  'harris jayaraj', 'sid sriram', 'g.v. prakash', 'gv prakash', 'santhosh narayanan',
  'd. imman', 'imman', 'hiphop tamizha', 'vijay antony', 'sean roldan', 'sai abhyankkar',
  'sam c.s.', 'sam cs', 'vidyasagar', 'deva', 'gana bala', 's.p. balasubrahmanyam',
  'spb', 'k.j. yesudas', 'yesudas', 'hariharan', 'shankar mahadevan', 'shreya ghoshal',
  'chinmayi', 'pradeep kumar', 'haricharan', 'andrea', 'jonita', 'dhee', 'anthony daasan',
  'karthik', 'sujatha', 'chitra', 'swarnalatha', 'mano', 'sadhana sargam', 'unni menon',
  'tippu', 'harish raghavendra', 'naresh iyer', 'alisha thomas', 'shashaa tirupati',
  'sathyaprakash', 'deepthi suresh', 'arunraja kamaraj', 'super subu', 'vignesh shivan',
  'kaala bhairava', 'silambarasan', 'dhanush', 'kamal haasan', 'rajinikanth', 'thalapathy vijay',
  'marana gana viji', 'rokesh', 'gana ulaganathan', 'shankar ganesh', 'arun srinivasan',
  'arivu', 'therukural', 't.m. soundararajan', 'tm soundararajan', 'soundararajan',
  'kannadasan', 'vaali', 'm.s. viswanathan', 'viswanathan', 'ramamoorthy',
  'l.r. eswari', 'lr eswari', 'sirpy', 'veeramanidaasan', 'veeramani daasan',
  'k.b. sundarambal', 'mahanadhi shobana', 't.l. maharajan', 'p. susheela',
  'soolamangalam', 'bombay sisters', 'm.s. subbulakshmi', 'subbulakshmi',
  'sirkazhi', 'sivachidambaram', 'vani jayaram', 'veeramani', 'murugadas',
  'srinivas', 'ravi basrur', 'ghibran', 'ananya bhat'
];

/**
 * Extracts and splits all credited artists from primary, featured, singer, composer fields
 */
export const extractCreditedArtists = (song) => {
  if (!song) return [];
  const sources = [
    song.artist,
    song.singers,
    song.primary_artists,
    song.music,
    song.more_info?.singers,
    song.more_info?.music,
    ...(Array.isArray(song.more_info?.artistMap?.artists)
      ? song.more_info.artistMap.artists.map((a) => a.name)
      : []),
    ...(Array.isArray(song.more_info?.artistMap?.primary_artists)
      ? song.more_info.artistMap.primary_artists.map((a) => a.name)
      : [])
  ].filter(Boolean);

  const artists = new Set();
  for (const src of sources) {
    if (typeof src === 'string') {
      const parts = src.split(/[,;/&|]|\band\b|\bwith\b|\bfeat\.?\b|\bft\.?\b/i);
      for (const p of parts) {
        const clean = p.trim().toLowerCase();
        if (clean.length > 1) {
          artists.add(clean);
        }
      }
    }
  }
  return Array.from(artists);
};

/**
 * Validates whether a song originates from an official film release or reputable label
 * Uses positive signals (official label, "From <film>", recognized composer/singer)
 * with a short junk filter for obvious spam.
 */
export const isOfficialFilmRelease = (song, allowedLanguages = ['tamil']) => {
  if (!song) return false;
  const combined = `${song.title || ''} ${song.artist || ''} ${song.album || ''} ${song.singers || ''}`.toLowerCase();

  // Reject non-allowed languages; songs with no language/script signal ('other') stay allowed when Tamil is selected
  const lang = detectLanguage(song);
  const allowed = Array.isArray(allowedLanguages) && allowedLanguages.length ? allowedLanguages : ['tamil'];
  if (!allowed.includes(lang) && !(lang === 'other' && allowed.includes('tamil'))) {
    return false;
  }
  for (const tagLang of ['telugu', 'hindi', 'kannada', 'malayalam', 'punjabi', 'marathi']) {
    if (combined.includes(`[${tagLang}]`) && !allowed.includes(tagLang)) {
      return false;
    }
  }

  // Reject obvious spam audio formats and amateur remix variants
  if (
    SPAM_PATTERNS.some((pattern) => pattern.test(combined)) ||
    /\b(remix|remake|mashup|chill\s*trap|lo-?fi|flip)\b/i.test(song.title || '')
  ) {
    return false;
  }

  // Curated catalog and verified YouTube collection are pre-verified
  if (song.id && (song.id.startsWith('tt_') || song.id.startsWith('yt_'))) {
    return true;
  }

  // Non-Tamil songs explicitly opted-in via Languages setting (already passed spam/remix checks above)
  if (lang !== 'tamil' && lang !== 'other' && allowed.includes(lang)) {
    return true;
  }

  // Positive Signal 1: Check if distributed by recognized official label
  const songLabel = (song.label || song.more_info?.label || '').toLowerCase();
  const hasRecognizedLabel = OFFICIAL_LABELS.some((lbl) => songLabel.includes(lbl));
  if (hasRecognizedLabel) {
    return true;
  }

  // Positive Signal 2: Check film release indicator ("From <film>", soundtrack, OST) in title or album
  const hasFilmIndicator =
    /from\s+["'].+?["']/i.test(combined) ||
    combined.includes('from "') ||
    combined.includes("from '") ||
    combined.includes('soundtrack') ||
    combined.includes('original motion picture') ||
    combined.includes('ost');

  if (hasFilmIndicator) {
    return true;
  }

  // Positive Signal 3: Check if track features a recognized Tamil music director/singer/lyricist
  // Multi-artist whitelist check so any credited artist counts
  const creditedArtists = extractCreditedArtists(song);
  const hasRecognizedArtist =
    creditedArtists.some((credited) =>
      RECOGNIZED_TAMIL_ARTISTS.some((whitelisted) =>
        credited.includes(whitelisted) || whitelisted.includes(credited)
      )
    ) || RECOGNIZED_TAMIL_ARTISTS.some((a) => combined.includes(a));

  if (hasRecognizedArtist) {
    return true;
  }

  // Positive Signal 4: Traditional Tamil devotional scripture / prayers
  // Requires BOTH a scripture-name match AND at least one more corroborating signal
  // (known label, recognized artist, film indicator, or devotional/traditional album marker)
  const isScriptureMatch =
    /\b(kavasam|kavacham|agaval|thiru[p]+ugazh|thevaram|thiruvasagam|abirami\s+andhadhi)\b/i.test(combined);

  if (isScriptureMatch && (lang === 'tamil' || !lang)) {
    const hasDevotionalAlbumMarker =
      /soundtrack|original|traditional|devotional|classical|temple|bakthi|spiritual/i.test(song.album || '');
    const hasCorroboratingSignal =
      hasRecognizedLabel ||
      hasFilmIndicator ||
      hasRecognizedArtist ||
      hasDevotionalAlbumMarker;

    if (hasCorroboratingSignal) {
      return true;
    }
  }

  return false;
};

export class MusicProviderManager {
  constructor() {
    this.providers = {
      jiosaavn: new JioSaavnProvider(),
      youtube: new YouTubeIframeProvider(),
      local: new LocalAudioProvider(),
      mock: new LocalAudioProvider()
    };

    // Active provider initialized via environment variable (default: jiosaavn)
    this.providerName = config.musicProvider || 'jiosaavn';
    this.activeProvider = this.providers[this.providerName] || this.providers.jiosaavn;
    this.curated = new LocalAudioProvider();
  }

  /**
   * Dynamically switch active provider (e.g. 'jiosaavn' <-> 'youtube')
   */
  setProvider(name) {
    const key = (name || '').toLowerCase();
    if (this.providers[key]) {
      this.providerName = key;
      this.activeProvider = this.providers[key];
      console.log(`Active music provider switched to: ${this.providerName}`);
      return true;
    }
    return false;
  }

  getProviderName() {
    return this.providerName;
  }

  /**
   * Search tracks via active provider (with 10-minute cache)
   */
  async searchTracks(query, options = {}) {
    const q = (query || '').toLowerCase().trim();
    const cleanQ = cleanSearchTitle(query);
    const qCleanLower = cleanQ.toLowerCase();
    const type = options.type || 'all';
    const lang = normalizeSearchLang(options.lang);
    const cacheKey = `search_${this.providerName}_${q}_${type}_${lang}`;

    const cached = musicCache.get(cacheKey);
    if (cached) return cached;
    if (inflightSearchRequests.has(cacheKey)) return inflightSearchRequests.get(cacheKey);

    const runSearch = (async () => {
    try {
    if (this.providerName === 'youtube') {
      const ytData = await this.providers.youtube.searchTracks(query, options);
      musicCache.set(cacheKey, ytData, 600);
      return ytData;
    }

    let result = {
      songs: [],
      albums: [],
      artists: [],
      providerStatus: { primaryFailed: false, usedFallback: false, quotaExhausted: false, providersUsed: [] },
    };
    let providerFailed = false;

    const normTitle = (str) => (str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const pushUniqueSongs = (incoming, { front = false } = {}) => {
      const existingTitles = new Set(result.songs.map((s) => normTitle(s.title)));
      for (const s of incoming || []) {
        if (!s?.id || !s.title) continue;
        if (result.songs.some((ex) => ex.id === s.id)) continue;
        const norm = normTitle(s.title);
        if (norm && existingTitles.has(norm)) continue;
        if (front) result.songs.unshift(s);
        else result.songs.push(s);
        if (norm) existingTitles.add(norm);
      }
    };

    // 1. Primary existing audio catalogue (persisted Song table + curated Tamil tracks)
    if ((type === 'all' || type === 'songs') && qCleanLower.length >= 2) {
      try {
        const catalogRows = usingPostgres()
          ? await db.song.findMany({
              where: {
                isPlayable: true,
                OR: [
                  { title: { contains: cleanQ, mode: 'insensitive' } },
                  { artist: { contains: cleanQ, mode: 'insensitive' } },
                  { album: { contains: cleanQ, mode: 'insensitive' } },
                ],
              },
              take: 8,
            }).catch(() => [])
          : [...(db.songs?.values?.() || [])].filter((s) => {
              const t = `${s.title || ''} ${s.artist || ''} ${s.album || ''}`.toLowerCase();
              return s.isPlayable !== false && (t.includes(q) || t.includes(qCleanLower));
            }).slice(0, 8);
        if (catalogRows.length > 0) {
          pushUniqueSongs(catalogRows.map((s) => ({ ...s, provider: s.provider || 'catalog', source: 'audio' })));
          result.providerStatus.providersUsed.push('catalog');
        }
      } catch { /* ignore catalog lookup errors */ }
    }

    // 2. Query active provider (JioSaavn); retry with clean title if bracketed/movie query returned 0 songs
    try {
      let liveData = await this.activeProvider.search(query, type, { ...options, lang });
      if ((!liveData?.songs?.length) && cleanQ && qCleanLower !== q && (type === 'all' || type === 'songs')) {
        const cleanData = await this.activeProvider.search(cleanQ, type, { ...options, lang }).catch(() => null);
        if (cleanData?.songs?.length) {
          liveData = {
            songs: cleanData.songs,
            albums: liveData?.albums?.length ? liveData.albums : (cleanData.albums || []),
            artists: liveData?.artists?.length ? liveData.artists : (cleanData.artists || []),
          };
        }
      }
      if (liveData) {
        const filtered = (liveData.songs || []).filter((s) => {
          if (!s) return false;
          const combined = `${s.title || ''} ${s.artist || ''} ${s.album || ''} ${s.singers || ''}`.toLowerCase();
          return !SPAM_PATTERNS.some((pattern) => pattern.test(combined));
        });
        const originals = [...CURATED_TAMIL_SONGS, ...filtered].filter((c) => c && releaseRank(c) === 0);
        const mergedLive = filtered.map((s) => {
          if (!isCompilationAlbumName(s.album)) return s;
          const orig = originals.find((o) => o.id !== s.id && isSameSong(s, o));
          return orig ? mergeMetadataFieldByField(s, orig, { confidence: 0.90 }) : s;
        });
        pushUniqueSongs(mergedLive);
        if (mergedLive.length > 0) result.providerStatus.providersUsed.push(this.providerName);
        result.albums = liveData.albums || [];
        result.artists = liveData.artists || [];
      }
    } catch (err) {
      providerFailed = true;
      result.providerStatus.primaryFailed = true;
      console.warn(`Provider [${this.providerName}] search query error:`, err.message);
    }

    // Augment with curated authentic Tamil tracks if matched (only for All or Tamil)
    const curatedMatches = (lang === 'all' || lang === 'tamil')
      ? CURATED_TAMIL_SONGS.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.title.toLowerCase().includes(qCleanLower) ||
          s.artist.toLowerCase().includes(q) ||
          (s.album && s.album.toLowerCase().includes(q))
      )
      : [];
    pushUniqueSongs(curatedMatches, { front: true });

    // Curated albums match
    if (type === 'all' || type === 'albums') {
      const matchedAlbums = CURATED_ALBUMS.filter(
        (a) => a.name.toLowerCase().includes(q) || a.name.toLowerCase().includes(qCleanLower) || a.artist.toLowerCase().includes(q)
      );
      for (const a of matchedAlbums) {
        if (!result.albums.some((al) => al.name.toLowerCase() === a.name.toLowerCase())) {
          result.albums.unshift(a);
        }
      }
    }

    // Curated artists match
    if (type === 'all' || type === 'artists') {
      const matchedArtists = CURATED_ARTISTS.filter((a) => a.name.toLowerCase().includes(q) || a.name.toLowerCase().includes(qCleanLower));
      for (const a of matchedArtists) {
        if (!result.artists.some((ar) => ar.name.toLowerCase() === a.name.toLowerCase())) {
          result.artists.unshift(a);
        }
      }
    }

    // 3. Free legal alternative catalogue fallback (Official Apple iTunes Search API) when primary has 0 playable matches
    const hasPlayableMatch = result.songs.some((s) => s.isPlayable !== false && s.streamUrl);
    if ((type === 'all' || type === 'songs') && !hasPlayableMatch && qCleanLower.length >= 2) {
      const itunesSongs = await searchItunesFallback(cleanQ || query, { lang, limit: 8 }).catch(() => []);
      if (itunesSongs.length > 0) {
        pushUniqueSongs(itunesSongs);
        result.providerStatus.usedFallback = true;
        result.providerStatus.providersUsed.push('itunes');
      }
    }

    // 4. YouTube Data API as final optional fallback only when still no playable matches and quota is not exhausted
    const activeProviderDown = Boolean(providerFailed || this.activeProvider?.isCircuitOpen?.() || this.activeProvider?._lastError);
    const stillNoPlayable = !result.songs.some((s) => s.isPlayable !== false && (s.streamUrl || s.videoId));
    if ((type === 'all' || type === 'songs') && stillNoPlayable && config.youtubeApiKey) {
      if (isYouTubeQuotaExhausted()) {
        result.providerStatus.quotaExhausted = true;
      } else {
        const ytRes = await searchYouTubeFallbackDetailed(cleanQ || query, { lang: lang === 'all' ? 'tamil' : lang, limit: 6 }).catch(() => ({ songs: [], quotaExhausted: false }));
        if (ytRes.quotaExhausted) result.providerStatus.quotaExhausted = true;
        if (ytRes.songs?.length) {
          pushUniqueSongs(ytRes.songs);
          result.providerStatus.usedFallback = true;
          result.providerStatus.providersUsed.push('youtube');
        }
      }
    }

    if (activeProviderDown && result.songs.length === 0 && result.albums.length === 0 && result.artists.length === 0) {
      const stale = musicCache.getStale(cacheKey);
      if (stale) return { ...stale, stale: true };
      throw new ProviderError('Provider search unavailable', {
        provider: this.providerName,
        kind: this.activeProvider?._lastError?.kind || 'circuit_open',
      });
    }

    if (result.songs.length > 0) {
      const collapsed = collapseSongGroups(result.songs).map(({ best, others }) => ({
        ...best,
        ...(others.length > 0 ? { otherVersions: others } : {}),
      }));
      const ranked = rerankSongs(query, collapsed);
      result.songs = ranked.map((r) => r.song);
      const didYouMean = suggestDidYouMean(query, ranked);
      if (didYouMean) result.didYouMean = didYouMean;
    }

    musicCache.set(cacheKey, result, 180);
    return result;
    } finally {
      inflightSearchRequests.delete(cacheKey);
    }
    })();

    inflightSearchRequests.set(cacheKey, runSearch);
    return runSearch;
  }

  // Compatibility alias
  async search(query, type = 'all', options = {}) {
    return this.searchTracks(query, { ...options, type });
  }

  /**
   * Resolve canonical song-specific metadata and album artwork when a track comes from a
   * compilation/collection album (e.g. "Anirudh Certified Bangers") or has missing/invalid artwork.
   * Matches strictly by song identity (title, duration, artist/composer) and never invents fields.
   */
  async resolveCanonicalSong(song) {
    if (!song || !song.title) return song;
    const needsArt = !isValidSongArtworkUrl(song.image);
    const isComp = isCompilationAlbumName(song.album);
    const genericArtist = !song.artist || song.artist === 'Tamil Artist' || song.artist === 'Unknown artist';
    if (!needsArt && !isComp && !genericArtist) return song;

    const curatedOrig = CURATED_TAMIL_SONGS.find(
      (o) => o.id !== song.id && releaseRank(o) === 0 && isSameSong(song, o) && isValidSongArtworkUrl(o.image)
    );
    if (curatedOrig) {
      return mergeMetadataFieldByField(song, curatedOrig, { confidence: 0.92 });
    }

    if (typeof this.activeProvider?.searchSongs === 'function' && (isComp || needsArt)) {
      const cleanTitle = cleanSearchTitle(song.title) || song.title;
      const artistHint = !genericArtist ? String(song.artist).split(',')[0].trim() : '';
      const q = artistHint ? `${cleanTitle} ${artistHint}` : cleanTitle;
      try {
        const candidates = await this.activeProvider.searchSongs(q, 10, { fast: true, lang: song.language || 'all' });
        const orig = (candidates || []).find(
          (c) =>
            c &&
            c.id !== song.id &&
            !isCompilationAlbumName(c.album) &&
            isValidSongArtworkUrl(c.image) &&
            isSameSong(song, c)
        );
        if (orig) {
          return mergeMetadataFieldByField(song, orig, { confidence: 0.9 });
        }
      } catch {
        // Provider unavailable: keep song as-is (without fabricating artwork)
      }
    }

    if (needsArt && song.image) {
      return { ...song, image: null };
    }
    return song;
  }

  /**
   * Get single track by ID (with 10-minute cache)
   * If fresh=true, bypasses the cache and re-fetches from provider.
   * Cache key includes active provider name: `song_${this.providerName}_${id}`.
   */
  async getSong(id, { fresh = false } = {}) {
    const cacheKey = `song_${this.providerName}_${id}`;
    if (!fresh) {
      const cached = musicCache.get(cacheKey);
      if (cached) return cached;
    }

    if (this.providerName === 'youtube' || (typeof id === 'string' && id.startsWith('yt_'))) {
      const ytSong = await this.providers.youtube.getSong(id);
      if (ytSong) {
        musicCache.set(cacheKey, ytSong, 600);
        return ytSong;
      }
    }

    // Check curated tracks
    const curated = CURATED_TAMIL_SONGS.find((s) => s.id === id);
    if (curated) {
      musicCache.set(cacheKey, curated, 600);
      return curated;
    }

    try {
      let song = await this.activeProvider.getSong(id);
      if (song) {
        song = await this.resolveCanonicalSong(song);
        musicCache.set(cacheKey, song, 600);
        return song;
      }
    } catch (e) {
      console.warn(`getSong error [${id}]:`, e.message);
    }
    if (!fresh) {
      const staleSong = musicCache.getStale(cacheKey);
      if (staleSong) return staleSong;
    }
    return null;
  }

  /**
   * Provider-side related songs for the radio. Merges the active provider's recommendations with the curated
   * catalogue's, tolerating any single provider failing. Cached briefly.
   */
  async getRecommendations(id, limit = 30, language = 'tamil') {
    const lang = String(language || 'tamil').toLowerCase().trim() || 'tamil';
    const cacheKey = `reco_${this.providerName}_${id}_${limit}_${lang}`;
    const cached = musicCache.get(cacheKey);
    if (cached) return cached;

    const sources = [this.activeProvider, this.curated].filter((p) => typeof p?.getRecommendations === 'function');
    const settled = await Promise.allSettled(sources.map((p) => p.getRecommendations(id, limit, lang)));
    const seen = new Set();
    const merged = [];
    for (const r of settled) {
      if (r.status !== 'fulfilled') {
        console.warn(`getRecommendations error [${id}]:`, r.reason?.message);
        continue;
      }
      for (const song of r.value || []) {
        if (song?.id && song.id !== id && !seen.has(song.id)) {
          seen.add(song.id);
          merged.push(song);
        }
      }
    }
    const out = merged.slice(0, limit);
    musicCache.set(cacheKey, out, 300);
    return out;
  }

  async getAlbum(id) {
    const curatedMatch = CURATED_ALBUMS.find((a) => a.id === id);
    if (curatedMatch) return curatedMatch;

    try {
      return await this.activeProvider.getAlbum(id);
    } catch (err) {
      console.warn('getAlbum error:', err.message);
      return null;
    }
  }

  async getArtist(id) {
    const curatedMatch = CURATED_ARTISTS.find((a) => a.id === id);
    if (curatedMatch) return curatedMatch;

    try {
      return await this.activeProvider.getArtist(id);
    } catch (err) {
      console.warn('getArtist error:', err.message);
      return null;
    }
  }

  /**
   * Retrieve categorized home feed with 10-minute TTL cache
   */
  async getHomeFeed(allowedLanguages = ['tamil']) {
    const langs = Array.isArray(allowedLanguages) && allowedLanguages.length
      ? [...new Set(allowedLanguages.map((l) => String(l).toLowerCase().trim()).filter(Boolean))].sort()
      : ['tamil'];
    const cacheKey = `home_feed_${this.providerName}_${langs.join(',')}`;
    const cached = musicCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    if (this.providerName === 'youtube') {
      const ytFeed = await this.providers.youtube.getHomeFeed();
      musicCache.set(cacheKey, ytFeed, 600);
      return ytFeed;
    }

    const includesTamil = langs.includes('tamil');
    const extraLangs = langs.filter((l) => l !== 'tamil');

    // Base curated authentic tracks (Tamil)
    const trendingCurated = includesTamil ? CURATED_TAMIL_SONGS.filter((s) => s.category === 'trending') : [];
    const ninetiesCurated = includesTamil ? CURATED_TAMIL_SONGS.filter((s) => s.category === '90s') : [];
    const twoThousandsCurated = includesTamil ? CURATED_TAMIL_SONGS.filter((s) => s.category === '2000s') : [];
    const melodiesCurated = includesTamil ? CURATED_TAMIL_SONGS.filter((s) => s.category === 'melodies') : [];
    const ganaCurated = includesTamil ? CURATED_TAMIL_SONGS.filter((s) => s.category === 'gana') : [];
    const folkCurated = includesTamil ? CURATED_TAMIL_SONGS.filter((s) => s.category === 'folk') : [];

    // Fetch live categories from active provider in parallel
    const tamilQueries = includesTamil
      ? [
          this.activeProvider.searchSongs?.('leo jailer master anirudh tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('vettaiyan goat sai abhyankkar tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('ar rahman 90s hits tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('harris jayaraj hits tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('yuvan shankar raja melodies tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('marana mass aaluma doluma vaathi coming danga maari', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('sid sriram romantic tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('ilaiyaraaja sad evergreen tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('anirudh dhee kuthu beats tamil', 10, { lang: 'tamil' }).catch(() => []) || [],
          this.activeProvider.searchSongs?.('tamil instrumental violin flute', 10, { lang: 'tamil' }).catch(() => []) || []
        ]
      : Array.from({ length: 10 }, () => Promise.resolve([]));

    const extraQueries = extraLangs.map((lang) =>
      Promise.all([
        this.activeProvider.searchSongs?.(`${lang} hit songs`, 10, { lang }).catch(() => []) || [],
        this.activeProvider.searchSongs?.(`${lang} melodies`, 10, { lang }).catch(() => []) || [],
      ])
    );

    const [tamilResults, extraResults] = await Promise.all([
      Promise.all(tamilQueries),
      Promise.all(extraQueries),
    ]);

    const [
      liveTrending,
      liveLatest,
      live90s,
      live2000s,
      liveMelodies,
      liveGana,
      liveLove,
      liveSad,
      liveFolk,
      liveInstrumental
    ] = tamilResults;

    for (const [eTrend, eMel] of extraResults) {
      liveTrending.push(...eTrend);
      liveLatest.push(...eTrend);
      liveMelodies.push(...eMel);
      liveLove.push(...eMel);
    }

    // Combine curated with live results, verifying official film release
    const mergeUnique = (curated, live) => {
      const titles = new Set();
      const result = [];
      for (const s of [...curated, ...live]) {
        if (!s || !s.title || !s.streamUrl || !isOfficialFilmRelease(s, langs)) continue;
        const norm = s.title.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!titles.has(norm)) {
          titles.add(norm);
          result.push(s);
        }
      }
      return result;
    };

    const feed = {
      trending: mergeUnique(trendingCurated, liveTrending),
      latest: liveLatest.length > 0 ? mergeUnique([], liveLatest) : trendingCurated,
      gana: mergeUnique(ganaCurated, liveGana),
      nineties: mergeUnique(ninetiesCurated, live90s),
      twoThousands: mergeUnique(twoThousandsCurated, live2000s),
      melodies: mergeUnique(melodiesCurated, liveMelodies),
      love: liveLove.length > 0 ? mergeUnique([], liveLove) : melodiesCurated,
      sad: liveSad.length > 0 ? mergeUnique([], liveSad) : ninetiesCurated,
      folk: mergeUnique(folkCurated, liveFolk),
      instrumental: liveInstrumental.length > 0 ? liveInstrumental : ninetiesCurated,
      popularAlbums: CURATED_ALBUMS,
      popularArtists: CURATED_ARTISTS,
      albums: CURATED_ALBUMS,
      artists: CURATED_ARTISTS
    };

    musicCache.set(cacheKey, feed, 600); // 10 minutes TTL
    return feed;
  }

  async health() {
    const providerHealth = await this.activeProvider.healthCheck();
    return {
      status: 'operational',
      activeProvider: this.providerName,
      cache: musicCache.stats(),
      circuitBreaker: this.activeProvider.getHealth?.() || null,
      providerDetails: providerHealth
    };
  }
}

export const musicService = new MusicProviderManager();
