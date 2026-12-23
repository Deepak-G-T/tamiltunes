import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseYouTubeTrackMetadata,
  scoreYouTubeCandidate,
  matchYouTubeTrack,
  clusterImportRecordings,
  isSameImportRecording,
} from '../src/services/playlistImport/youtubeMatching.js';
import { exactMatch } from '../src/services/playlistImport/directImport.js';

test('1. Movie name is never selected or matched as the song title (Paiya - Thuli Thuli Video != Paiya)', async () => {
  const parsed = parseYouTubeTrackMetadata({
    rawTitle: 'Paiya - Thuli Thuli Video | Karthi, Tamannaah',
    channel: 'SonyMusicSouthVEVO',
    artist: 'SonyMusicSouthVEVO',
  });
  assert.equal(parsed.title, 'Thuli Thuli');
  assert.equal(parsed.movie, 'Paiya');
  assert.equal(parsed.alternateTitle, '');

  const movieNamedSong = {
    id: 'wrong_paiya',
    title: 'Paiya',
    artist: 'Yuvan Shankar Raja',
    album: 'Paiya',
    isPlayable: true,
  };
  const scoreWrong = scoreYouTubeCandidate(parsed, movieNamedSong);
  assert.ok(scoreWrong < 0.40, `Movie-named song must be rejected (<0.40), got ${scoreWrong}`);

  const result = await matchYouTubeTrack(
    {
      title: 'Paiya - Thuli Thuli Video | Karthi',
      channel: 'SonyMusicSouthVEVO',
      artist: 'SonyMusicSouthVEVO',
      sourceUrl: 'https://music.youtube.com/watch?v=thu12345678',
    },
    async () => [movieNamedSong]
  );
  assert.equal(result.status, 'not_found');
  assert.equal(result.selected, null);
});

test('2. directImport keeps distinct recordings separate even when canonicalId matches', () => {
  const songA = { id: 's_a', title: 'Kanmani', artist: 'SPB', album: 'Movie A', canonicalId: 'shared_canon', isPlayable: true };
  const songB = { id: 's_b', title: 'Kanmani', artist: 'SPB', album: 'Movie B', canonicalId: 'shared_canon', isPlayable: true };
  assert.equal(isSameImportRecording(songA, songB), false);
  assert.equal(exactMatch({ title: 'Kanmani', artist: 'SPB', album: 'Movie B' }, [songA, songB])?.id, 's_b');
});

test('3. Ambiguous equal-scoring candidates representing different recordings require manual review', async () => {
  const cand1 = { id: 'm1', title: 'Vaseegara', artist: 'Singer X', album: 'Movie One', playCount: 500000, isPlayable: true };
  const cand2 = { id: 'm2', title: 'Vaseegara', artist: 'Singer X', album: 'Movie Two', playCount: 100000, isPlayable: true };

  const result = await matchYouTubeTrack(
    {
      title: 'Vaseegara (Official Video)',
      artist: 'Singer X - Topic',
      channel: 'Singer X - Topic',
      sourceUrl: 'https://music.youtube.com/watch?v=amb12345678',
    },
    async () => [cand1, cand2]
  );

  assert.equal(result.status, 'uncertain');
  assert.equal(result.selected, null, 'Ambiguous equal-scoring different recordings must require manual review');
  assert.equal(result.candidates.length, 2);
});

test('4. Missing album metadata never transitively merges recordings from different movies', () => {
  const movie1 = { id: 't1', title: 'Kanmani', artist: 'SPB', album: 'Movie 1', duration: 240 };
  const missingAlbum = { id: 't2', title: 'Kanmani', artist: 'SPB', album: '', duration: 240 };
  const movie2 = { id: 't3', title: 'Kanmani', artist: 'SPB', album: 'Movie 2', duration: 240 };

  const { canonicalOf, deduped } = clusterImportRecordings([movie1, missingAlbum, movie2]);
  assert.notEqual(
    canonicalOf.get('t1'),
    canonicalOf.get('t3'),
    'Recordings from Movie 1 and Movie 2 must NEVER be transitively merged via missing album'
  );
  assert.equal(deduped.length, 2);
});

test('5. Repeated identical recordings without conflicting movies still deduplicate', () => {
  const orig = { id: 'v1', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', duration: 300 };
  const comp = { id: 'v2', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Best of Harris Hits', duration: 300 };
  const { deduped } = clusterImportRecordings([orig, comp]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, 'v1');
});

test('6. F-05: 3-way and 4-way ties (beyond top 3 displayed) require manual review when any tied candidate differs', async () => {
  // First 3 tied candidates represent the same recording, 4th (beyond slice(0,3)) is a different movie
  const same1 = { id: 's1', title: 'Vaseegara', artist: 'Singer X', album: 'Movie A', playCount: 900, isPlayable: true };
  const same2 = { id: 's2', title: 'Vaseegara', artist: 'Singer X', album: 'Movie A', playCount: 800, isPlayable: true };
  const same3 = { id: 's3', title: 'Vaseegara', artist: 'Singer X', album: 'Movie A', playCount: 700, isPlayable: true };
  const diff4 = { id: 'd4', title: 'Vaseegara', artist: 'Singer X', album: 'Movie B', playCount: 100, isPlayable: true };

  // 3-way tie: [same1, same2, diff4]
  const threeWay = await matchYouTubeTrack(
    { title: 'Vaseegara (Official Video)', artist: 'Singer X - Topic', channel: 'Singer X - Topic', sourceUrl: 'https://music.youtube.com/watch?v=tie3_123456' },
    async () => [same1, same2, diff4]
  );
  assert.equal(threeWay.status, 'uncertain');
  assert.equal(threeWay.selected, null);

  // 4-way tie where the conflicting recording is at index 3 (beyond top 3 displayed)
  const fourWay = await matchYouTubeTrack(
    { title: 'Vaseegara (Official Video)', artist: 'Singer X - Topic', channel: 'Singer X - Topic', sourceUrl: 'https://music.youtube.com/watch?v=tie4_123456' },
    async () => [same1, same2, same3, diff4]
  );
  assert.equal(fourWay.status, 'uncertain');
  assert.equal(fourWay.selected, null);
  assert.equal(fourWay.candidates.length, 3);
});

test('7. F-05: identical copies tied for top score still auto-match', async () => {
  const copy1 = { id: 'c1', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', playCount: 5000, isPlayable: true };
  const copy2 = { id: 'c2', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', playCount: 2000, isPlayable: true };
  const copy3 = { id: 'c3', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', playCount: 1000, isPlayable: true };

  const res = await matchYouTubeTrack(
    { title: 'Vaseegara - From "Minnale"', artist: 'Bombay Jayashri - Topic', channel: 'Bombay Jayashri - Topic', sourceUrl: 'https://music.youtube.com/watch?v=same3_12345' },
    async () => [copy2, copy3, copy1]
  );
  assert.equal(res.status, 'matched');
  assert.equal(res.selected?.id, 'c1');
});

test('8. F-06: exactMatch rejects different recordings sharing canonicalId regardless of catalog order', () => {
  const a = { id: 'ord_a', title: 'Kanmani', artist: 'SPB', album: 'Movie A', canonicalId: 'shared_canon', isPlayable: true };
  const b = { id: 'ord_b', title: 'Kanmani', artist: 'SPB', album: 'Movie B', canonicalId: 'shared_canon', isPlayable: true };

  assert.equal(exactMatch({ title: 'Kanmani', artist: 'SPB' }, [a, b]), undefined);
  assert.equal(exactMatch({ title: 'Kanmani', artist: 'SPB' }, [b, a]), undefined);

  // Identical copies sharing canonicalId match deterministically regardless of order
  const sameA = { id: 'same_1', title: 'Kanmani', artist: 'SPB', album: 'Movie A', canonicalId: 'shared_canon', playCount: 100, isPlayable: true };
  const sameB = { id: 'same_2', title: 'Kanmani', artist: 'SPB', album: 'Movie A', canonicalId: 'shared_canon', playCount: 500, isPlayable: true };
  assert.equal(exactMatch({ title: 'Kanmani', artist: 'SPB', album: 'Movie A' }, [sameA, sameB])?.id, 'same_2');
  assert.equal(exactMatch({ title: 'Kanmani', artist: 'SPB', album: 'Movie A' }, [sameB, sameA])?.id, 'same_2');
});
