import { MusicProvider } from './musicProvider.js';
import { config } from '../../config/env.js';
import { detectLanguage } from './searchHelpers.js';

const decodeHtml = (s) =>
  String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Fallback YouTube Data API search for songs/Tamil dubs not present in JioSaavn's audio catalog.
 * Returns [] safely when YOUTUBE_API_KEY is not configured or on upstream error.
 */
export async function searchYouTubeFallback(query, { apiKey = config.youtubeApiKey, lang = 'all', limit = 6, fetchFn = fetch } = {}) {
  const q = String(query || '').trim();
  if (!apiKey || !q) return [];
  const qLower = q.toLowerCase();
  const hint = lang === 'tamil' || lang === 'all'
    ? (qLower.includes('tamil') ? `${q} song` : `${q} tamil song`)
    : (qLower.includes(lang) ? `${q} song` : `${q} ${lang} song`);
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&videoCategoryId=10&maxResults=${Math.min(10, Math.max(1, limit))}&q=${encodeURIComponent(hint)}&key=${encodeURIComponent(apiKey)}`;
  try {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5000);
    const res = await fetchFn(url, { signal: controller.signal });
    clearTimeout(tid);
    if (!res?.ok) return [];
    const json = await res.json();
    const out = [];
    for (const item of json?.items || []) {
      const videoId = item?.id?.videoId;
      const snippet = item?.snippet;
      if (!videoId || !YT_ID_RE.test(videoId) || !snippet?.title) continue;
      const title = decodeHtml(snippet.title);
      const artist = decodeHtml(snippet.channelTitle || 'YouTube Music');
      const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&enablejsapi=1`;
      out.push({
        id: `yt_${videoId}`,
        title,
        artist,
        singers: artist,
        album: 'YouTube',
        duration: 210,
        durationEstimated: true,
        image: snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || '',
        youtubeId: videoId,
        videoId,
        embedUrl,
        streamUrl: embedUrl,
        isPlayable: true,
        provider: 'youtube',
        source: 'youtube',
        language: detectLanguage({ title, album: 'YouTube', language: lang !== 'all' ? lang : '' }),
      });
    }
    return out;
  } catch {
    return [];
  }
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
