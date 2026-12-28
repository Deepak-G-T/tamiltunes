import { MusicProvider } from './musicProvider.js';
import { config } from '../../config/env.js';
import { detectLanguage } from './searchHelpers.js';
import { musicCache } from '../cacheService.js';

const decodeHtml = (s) =>
  String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const OFFICIAL_CHANNEL_RE = /\b(topic|vevo|official|sony\s*music|saregama|think\s*music|divo|t-?series|sun\s*tv|sun\s*pictures|aditya\s*music|zee\s*music|lahari|tips|yrf|eros)\b/i;
const DERIVATIVE_YT_RE = /\b(remix|lo-?fi|slowed|reverb|karaoke|instrumental|8d|mashup|cover|reaction|shorts|status|ringtone)\b/i;
const inflightFallback = new Map();
const QUOTA_COOLDOWN_MS = Math.max(1000, Number(process.env.YOUTUBE_QUOTA_COOLDOWN_MS || 30 * 60 * 1000));
const YT_SEARCH_CACHE_TTL_SEC = Math.max(60, Number(process.env.YOUTUBE_SEARCH_CACHE_TTL_SEC || 1800));
let quotaExhaustedUntil = 0;

export const isYouTubeQuotaExhausted = (now = Date.now()) => now < quotaExhaustedUntil;
export const resetYouTubeQuotaState = () => { quotaExhaustedUntil = 0; };

export function parseIsoDuration(iso) {
  const m = String(iso || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

export function extractYouTubeVideoId(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  if (YT_ID_RE.test(text)) return text;
  try {
    const u = new URL(text);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return YT_ID_RE.test(id) ? id : null;
    }
    if (host === 'music.youtube.com' || host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && YT_ID_RE.test(v)) return v;
      const embedMatch = u.pathname.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})/);
      if (embedMatch) return embedMatch[1];
    }
  } catch {
    return null;
  }
  return null;
}

function buildFallbackSong(videoId, snippet, { durationSec = 210, durationEstimated = true, lang = 'all', confidence = 'medium', isOfficialChannel = false } = {}) {
  const title = decodeHtml(snippet?.title || 'YouTube Track');
  const artist = decodeHtml(snippet?.channelTitle || 'YouTube Music');
  const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&enablejsapi=1`;
  return {
    id: `yt_${videoId}`,
    title,
    artist,
    singers: artist,
    album: 'YouTube',
    duration: durationSec > 0 ? durationSec : 210,
    durationEstimated,
    image: snippet?.thumbnails?.high?.url || snippet?.thumbnails?.medium?.url || snippet?.thumbnails?.default?.url || '',
    youtubeId: videoId,
    videoId,
    embedUrl,
    streamUrl: embedUrl,
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    isOfficialChannel,
    confidence,
    language: detectLanguage({ title, album: 'YouTube', language: lang !== 'all' ? lang : '' }),
  };
}

/**
 * Validated YouTube Data API fallback search for tracks unavailable in JioSaavn.
 * Deduplicates concurrent requests, caches responses, checks embeddability/duration, and handles quota exhaustion cleanly.
 */
export async function searchYouTubeFallbackDetailed(
  query,
  { apiKey = config.youtubeApiKey, lang = 'all', limit = 6, artist = '', album = '', composer = '', duration = 0, fetchFn = fetch, cache = musicCache } = {}
) {
  const q = String(query || '').trim();
  if (!q) return { songs: [], quotaExhausted: false, reason: 'empty_query' };
  if (!apiKey) return { songs: [], quotaExhausted: false, reason: 'missing_api_key' };
  if (isYouTubeQuotaExhausted()) {
    return { songs: [], quotaExhausted: true, reason: 'quota_exceeded_cached' };
  }

  const directVideoId = extractYouTubeVideoId(q);
  const searchTerms = directVideoId ? directVideoId : [q, album, artist, composer].filter(Boolean).join(' ').trim();
  const cacheKey = `yt_fb:${lang}:${limit}:${Number(duration || 0)}:${searchTerms.toLowerCase()}`;
  const cached = cache?.get ? cache.get(cacheKey) : null;
  if (cached) return cached;

  if (inflightFallback.has(cacheKey)) {
    return inflightFallback.get(cacheKey);
  }

  const run = (async () => {
    const fetchWithTimeout = async (url) => {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 5000);
      try {
        return await fetchFn(url, { signal: controller.signal });
      } finally {
        clearTimeout(tid);
      }
    };

    try {
      let candidateItems = [];

      if (directVideoId) {
        candidateItems = [{ id: { videoId: directVideoId }, snippet: null }];
      } else {
        const qLower = searchTerms.toLowerCase();
        const hint = lang === 'tamil' || lang === 'all'
          ? (qLower.includes('tamil') ? `${searchTerms} song` : `${searchTerms} tamil song`)
          : (qLower.includes(lang) ? `${searchTerms} song` : `${searchTerms} ${lang} song`);
        const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&videoCategoryId=10&maxResults=${Math.min(10, Math.max(1, limit))}&q=${encodeURIComponent(hint)}&key=${encodeURIComponent(apiKey)}`;
        const res = await fetchWithTimeout(searchUrl);
        if (res?.status === 403 || res?.status === 429) {
          quotaExhaustedUntil = Date.now() + QUOTA_COOLDOWN_MS;
          const qPayload = { songs: [], quotaExhausted: true, reason: 'quota_exceeded' };
          if (cache?.set) cache.set(cacheKey, qPayload, 120);
          return qPayload;
        }
        if (!res?.ok) return { songs: [], quotaExhausted: false, reason: 'upstream_error' };
        const json = await res.json();
        candidateItems = json?.items || [];
      }

      const ids = candidateItems.map((i) => i?.id?.videoId).filter((id) => id && YT_ID_RE.test(id));
      if (ids.length === 0) return { songs: [], quotaExhausted: false, reason: 'no_results' };

      // Batch validate embeddability, availability, and duration via videos.list (1 quota unit)
      let detailsById = new Map();
      try {
        const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status&id=${ids.join(',')}&key=${encodeURIComponent(apiKey)}`;
        const dRes = await fetchWithTimeout(detailsUrl);
        if (dRes?.status === 403 || dRes?.status === 429) {
          quotaExhaustedUntil = Date.now() + QUOTA_COOLDOWN_MS;
          const qPayload = { songs: [], quotaExhausted: true, reason: 'quota_exceeded' };
          if (cache?.set) cache.set(cacheKey, qPayload, 120);
          return qPayload;
        }
        if (dRes?.ok) {
          const dJson = await dRes.json();
          for (const v of dJson?.items || []) {
            if (v?.id) detailsById.set(v.id, v);
          }
        }
      } catch {
        // If videos.list fails transiently, fall back to search snippets when available
      }

      const queryWantsDerivative = DERIVATIVE_YT_RE.test(searchTerms);
      const targetDur = Number(duration || 0);
      const ranked = [];

      for (const item of candidateItems) {
        const videoId = item?.id?.videoId;
        if (!videoId || !YT_ID_RE.test(videoId)) continue;
        const detail = detailsById.get(videoId);
        const snippet = detail?.snippet || item?.snippet;
        if (!snippet?.title) continue;

        if (detail?.status) {
          if (detail.status.embeddable === false) continue;
          if (detail.status.privacyStatus && detail.status.privacyStatus !== 'public') continue;
        }

        const durationSec = detail?.contentDetails?.duration ? parseIsoDuration(detail.contentDetails.duration) : 0;
        if (durationSec > 0 && !directVideoId && (durationSec < 45 || durationSec > 900)) {
          continue; // skip shorts/teasers and full-album jukeboxes
        }

        const title = decodeHtml(snippet.title);
        const channel = decodeHtml(snippet.channelTitle || '');
        if (!directVideoId && !queryWantsDerivative && DERIVATIVE_YT_RE.test(title)) {
          continue;
        }

        const isOfficialChannel = OFFICIAL_CHANNEL_RE.test(channel);
        let rank = isOfficialChannel ? 2 : 0;
        if (targetDur > 0 && durationSec > 0) {
          const diff = Math.abs(targetDur - durationSec);
          if (diff <= 10) rank += 2;
          else if (diff > 45) rank -= 2;
        }
        const confidence = directVideoId || rank >= 3 ? 'high' : rank >= 1 ? 'medium' : 'low';

        ranked.push({
          rank,
          song: buildFallbackSong(videoId, snippet, {
            durationSec,
            durationEstimated: durationSec === 0,
            lang,
            confidence,
            isOfficialChannel,
          }),
        });
      }

      ranked.sort((a, b) => b.rank - a.rank);
      const result = {
        songs: ranked.slice(0, limit).map((r) => r.song),
        quotaExhausted: false,
        reason: ranked.length > 0 ? 'ok' : 'no_embeddable_matches',
      };
      if (cache?.set && result.songs.length > 0) {
        cache.set(cacheKey, result, 3600);
      }
      return result;
    } catch {
      return { songs: [], quotaExhausted: false, reason: 'network_error' };
    } finally {
      inflightFallback.delete(cacheKey);
    }
  })();

  inflightFallback.set(cacheKey, run);
  return run;
}

/**
 * Fallback YouTube Data API search for songs/Tamil dubs not present in JioSaavn's audio catalog.
 * Returns [] safely when YOUTUBE_API_KEY is not configured or on upstream error.
 */
export async function searchYouTubeFallback(query, opts = {}) {
  const res = await searchYouTubeFallbackDetailed(query, opts);
  return res.songs;
}

export const YOUTUBE_TAMIL_COLLECTION = [
  {
    id: 'yt_badass_leo',
    title: 'Badass (Leo)',
    artist: 'Anirudh Ravichander',
    singers: 'Anirudh Ravichander',
    album: 'Leo',
    duration: 229,
    image: 'https://c.saavncdn.com/415/Leo-Original-Motion-Picture-Soundtrack-English-2023-20231019170311-500x500.jpg',
    youtubeId: 'IqwIOlhfCak',
    embedUrl: 'https://www.youtube-nocookie.com/embed/IqwIOlhfCak?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/IqwIOlhfCak?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'IqwIOlhfCak',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sony Music South)'
  },
  {
    id: 'yt_hukum_jailer',
    title: 'Hukum - Thalaivar Alappara',
    artist: 'Anirudh Ravichander, Super Subu',
    singers: 'Anirudh Ravichander',
    album: 'Jailer',
    duration: 206,
    image: 'https://c.saavncdn.com/187/Jailer-Tamil-2023-20230728081443-500x500.jpg',
    youtubeId: '1F3hm6MfR1k',
    embedUrl: 'https://www.youtube-nocookie.com/embed/1F3hm6MfR1k?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/1F3hm6MfR1k?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: '1F3hm6MfR1k',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sun TV)'
  },
  {
    id: 'yt_naa_ready',
    title: 'Naa Ready',
    artist: 'Thalapathy Vijay, Anirudh Ravichander',
    singers: 'Thalapathy Vijay, Anirudh Ravichander',
    album: 'Leo',
    duration: 248,
    image: 'https://c.saavncdn.com/415/Leo-Original-Motion-Picture-Soundtrack-English-2023-20231019170311-500x500.jpg',
    youtubeId: 'szvt1vD0Uug',
    embedUrl: 'https://www.youtube-nocookie.com/embed/szvt1vD0Uug?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/szvt1vD0Uug?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'szvt1vD0Uug',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sony Music South)'
  },
  {
    id: 'yt_aalaporaan_thamizhan',
    title: 'Aalaporaan Thamizhan',
    artist: 'A.R. Rahman, Kailash Kher, D. Sathyaprakash',
    singers: 'Kailash Kher, D. Sathyaprakash',
    album: 'Mersal',
    duration: 348,
    image: 'https://c.saavncdn.com/568/Mersal-Tamil-2017-20170820-500x500.jpg',
    youtubeId: 'xsbLtHql4g8',
    embedUrl: 'https://www.youtube-nocookie.com/embed/xsbLtHql4g8?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/xsbLtHql4g8?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'xsbLtHql4g8',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sony Music South)'
  },
  {
    id: 'yt_vaathi_coming',
    title: 'Vaathi Coming',
    artist: 'Anirudh Ravichander, Gana Balachandar',
    singers: 'Anirudh Ravichander, Gana Balachandar',
    album: 'Master',
    duration: 230,
    image: 'https://c.saavncdn.com/169/Master-Tamil-2020-20201202164426-500x500.jpg',
    youtubeId: 'fRD_3vJagxk',
    embedUrl: 'https://www.youtube-nocookie.com/embed/fRD_3vJagxk?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/fRD_3vJagxk?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'fRD_3vJagxk',
    category: 'gana',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sony Music South)'
  },
  {
    id: 'yt_arabic_kuthu',
    title: 'Arabic Kuthu - Halamithi Habibo',
    artist: 'Anirudh Ravichander, Jonita Gandhi',
    singers: 'Anirudh Ravichander, Jonita Gandhi',
    album: 'Beast',
    duration: 280,
    image: 'https://c.saavncdn.com/433/Beast-Tamil-2022-20220504194042-500x500.jpg',
    youtubeId: 'KUN5Uf9mObQ',
    embedUrl: 'https://www.youtube-nocookie.com/embed/KUN5Uf9mObQ?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/KUN5Uf9mObQ?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'KUN5Uf9mObQ',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sun TV)'
  },
  {
    id: 'yt_kaavaalaa',
    title: 'Kaavaalaa',
    artist: 'Anirudh Ravichander, Shilpa Rao',
    singers: 'Anirudh Ravichander, Shilpa Rao',
    album: 'Jailer',
    duration: 190,
    image: 'https://c.saavncdn.com/187/Jailer-Tamil-2023-20230728081443-500x500.jpg',
    youtubeId: 'RVLNBVK8auM',
    embedUrl: 'https://www.youtube-nocookie.com/embed/RVLNBVK8auM?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/RVLNBVK8auM?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'RVLNBVK8auM',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sun TV)'
  },
  {
    id: 'yt_rowdy_baby',
    title: 'Rowdy Baby',
    artist: 'Dhanush, Dhee, Yuvan Shankar Raja',
    singers: 'Dhanush, Dhee',
    album: 'Maari 2',
    duration: 282,
    image: 'https://c.saavncdn.com/006/Maari-2-Tamil-2018-20181106-500x500.jpg',
    youtubeId: 'x6Q7c9RyMzk',
    embedUrl: 'https://www.youtube-nocookie.com/embed/x6Q7c9RyMzk?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/x6Q7c9RyMzk?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'x6Q7c9RyMzk',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Wunderbar Films)'
  },
  {
    id: 'yt_kolaveri_di',
    title: 'Why This Kolaveri Di',
    artist: 'Anirudh Ravichander, Dhanush',
    singers: 'Dhanush',
    album: '3',
    duration: 250,
    image: 'https://c.saavncdn.com/469/3-Tamil-2011-500x500.jpg',
    youtubeId: 'YR12Z8f1Dh8',
    embedUrl: 'https://www.youtube-nocookie.com/embed/YR12Z8f1Dh8?autoplay=1&enablejsapi=1',
    streamUrl: 'https://www.youtube-nocookie.com/embed/YR12Z8f1Dh8?autoplay=1&enablejsapi=1',
    isPlayable: true,
    provider: 'youtube',
    source: 'youtube',
    videoId: 'YR12Z8f1Dh8',
    category: 'trending',
    licenseNotice: 'Official YouTube IFrame Player Embed (Sony Music South)'
  }
];

export class YouTubeIframeProvider extends MusicProvider {
  constructor() {
    super('youtube');
  }

  async searchTracks(query, options = {}) {
    const q = (query || '').toLowerCase().trim();
    const matches = YOUTUBE_TAMIL_COLLECTION.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        (s.album && s.album.toLowerCase().includes(q))
    );

    return {
      songs: matches,
      albums: [],
      artists: []
    };
  }

  async getSong(id) {
    const clean = id.replace(/^yt_/, '');
    const curated = YOUTUBE_TAMIL_COLLECTION.find((s) => s.id === id || s.id === `yt_${clean}`);
    if (curated) return curated;
    if (YT_ID_RE.test(clean)) {
      const embedUrl = `https://www.youtube-nocookie.com/embed/${clean}?autoplay=1&enablejsapi=1`;
      return {
        id: `yt_${clean}`,
        title: 'YouTube Track',
        artist: 'YouTube Music',
        singers: 'YouTube Music',
        album: 'YouTube',
        duration: 210,
        durationEstimated: true,
        image: `https://i.ytimg.com/vi/${clean}/hqdefault.jpg`,
        youtubeId: clean,
        videoId: clean,
        embedUrl,
        streamUrl: embedUrl,
        isPlayable: true,
        provider: 'youtube',
        source: 'youtube',
        language: 'tamil',
      };
    }
    return null;
  }

  async getHomeFeed() {
    const trending = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.category === 'trending');
    const gana = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.category === 'gana');
    const latest = YOUTUBE_TAMIL_COLLECTION.slice(0, 4);
    const melodies = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.id === 'yt_aalaporaan_thamizhan' || s.id === 'yt_kaavaalaa');
    const nineties = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.id === 'yt_aalaporaan_thamizhan');
    const twoThousands = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.id === 'yt_kolaveri_di');
    const love = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.id === 'yt_kaavaalaa' || s.id === 'yt_rowdy_baby');
    const sad = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.id === 'yt_kolaveri_di');
    const folk = YOUTUBE_TAMIL_COLLECTION.filter((s) => s.id === 'yt_rowdy_baby' || s.id === 'yt_arabic_kuthu');
    const instrumental = YOUTUBE_TAMIL_COLLECTION.slice(0, 2);

    return {
      trending,
      latest,
      gana,
      melodies,
      nineties,
      twoThousands,
      love,
      sad,
      folk,
      instrumental,
      popularAlbums: [
        {
          id: 'yt_album_leo',
          name: 'Leo',
          title: 'Leo',
          artist: 'Anirudh Ravichander',
          music: 'Anirudh Ravichander',
          year: '2023',
          image: 'https://c.saavncdn.com/415/Leo-Original-Motion-Picture-Soundtrack-English-2023-20231019170311-500x500.jpg',
          songs: YOUTUBE_TAMIL_COLLECTION.filter((s) => s.album === 'Leo')
        },
        {
          id: 'yt_album_jailer',
          name: 'Jailer',
          title: 'Jailer',
          artist: 'Anirudh Ravichander',
          music: 'Anirudh Ravichander',
          year: '2023',
          image: 'https://c.saavncdn.com/187/Jailer-Tamil-2023-20230728081443-500x500.jpg',
          songs: YOUTUBE_TAMIL_COLLECTION.filter((s) => s.album === 'Jailer')
        }
      ],
      popularArtists: [
        {
          id: 'yt_artist_anirudh',
          name: 'Anirudh Ravichander',
          role: 'Music Director & Singer',
          image: 'https://c.saavncdn.com/artists/Anirudh_Ravichander_003_20260121134149_500x500.jpg',
          topSongs: YOUTUBE_TAMIL_COLLECTION.filter((s) => s.artist.includes('Anirudh'))
        }
      ],
      albums: [
        {
          id: 'yt_album_leo',
          name: 'Leo',
          title: 'Leo',
          artist: 'Anirudh Ravichander',
          music: 'Anirudh Ravichander',
          year: '2023',
          image: 'https://c.saavncdn.com/415/Leo-Original-Motion-Picture-Soundtrack-English-2023-20231019170311-500x500.jpg',
          songs: YOUTUBE_TAMIL_COLLECTION.filter((s) => s.album === 'Leo')
        }
      ],
      artists: [
        {
          id: 'yt_artist_anirudh',
          name: 'Anirudh Ravichander',
          role: 'Music Director & Singer',
          image: 'https://c.saavncdn.com/artists/Anirudh_Ravichander_003_20260121134149_500x500.jpg',
          topSongs: YOUTUBE_TAMIL_COLLECTION.filter((s) => s.artist.includes('Anirudh'))
        }
      ]
    };
  }
}
