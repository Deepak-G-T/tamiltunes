import { JioSaavnProvider } from './jiosaavnProvider.js';
import { YouTubeIframeProvider } from './youtubeIframeProvider.js';
import { LocalAudioProvider, CURATED_TAMIL_SONGS, CURATED_ALBUMS, CURATED_ARTISTS } from './localAudioProvider.js';
import { musicCache } from '../cacheService.js';
import { config } from '../../config/env.js';
import { db } from '../../prisma/client.js';
import { collapseSongGroups, dedupeHomeFeedGlobally, HOME_SHELF_PRIORITY } from '../dedupe/songGroups.js';
import {
  normalizeQuery,
  collapseTransliteration,
  isExactTitleMatch,
  rerankSongs,
  suggestDidYouMean,
} from '../search/matcher.js';
import { attachStoredAlbumFieldsList, scheduleCanonicalAlbumResolution } from '../albums/albumBackgroundResolver.js';

// Recognized official Tamil cinema distributors, indie channels, and devotional labels
const OFFICIAL_LABELS = [
  'sony', 'saregama', 'think music', 'divo', 'lahari', 't-series',
  'zee music', 'muzik247', 'star music', 'ayngaran', 'five star',
  'mass audios', 'sun pictures', 'lyca', 'trend music', 'noise and grains',
  'ananda audio', 'rajshri', 'tips', 'universal', 'warner', 'think indie',
  'dvo', 'aditya music', 'v creations', 'gemini', 'junglee music', 'trendmusic',
  'symphony', 'giri', 'ramana', 'divine'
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
  /\btrending\s+(version|gana|status)\b/i,
  /salem\s+gana/i,
  /gana\s+surya/i,
  /gana\s+suriya/i,
  /gana\s+velu/i
];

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
 * Rejects obvious spam audio formats, amateur meme songs, and remix variants.
 * Does NOT apply artist-whitelist signals, so getAlbum keeps all legitimate album tracks.
 */
export const isSpamTrack = (song) => {
  if (!song) return false;
  const combined = `${song.title || ''} ${song.artist || ''} ${song.album || ''} ${song.singers || ''}`.toLowerCase();
  return (
    SPAM_PATTERNS.some((pattern) => pattern.test(combined)) ||
    /\b(remix|remake|mashup|chill\s*trap|lo-?fi|flip)\b/i.test(song.title || '')
  );
};

/**
 * Validates whether a song originates from an official film release or reputable label
 * Uses positive signals (official label, "From <film>", recognized composer/singer)
 * with a short junk filter for obvious spam.
 */
export const isOfficialFilmRelease = (song) => {
  if (!song) return false;
  const combined = `${song.title || ''} ${song.artist || ''} ${song.album || ''} ${song.singers || ''}`.toLowerCase();

  // Reject non-Tamil languages (must be Tamil or unclassified single)
  const lang = (song.language || song.more_info?.language || '').toLowerCase().trim();
  if (lang && lang !== 'tamil' && lang !== 'unknown') {
    return false;
  }
  if (
    combined.includes('[telugu]') ||
    combined.includes('[hindi]') ||
    combined.includes('[kannada]') ||
    combined.includes('[malayalam]') ||
    combined.includes('[punjabi]') ||
    combined.includes('[marathi]')
  ) {
    return false;
  }

  // Reject obvious spam audio formats and amateur remix variants
  if (isSpamTrack(song)) {
    return false;
  }

  // Curated catalog and verified YouTube collection are pre-verified
  if (song.id && (song.id.startsWith('tt_') || song.id.startsWith('yt_'))) {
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
   * Search tracks via active provider (with 10-minute cache, max 3 upstream calls).
   */
  async searchTracks(query, options = {}) {
    const rawQuery = String(query || '').trim();
    const q = rawQuery.toLowerCase();
    const type = options.type || 'all';
    const wantExplain = Boolean(options.explain) && config.nodeEnv !== 'production';
    const cacheKey = `search_${this.providerName}_${q}_${type}`;

    if (!wantExplain) {
      const cached = musicCache.get(cacheKey);
      if (cached) return cached;
    }

    if (this.providerName === 'youtube') {
      const ytData = await this.providers.youtube.searchTracks(query, options);
      musicCache.set(cacheKey, ytData, 600);
      return ytData;
    }

    let result = { songs: [], albums: [], artists: [] };
    const explain = wantExplain ? [] : null;
    const rawSongs = [];
    const seenRawIds = new Set();

    // Build up to 2 query variants (primary + normalized/collapsed, capped at 3 upstream calls total)
    const normVariant = normalizeQuery(rawQuery);
    const collapsedVariant = collapseTransliteration(rawQuery);
    const queryVariants = [rawQuery];
    if (normVariant && normVariant !== q && !queryVariants.includes(normVariant)) {
      queryVariants.push(normVariant);
    } else if (collapsedVariant && collapsedVariant !== q && !queryVariants.includes(collapsedVariant)) {
      queryVariants.push(collapsedVariant);
    }

    const pushRawSongs = (songs = []) => {
      for (const s of songs) {
        if (!s) continue;
        const key = s.id || `${s.title}__${s.artist}`;
        if (seenRawIds.has(key)) continue;
        seenRawIds.add(key);
        rawSongs.push(s);
      }
    };

    // 1. Query active provider (max 3 upstream calls)
    let upstreamCalls = 0;
    for (const qv of queryVariants.slice(0, 3)) {
      upstreamCalls++;
      try {
        const liveData = await this.activeProvider.search(qv, type);
        if (liveData) {
          pushRawSongs(liveData.songs || []);
          if (upstreamCalls === 1) {
            result.albums = liveData.albums || [];
            result.artists = liveData.artists || [];
          }
        }
      } catch (err) {
        console.warn(`Provider [${this.providerName}] search query error:`, err.message);
      }
    }

    // Filter with explain logging; NEVER drop exact-title match solely due to artist whitelist
    const filteredSongs = [];
    for (const s of rawSongs) {
      if (!s.streamUrl) {
        if (explain) explain.push({ id: s.id, title: s.title, reason: 'no_stream_url' });
        continue;
      }
      if (isSpamTrack(s)) {
        if (explain) explain.push({ id: s.id, title: s.title, reason: 'spam_track' });
        continue;
      }
      const lang = String(s.language || '').toLowerCase().trim();
      const nonTamilExplicit =
        (lang && lang !== 'tamil' && lang !== 'ta') ||
        /\((?:telugu|hindi|kannada|malayalam|punjabi|marathi)\)|\[(?:telugu|hindi|kannada|malayalam|punjabi|marathi)\]/i.test(
          `${s.title || ''} ${s.album || ''}`
        );
      if (nonTamilExplicit) {
        if (explain) explain.push({ id: s.id, title: s.title, reason: 'non_tamil_language' });
        continue;
      }
      const exactTitle = isExactTitleMatch(rawQuery, s.title);
      if (!exactTitle && !isOfficialFilmRelease(s)) {
        if (explain) explain.push({ id: s.id, title: s.title, reason: 'artist_whitelist' });
        continue;
      }
      filteredSongs.push(s);
    }

    // 2. Augment with curated authentic Tamil tracks if matched
    const curatedMatches = CURATED_TAMIL_SONGS.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        (s.album && s.album.toLowerCase().includes(q)) ||
        (normVariant && normalizeQuery(s.title).includes(normVariant))
    );

    const combinedSongs = [...curatedMatches, ...filteredSongs];
    const collapsed = collapseSongGroups(combinedSongs).map(({ best, others }) => ({
      ...best,
      ...(others.length > 0 ? { otherVersions: others } : {}),
    }));

    // 3. Rerank with shared matcher and compute didYouMean when best score is low
    const ranked = rerankSongs(rawQuery, collapsed);
    const didYouMean = suggestDidYouMean(rawQuery, ranked);
    result.songs = attachStoredAlbumFieldsList(ranked.map((r) => r.song));
    if (didYouMean) result.didYouMean = didYouMean;
    if (explain) result.explain = explain;

    scheduleCanonicalAlbumResolution(result.songs, { provider: this.activeProvider, database: db });

    // Curated albums match
    if (type === 'all' || type === 'albums') {
      const matchedAlbums = CURATED_ALBUMS.filter(
        (a) => a.name.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
      );
      for (const a of matchedAlbums) {
        if (!result.albums.some((al) => al.name.toLowerCase() === a.name.toLowerCase())) {
          result.albums.unshift(a);
        }
      }
    }

    // Curated artists match
    if (type === 'all' || type === 'artists') {
      const matchedArtists = CURATED_ARTISTS.filter((a) => a.name.toLowerCase().includes(q));
      for (const a of matchedArtists) {
        if (!result.artists.some((ar) => ar.name.toLowerCase() === a.name.toLowerCase())) {
          result.artists.unshift(a);
        }
      }
    }

    if (!wantExplain) {
      musicCache.set(cacheKey, result, 600); // 10 minute TTL
    }
    return result;
  }

  // Compatibility alias
  async search(query, type = 'all') {
    return this.searchTracks(query, { type });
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
      const song = await this.activeProvider.getSong(id);
      if (song) {
        musicCache.set(cacheKey, song, 600);
        return song;
      }
    } catch (e) {
      console.warn(`getSong error [${id}]:`, e.message);
    }
    return null;
  }

  async getAlbum(id) {
    const curatedMatch = CURATED_ALBUMS.find((a) => a.id === id);
    if (curatedMatch) return curatedMatch;

    try {
      const album = await this.activeProvider.getAlbum(id);
      if (album && Array.isArray(album.songs)) {
        return { ...album, songs: album.songs.filter((s) => !isSpamTrack(s)) };
      }
      return album;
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
  async getHomeFeed() {
    const cacheKey = `home_feed_${this.providerName}`;
    const cached = musicCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    if (this.providerName === 'youtube') {
      const ytFeed = await this.providers.youtube.getHomeFeed();
      musicCache.set(cacheKey, ytFeed, 600);
      return ytFeed;
    }

    // Base curated authentic tracks
    const trendingCurated = CURATED_TAMIL_SONGS.filter((s) => s.category === 'trending');
    const ninetiesCurated = CURATED_TAMIL_SONGS.filter((s) => s.category === '90s');
    const twoThousandsCurated = CURATED_TAMIL_SONGS.filter((s) => s.category === '2000s');
    const melodiesCurated = CURATED_TAMIL_SONGS.filter((s) => s.category === 'melodies');
    const ganaCurated = CURATED_TAMIL_SONGS.filter((s) => s.category === 'gana');
    const folkCurated = CURATED_TAMIL_SONGS.filter((s) => s.category === 'folk');

    // Fetch live categories from active provider in parallel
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
    ] = await Promise.all([
      this.activeProvider.searchSongs?.('leo jailer master anirudh tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('vettaiyan goat sai abhyankkar tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('ar rahman 90s hits tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('harris jayaraj hits tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('yuvan shankar raja melodies tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('marana mass aaluma doluma vaathi coming danga maari', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('sid sriram romantic tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('ilaiyaraaja sad evergreen tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('anirudh dhee kuthu beats tamil', 10).catch(() => []) || [],
      this.activeProvider.searchSongs?.('tamil instrumental violin flute', 10).catch(() => []) || []
    ]);

    // Combine curated with live results, verifying official film release
    const filterOfficial = (curated, live) =>
      [...curated, ...live].filter((s) => s && s.title && s.streamUrl && isOfficialFilmRelease(s));

    const rawFeed = {
      trending: filterOfficial(trendingCurated, liveTrending),
      latest: liveLatest.length > 0 ? filterOfficial([], liveLatest) : filterOfficial(trendingCurated, []),
      gana: filterOfficial(ganaCurated, liveGana),
      nineties: filterOfficial(ninetiesCurated, live90s),
      twoThousands: filterOfficial(twoThousandsCurated, live2000s),
      melodies: filterOfficial(melodiesCurated, liveMelodies),
      love: liveLove.length > 0 ? filterOfficial([], liveLove) : filterOfficial(melodiesCurated, []),
      sad: liveSad.length > 0 ? filterOfficial([], liveSad) : filterOfficial(ninetiesCurated, []),
      folk: filterOfficial(folkCurated, liveFolk),
      instrumental: liveInstrumental.length > 0
        ? liveInstrumental.filter((s) => s && s.title && s.streamUrl && !isSpamTrack(s))
        : filterOfficial(ninetiesCurated, []),
      popularAlbums: CURATED_ALBUMS,
      popularArtists: CURATED_ARTISTS,
      albums: CURATED_ALBUMS,
      artists: CURATED_ARTISTS
    };

    const { feed: dedupedFeed } = dedupeHomeFeedGlobally(rawFeed, HOME_SHELF_PRIORITY, 10);
    const allShelfSongs = [];
    for (const key of HOME_SHELF_PRIORITY) {
      dedupedFeed[key] = attachStoredAlbumFieldsList(dedupedFeed[key] || []);
      allShelfSongs.push(...dedupedFeed[key]);
    }
    scheduleCanonicalAlbumResolution(allShelfSongs, { provider: this.activeProvider, database: db });

    musicCache.set(cacheKey, dedupedFeed, 600); // 10 minutes TTL
    return dedupedFeed;
  }

  async health() {
    const providerHealth = await this.activeProvider.healthCheck();
    return {
      status: 'operational',
      activeProvider: this.providerName,
      cache: musicCache.stats(),
      providerDetails: providerHealth
    };
  }
}

export const musicService = new MusicProviderManager();
