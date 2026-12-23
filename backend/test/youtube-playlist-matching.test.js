import assert from 'node:assert/strict';
import {
  isYouTubeTrack,
  isEntertainmentOrLabelChannel,
  extractArtistFromChannel,
  parseYouTubeTrackMetadata,
  normalizeTanglish,
  scoreYouTubeCandidate,
  buildYouTubeSearchQueries,
  matchYouTubeTrack,
  isSameImportRecording,
  clusterImportRecordings,
} from '../src/services/playlistImport/youtubeMatching.js';
import {
  matchOneSong,
  matchBatch,
  _resetLookups,
} from '../src/services/playlistImport/matcher.js';
import { readPlaylist } from '../src/services/playlistImport/playlistUrlResolver.js';

console.log('--- YouTube Playlist Matching Regression Tests ---');

// 1. Source detection
assert.equal(isYouTubeTrack({ sourceUrl: 'https://music.youtube.com/watch?v=abc12345678' }), true);
assert.equal(isYouTubeTrack({ sourceUrl: 'https://www.youtube.com/watch?v=abc12345678' }), true);
assert.equal(isYouTubeTrack({ sourceUrl: 'https://youtu.be/abc12345678' }), true);
assert.equal(isYouTubeTrack({ provider: 'youtube', title: 'Test' }), true);
assert.equal(isYouTubeTrack({ channel: 'SonyMusicSouthVEVO', title: 'Test' }), true);
assert.equal(isYouTubeTrack({ sourceUrl: 'https://open.spotify.com/track/123', title: 'Test' }), false);
assert.equal(isYouTubeTrack({ title: 'Naa Ready', artist: 'Anirudh' }), false);

// 2. Label / entertainment channel classification
for (const label of [
  'SonyMusicSouthVEVO',
  'Sony Music South',
  'Think Music India',
  'Sun TV',
  'T-Series',
  'T-Series Tamil',
  'Aditya Music',
  'Saregama Tamil',
  'Lahari Music',
  'Divo Music',
  'Zee Music South',
  'Muzik247',
  'Wunderbar Studios',
]) {
  assert.equal(isEntertainmentOrLabelChannel(label), true, `Expected label channel: ${label}`);
  assert.equal(extractArtistFromChannel(label), '', `Label channel must not become artist: ${label}`);
}

for (const topic of ['Yuvan Shankar Raja - Topic', 'A. R. Rahman - Topic', 'Anirudh Ravichander - Topic']) {
  assert.equal(isEntertainmentOrLabelChannel(topic), false, `Topic channel is not a label: ${topic}`);
  assert.ok(extractArtistFromChannel(topic).length > 0, `Topic channel must yield artist: ${topic}`);
}
assert.equal(extractArtistFromChannel('Yuvan Shankar Raja - Topic'), 'Yuvan Shankar Raja');
assert.equal(isEntertainmentOrLabelChannel('Sid Sriram'), false);

// 3. YouTube title & movie extraction (diverse Tamil patterns)
const paiyaParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Paiya - Thuli Thuli Video | Karthi, Tamannaah | Yuvan Shankar Raja',
  channel: 'SonyMusicSouthVEVO',
  artist: 'SonyMusicSouthVEVO',
});
assert.equal(paiyaParsed.title, 'Thuli Thuli');
assert.equal(paiyaParsed.movie, 'Paiya');
assert.equal(paiyaParsed.artist, '');

const mersalParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Mersal - Aalaporan Thamizhan Tamil Lyric Video | Vijay | A R Rahman',
  channel: 'SonyMusicSouthVEVO',
  artist: 'SonyMusicSouthVEVO',
});
assert.equal(mersalParsed.title, 'Aalaporan Thamizhan');
assert.equal(mersalParsed.movie, 'Mersal');
assert.equal(mersalParsed.artist, '');

const beastParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Arabic Kuthu - Official Video | Beast | Thalapathy Vijay | Anirudh',
  channel: 'Sun TV',
  artist: 'Sun TV',
});
assert.equal(beastParsed.title, 'Arabic Kuthu');
assert.equal(beastParsed.movie, 'Beast');
assert.equal(beastParsed.artist, '');

const thuliPipeParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Thuli Thuli (Official Video) | Paiyaa | Karthi',
  channel: 'Sony Music South',
});
assert.equal(thuliPipeParsed.title, 'Thuli Thuli');
assert.equal(thuliPipeParsed.movie, 'Paiyaa');

const fromParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Vaseegara - From "Minnale" (Official Lyric Video)',
  channel: 'Think Music India',
});
assert.equal(fromParsed.title, 'Vaseegara');
assert.equal(fromParsed.movie, 'Minnale');

const rowdyParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Rowdy Baby (Video Song) | Maari 2 | Dhanush, Sai Pallavi | Yuvan Shankar Raja',
  channel: 'Wunderbar Studios',
});
assert.equal(rowdyParsed.title, 'Rowdy Baby');
assert.equal(rowdyParsed.movie, 'Maari 2');

const leoParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Naa Ready (From "Leo") [Official Lyric Video]',
  channel: 'SonyMusicSouthVEVO',
});
assert.equal(leoParsed.title, 'Naa Ready');
assert.equal(leoParsed.movie, 'Leo');

// 4. Tanglish transliteration variants
assert.equal(normalizeTanglish('Paiya'), normalizeTanglish('Paiyaa'));
assert.equal(normalizeTanglish('Aalaporan'), normalizeTanglish('Aalaporaan'));
assert.equal(normalizeTanglish('Thuli'), normalizeTanglish('Thulli'));
assert.equal(
  normalizeTanglish('Mazhaida').replace(/\s+/g, ''),
  normalizeTanglish('Mazhai Da').replace(/\s+/g, '')
);

// 5. Scoring & negative cases
const thuliCatalog = {
  id: 's_thuli',
  title: 'Thuli Thuli',
  artist: 'Haricharan, Tanvi Shah',
  album: 'Paiyaa',
  isPlayable: true,
};
const mazhaiCatalog = {
  id: 's_mazhai',
  title: 'Adada Mazhaida',
  artist: 'Rahul Nambiar, Saindhavi',
  album: 'Paiyaa',
  isPlayable: true,
};
const thuliLofi = {
  id: 's_thuli_lofi',
  title: 'Thuli Thuli (Lofi Flip)',
  artist: 'DJ X',
  album: 'Paiyaa',
  isPlayable: true,
};
const hiddenSong = {
  id: 's_hidden',
  title: 'Thuli Thuli',
  artist: 'Haricharan',
  album: 'Paiyaa',
  isHidden: true,
  isPlayable: true,
};
const unplayableSong = {
  id: 's_unplayable',
  title: 'Thuli Thuli',
  artist: 'Haricharan',
  album: 'Paiyaa',
  isPlayable: false,
};

const highScore = scoreYouTubeCandidate(paiyaParsed, thuliCatalog);
assert.ok(highScore >= 0.85, `Expected high score for Thuli Thuli / Paiyaa, got ${highScore}`);

const sameMovieWrongSongScore = scoreYouTubeCandidate(paiyaParsed, mazhaiCatalog);
assert.ok(sameMovieWrongSongScore < 0.40, `Must never match different song from same movie, got ${sameMovieWrongSongScore}`);

const lofiScore = scoreYouTubeCandidate(paiyaParsed, thuliLofi);
assert.ok(lofiScore < highScore, 'Original must beat derivative lofi version');

assert.equal(scoreYouTubeCandidate(paiyaParsed, hiddenSong), 0);
assert.equal(scoreYouTubeCandidate(paiyaParsed, unplayableSong), 0);

// Title-only (no movie, no artist) must stay uncertain (< 0.85)
const titleOnlyParsed = parseYouTubeTrackMetadata({
  rawTitle: 'Vaseegara (Official Video)',
  channel: 'Random Channel',
});
const titleOnlyScore = scoreYouTubeCandidate(titleOnlyParsed, {
  id: 's_vas',
  title: 'Vaseegara',
  artist: 'Bombay Jayashri',
  album: 'Minnale',
  isPlayable: true,
});
assert.ok(titleOnlyScore < 0.85 && titleOnlyScore >= 0.40, `Title-only without movie/artist must be uncertain, got ${titleOnlyScore}`);

// 6. Multi-stage matching & weak-suggestion non-selection
const queryList = buildYouTubeSearchQueries(paiyaParsed);
assert.equal(queryList[0], 'Thuli Thuli Paiya');
assert.ok(queryList.includes('Thuli Thuli'));

const weakResult = await matchOneSong(
  {
    title: 'Vaseegara (Official Video)',
    artist: 'SonyMusicSouthVEVO',
    channel: 'SonyMusicSouthVEVO',
    sourceUrl: 'https://music.youtube.com/watch?v=vas12345678',
  },
  async () => [{ id: 's_vas', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', isPlayable: true }]
);
assert.equal(weakResult.status, 'uncertain');
assert.equal(weakResult.selected, null, 'Weak/uncertain YouTube match must NEVER be auto-selected');
assert.equal(weakResult.candidates.length, 1);

const multiStageResult = await matchOneSong(
  {
    title: 'Paiya - Thuli Thuli Video | Karthi',
    artist: 'SonyMusicSouthVEVO',
    channel: 'SonyMusicSouthVEVO',
    sourceUrl: 'https://music.youtube.com/watch?v=thu12345678',
  },
  async (q) => (q === 'Thuli Thuli' ? [mazhaiCatalog, thuliCatalog] : [])
);
assert.equal(multiStageResult.status, 'matched');
assert.equal(multiStageResult.selected?.id, 's_thuli');

// 7. Upstream error handling
const errResult = await matchYouTubeTrack(
  { title: 'Paiya - Thuli Thuli Video', sourceUrl: 'https://music.youtube.com/watch?v=err12345678' },
  async () => {
    throw new Error('Provider timeout');
  }
);
assert.equal(errResult.status, 'error');
assert.equal(errResult.selected, null);

// 8. readPlaylist unavailable filtering for YouTube
const originalFetch = global.fetch;
process.env.YOUTUBE_DATA_API_KEY = 'mock-key';
try {
  global.fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/playlists')) {
      return new Response(JSON.stringify({ items: [{ snippet: { title: 'Tamil Mix' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        items: [
          {
            snippet: {
              title: 'Paiya - Thuli Thuli Video | Karthi',
              videoOwnerChannelTitle: 'SonyMusicSouthVEVO',
              resourceId: { videoId: 'vid00000001' },
            },
          },
          {
            snippet: {
              title: '[Deleted video]',
              resourceId: { videoId: 'vid00000002' },
            },
          },
          {
            snippet: {
              title: 'Private video',
              resourceId: { videoId: 'vid00000003' },
            },
            status: { privacyStatus: 'private' },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
  const playlistData = await readPlaylist({ provider: 'youtube', id: 'PL_test_yt' }, 'u1', false);
  assert.equal(playlistData.tracks.length, 3);
  assert.equal(playlistData.tracks[0].title, 'Thuli Thuli');
  assert.equal(playlistData.tracks[0].album, 'Paiya');
  assert.equal(playlistData.tracks[0].artist, '');
  assert.equal(playlistData.tracks[1].unavailable, true);
  assert.equal(playlistData.tracks[2].unavailable, true);
} finally {
  global.fetch = originalFetch;
}

// 9. Simulated 77-song YouTube Music playlist import
_resetLookups();
const movies = ['Paiyaa', 'Mersal', 'Leo', 'Beast', 'Jailer', 'Vikram', 'Master', 'Roja', 'Alaipayuthey', 'Minnale', 'Maari 2'];
const labels = ['SonyMusicSouthVEVO', 'Think Music India', 'Sun TV', 'T-Series Tamil', 'Saregama Tamil'];
const catalogSongs = [];
const playlist77 = [];

for (let i = 1; i <= 77; i++) {
  const movie = movies[i % movies.length];
  const label = labels[i % labels.length];
  const songTitle = `Track Title ${i}`;
  const isDuplicate = i === 76;
  const isUnmatched = i === 77;
  const targetIdx = isDuplicate ? 1 : i;
  const targetTitle = isUnmatched ? 'Completely Unknown Rare Track' : `Track Title ${targetIdx}`;
  const targetMovie = movies[targetIdx % movies.length];

  if (!isDuplicate && !isUnmatched) {
    catalogSongs.push({
      id: `cat_${i}`,
      title: songTitle,
      artist: `Singer ${i}`,
      album: movie,
      isPlayable: true,
    });
  }

  playlist77.push({
    title: i % 2 === 0
      ? `${targetMovie} - ${targetTitle} Tamil Lyric Video | Star`
      : `${targetTitle} (Official Video) | ${targetMovie}`,
    artist: label,
    channel: label,
    sourceUrl: `https://music.youtube.com/watch?v=ytvid${String(i).padStart(6, '0')}`,
  });
}

const search77 = async (q) => {
  const ql = q.toLowerCase();
  return catalogSongs.filter(
    (s) => ql.includes(s.title.toLowerCase()) || s.title.toLowerCase().includes(ql)
  );
};

const results77 = await matchBatch(playlist77, {
  userId: 'yt-77-user',
  concurrency: 4,
  searchFn: search77,
  cache: new Map(),
});

assert.equal(results77.length, 77);
const matched77 = results77.filter((r) => r.status === 'matched');
const notFound77 = results77.filter((r) => r.status === 'not_found');
const autoSelectedIds = matched77.map((r) => r.selected.id);
const uniqueSelectedIds = new Set(autoSelectedIds);

assert.equal(matched77.length, 76, `Expected 76 matched (75 unique + 1 true duplicate), got ${matched77.length}`);
assert.equal(uniqueSelectedIds.size, 75, 'Distinct songs from same movies must NEVER be merged as duplicates');
assert.equal(notFound77.length, 1);

// 10. 500-track bounded concurrency test
_resetLookups();
let activeCalls = 0;
let maxObservedConcurrency = 0;
const tracks500 = Array.from({ length: 500 }, (_, i) => ({
  title: `Movie${i % 10} - Song ${i} Official Video`,
  artist: 'SonyMusicSouthVEVO',
  channel: 'SonyMusicSouthVEVO',
  sourceUrl: `https://music.youtube.com/watch?v=v${String(i).padStart(10, '0')}`,
}));

const results500 = await matchBatch(tracks500, {
  userId: 'yt-500-user',
  concurrency: 3,
  searchFn: async (q) => {
    activeCalls++;
    maxObservedConcurrency = Math.max(maxObservedConcurrency, activeCalls);
    await new Promise((r) => setTimeout(r, 1));
    activeCalls--;
    const m = q.match(/Song (\d+)/);
    if (!m) return [];
    const idx = Number(m[1]);
    return [{
      id: `song_${idx}`,
      title: `Song ${idx}`,
      artist: 'Artist',
      album: `Movie${idx % 10}`,
      isPlayable: true,
    }];
  },
  cache: new Map(),
});

assert.equal(results500.length, 500);
assert.ok(maxObservedConcurrency <= 3, `Concurrency exceeded limit 3: ${maxObservedConcurrency}`);
assert.ok(results500.every((r) => r.status === 'matched' && r.selected?.id));

// 11. Conservative duplicate-prevention cases (without altering global identity.js)
const diffSongsSameMovie = [
  { id: 'd1', title: 'Thuli Thuli', artist: 'Haricharan', album: 'Paiyaa', duration: 280 },
  { id: 'd2', title: 'Adada Mazhaida', artist: 'Rahul Nambiar', album: 'Paiyaa', duration: 250 },
];
assert.equal(isSameImportRecording(diffSongsSameMovie[0], diffSongsSameMovie[1]), false);

const sameTitleDiffMovies = [
  { id: 'm1', title: 'Kanmani', artist: 'S. P. Balasubrahmanyam', album: 'Movie A', duration: 240 },
  { id: 'm2', title: 'Kanmani', artist: 'S. P. Balasubrahmanyam', album: 'Movie B', duration: 240 },
];
assert.equal(isSameImportRecording(sameTitleDiffMovies[0], sameTitleDiffMovies[1]), false, 'Same title + same singer + same duration in different movies must NOT merge');

const origAndRemix = [
  { id: 'r1', title: 'Naa Ready', artist: 'Anirudh Ravichander', album: 'Leo', duration: 248 },
  { id: 'r2', title: 'Naa Ready (Remix)', artist: 'Anirudh Ravichander', album: 'Leo', duration: 248 },
];
assert.equal(isSameImportRecording(origAndRemix[0], origAndRemix[1]), false, 'Original and remix must NOT merge');

const maleAndFemale = [
  { id: 'g1', title: 'Unnai Kaanadhu Naan (Male Version)', artist: 'Shankar Mahadevan', album: 'Vishwaroopam', duration: 310 },
  { id: 'g2', title: 'Unnai Kaanadhu Naan (Female Version)', artist: 'Shankar Mahadevan', album: 'Vishwaroopam', duration: 310 },
];
assert.equal(isSameImportRecording(maleAndFemale[0], maleAndFemale[1]), false, 'Male and female versions must NOT merge');

const repeatedIdentical = [
  { id: 'rep1', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', duration: 300 },
  { id: 'rep2', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Best of Harris Jayaraj Hits', duration: 300 },
];
assert.equal(isSameImportRecording(repeatedIdentical[0], repeatedIdentical[1]), true, 'Genuine duplicate on compilation must merge');

const clusteredDistinct = clusterImportRecordings([
  ...diffSongsSameMovie,
  ...sameTitleDiffMovies,
  ...origAndRemix,
  ...maleAndFemale,
  ...repeatedIdentical,
]);
assert.equal(clusteredDistinct.deduped.length, 9, '8 distinct recordings + 1 genuine duplicate merged = 9');

console.log('✓ All YouTube playlist matching regression tests passed (including 77-track & 500-track bounded concurrency)');
