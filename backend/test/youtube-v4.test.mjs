import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseYouTubeTrackMetadata,
  scoreYouTubeCandidate,
  matchYouTubeTrack,
  isSameImportRecording,
  clusterImportRecordings,
  isEntertainmentOrLabelChannel,
} from '../src/services/playlistImport/youtubeMatching.js';
import { exactMatch } from '../src/services/playlistImport/directImport.js';

const aalaporaan = { id: 'c_aal', title: 'Aalaporaan Thamizhan', artist: 'Kailash Kher, Sathya Prakash', album: 'Mersal', duration: 348, isPlayable: true };
const aalaporaanTamil = { id: 'c_aal_t', title: 'Aalaporaan Thamizhan', artist: 'Kailash Kher, Sathya Prakash', album: 'Mersal - Tamil', duration: 348, isPlayable: true };
const pookkalae = { id: 'c_poo', title: 'Pookkalae Sattru Oyivedungal', artist: 'Haricharan, Shreya Ghoshal', album: 'I (Original Motion Picture Soundtrack)', duration: 308, isPlayable: true };
const pookkalaeTamil = { id: 'c_poo_t', title: 'Pookkalae Sattru Oyivedungal', artist: 'Haricharan, Shreya Ghoshal', album: 'I - Tamil', duration: 308, isPlayable: true };
const mersalaayitten = { id: 'c_mer', title: 'Mersalaayitten', artist: 'Anirudh Ravichander, Neeti Mohan', album: 'I', duration: 305, isPlayable: true };
const rajini = { id: 'c_raj', title: 'Rajinimurugan', artist: 'Sivakarthikeyan, D. Imman', album: 'Rajinimurugan', duration: 245, isPlayable: true };
const rajiniSpaced = { id: 'c_raj_s', title: 'Rajini Murugan', artist: 'Sivakarthikeyan, D. Imman', album: 'Rajini Murugan', duration: 245, isPlayable: true };

test('1-3. Mersal - Aalaporaan Thamizhan, I - Pookkalae Sattru Oyivedungal, I - Mersalaayitten auto-match despite duplicate Tamil/OST copies', async () => {
  const r1 = await matchYouTubeTrack(
    { title: 'Mersal - Aalaporaan Thamizhan Tamil Lyric Video | Vijay | A R Rahman', channel: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=1' },
    async () => [aalaporaan, aalaporaanTamil]
  );
  assert.equal(r1.status, 'matched');
  assert.equal(r1.selected?.id, 'c_aal');

  const r2 = await matchYouTubeTrack(
    { title: 'I - Pookkalae Sattru Oyivedungal Video | Vikram, Amy Jackson', channel: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=2' },
    async () => [pookkalae, pookkalaeTamil]
  );
  assert.equal(r2.status, 'matched');
  assert.equal(r2.selected?.id, 'c_poo');

  const r3 = await matchYouTubeTrack(
    { title: 'I - Mersalaayitten Video | Vikram, Amy Jackson', channel: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=3' },
    async () => [mersalaayitten]
  );
  assert.equal(r3.status, 'matched');
  assert.equal(r3.selected?.id, 'c_mer');
});

test('4-7. Rajinimurugan - Title Track and Rajini Murugan variants match without breaking movie-name false-positive guard', async () => {
  const parsedTT = parseYouTubeTrackMetadata({ rawTitle: 'Rajinimurugan - Title Track', channel: 'SonyMusicSouthVEVO' });
  assert.equal(parsedTT.isTitleTrack, true);
  assert.equal(parsedTT.title, 'Rajinimurugan');
  assert.equal(parsedTT.movie, 'Rajinimurugan');

  const rTT = await matchYouTubeTrack(
    { title: 'Rajinimurugan - Title Track Video | Sivakarthikeyan', channel: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=4' },
    async (q) => (/rajini/i.test(q) ? [rajini] : [])
  );
  assert.equal(rTT.status, 'matched');
  assert.equal(rTT.selected?.id, 'c_raj');

  const rSpaced = await matchYouTubeTrack(
    { title: 'Rajinimurugan - Title Track', channel: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=5' },
    async (q) => (q.toLowerCase().includes('rajini murugan') ? [rajiniSpaced] : [])
  );
  assert.equal(rSpaced.status, 'matched');
  assert.equal(rSpaced.selected?.id, 'c_raj_s');

  // Movie-name false positive guard remains intact
  const parsedNonTT = parseYouTubeTrackMetadata({ rawTitle: 'Paiya - Thuli Thuli Video | Karthi', channel: 'SonyMusicSouthVEVO' });
  assert.equal(parsedNonTT.isTitleTrack, false);
  const wrongMovieSong = { id: 'w_paiya', title: 'Paiya', artist: 'Yuvan', album: 'Paiya', isPlayable: true };
  assert.ok(scoreYouTubeCandidate(parsedNonTT, wrongMovieSong) < 0.40);
});

test('6. One-character movie name "I" never substring-matches unrelated movies containing letter "i"', () => {
  const parsedI = parseYouTubeTrackMetadata({ rawTitle: 'I - Mersalaayitten Video', channel: 'SonyMusicSouthVEVO' });
  assert.equal(parsedI.movie, 'I');
  const wrongMovie = { id: 'w_vik', title: 'Mersalaayitten', artist: 'Anirudh', album: 'Vikram', isPlayable: true };
  const wrongScore = scoreYouTubeCandidate(parsedI, wrongMovie);
  assert.ok(wrongScore < 0.85, `Movie "I" must NOT boost unrelated movie "Vikram", got ${wrongScore}`);
});

test('9-12. Identical copies vs genuine alternatives, male/female, remix, conflicting films, and Tamil/Tanglish', () => {
  assert.equal(isSameImportRecording(aalaporaan, aalaporaanTamil), true);
  assert.equal(isSameImportRecording(pookkalae, pookkalaeTamil), true);

  const dub = { ...aalaporaan, id: 'c_aal_te', language: 'telugu', album: 'Adirindi' };
  assert.equal(isSameImportRecording(aalaporaan, dub), false);

  const male = { id: 'mf1', title: 'Unnai Kaanadhu Naan (Male Version)', artist: 'Shankar Mahadevan', album: 'Vishwaroopam', duration: 310 };
  const female = { id: 'mf2', title: 'Unnai Kaanadhu Naan (Female Version)', artist: 'Shankar Mahadevan', album: 'Vishwaroopam', duration: 310 };
  assert.equal(isSameImportRecording(male, female), false);

  const orig = { id: 'or1', title: 'Naa Ready', artist: 'Anirudh', album: 'Leo', duration: 248 };
  const remix = { id: 'or2', title: 'Naa Ready (Remix)', artist: 'Anirudh', album: 'Leo', duration: 248 };
  assert.equal(isSameImportRecording(orig, remix), false);
});

test('14-16. Label channels, 3-way/4-way ambiguity, and reversed catalog ordering', async () => {
  assert.equal(isEntertainmentOrLabelChannel('SonyMusicSouthVEVO'), true);
  assert.equal(isEntertainmentOrLabelChannel('Think Music India'), true);
  assert.equal(isEntertainmentOrLabelChannel('Sun TV'), true);

  const d1 = { id: 'a1', title: 'Kanmani', artist: 'SPB', album: 'Movie 1', isPlayable: true };
  const d2 = { id: 'a2', title: 'Kanmani', artist: 'SPB', album: 'Movie 1', isPlayable: true };
  const d3 = { id: 'a3', title: 'Kanmani', artist: 'SPB', album: 'Movie 1', isPlayable: true };
  const d4 = { id: 'a4', title: 'Kanmani', artist: 'SPB', album: 'Movie 2', isPlayable: true };

  const forward = await matchYouTubeTrack(
    { title: 'Kanmani (Official Video)', artist: 'SPB - Topic', channel: 'SPB - Topic', sourceUrl: 'https://music.youtube.com/watch?v=k1' },
    async () => [d1, d2, d3, d4]
  );
  const reversed = await matchYouTubeTrack(
    { title: 'Kanmani (Official Video)', artist: 'SPB - Topic', channel: 'SPB - Topic', sourceUrl: 'https://music.youtube.com/watch?v=k1' },
    async () => [d4, d3, d2, d1]
  );
  assert.equal(forward.status, 'uncertain');
  assert.equal(forward.selected, null);
  assert.equal(reversed.status, 'uncertain');
  assert.equal(reversed.selected, null);

  assert.equal(exactMatch({ title: 'Kanmani', artist: 'SPB' }, [d1, d4]), undefined);
  assert.equal(exactMatch({ title: 'Kanmani', artist: 'SPB' }, [d4, d1]), undefined);
});

test('17-19. Missing album transitive merge guard and provider error resilience', async () => {
  const m1 = { id: 't1', title: 'Kanmani', artist: 'SPB', album: 'Movie 1', duration: 240 };
  const missing = { id: 't2', title: 'Kanmani', artist: 'SPB', album: '', duration: 240 };
  const m2 = { id: 't3', title: 'Kanmani', artist: 'SPB', album: 'Movie 2', duration: 240 };
  const { canonicalOf } = clusterImportRecordings([m1, missing, m2]);
  assert.notEqual(canonicalOf.get('t1'), canonicalOf.get('t3'));

  const errRes = await matchYouTubeTrack(
    { title: 'Mersal - Aalaporaan Thamizhan', sourceUrl: 'https://music.youtube.com/watch?v=err' },
    async () => {
      throw new Error('Quota exceeded');
    }
  );
  assert.equal(errRes.status, 'error');
  assert.equal(errRes.selected, null);
});

test('F-07: explicit Tamil source rejects Telugu/Hindi/Malayalam/Kannada dubs while preserving multilingual tracks without language conflict', async () => {
  const { areMoviesCompatible, extractExplicitLanguage } = await import('../src/services/playlistImport/youtubeMatching.js');
  for (const [album, language] of [
    ['Mersal - Telugu', 'Telugu'],
    ['Mersal - Hindi', 'Hindi'],
    ['Mersal - Malayalam', 'Malayalam'],
    ['Mersal - Kannada', 'Kannada'],
  ]) {
    const res = await matchYouTubeTrack(
      { title: 'Mersal - Aalaporaan Thamizhan Tamil Lyric Video', artist: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=lang1' },
      async () => [{ id: 'dub', title: 'Aalaporaan Thamizhan', artist: 'X', album, language, isPlayable: true }]
    );
    assert.equal(res.selected, null, `Must reject ${language} dub`);
  }

  // Artist name containing "Tamil" is NOT treated as an explicit language marker
  assert.equal(extractExplicitLanguage({ rawTitle: 'Melody Song', artist: 'Tamil Selvan' }), '');

  // Missing language on candidate is not treated as a conflict
  const resNoLang = await matchYouTubeTrack(
    { title: 'Mersal - Aalaporaan Thamizhan Tamil Lyric Video', artist: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=lang2' },
    async () => [{ id: 'ok_tm', title: 'Aalaporaan Thamizhan', artist: 'Kailash Kher', album: 'Mersal', isPlayable: true }]
  );
  assert.equal(resNoLang.status, 'matched');
  assert.equal(resNoLang.selected?.id, 'ok_tm');

  // Multilingual Hindi song in playlist still matches when no language conflict exists
  const hindiRes = await matchYouTubeTrack(
    { title: 'Tum Hi Ho (Official Video) | Aashiqui 2', artist: 'T-Series', sourceUrl: 'https://music.youtube.com/watch?v=hi1' },
    async () => [{ id: 'hi_1', title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Aashiqui 2', language: 'Hindi', isPlayable: true }]
  );
  assert.equal(hindiRes.status, 'matched');
  assert.equal(areMoviesCompatible('Mersal', 'Mersal - Tamil'), true);
});

test('F-08: sequel numbers and Roman numerals are preserved; Rajinimurugan != Rajinimurugan 2', async () => {
  const { areMoviesCompatible } = await import('../src/services/playlistImport/youtubeMatching.js');
  assert.equal(areMoviesCompatible('Rajinimurugan', 'Rajini Murugan'), true);
  assert.equal(areMoviesCompatible('Rajinimurugan', 'Rajinimurugan 2'), false);
  assert.equal(areMoviesCompatible('Vikram', 'Vikram 2'), false);
  assert.equal(areMoviesCompatible('Indian', 'Indian 2'), false);
  assert.equal(areMoviesCompatible('KGF Chapter 1', 'KGF Chapter 2'), false);
  assert.equal(areMoviesCompatible('I', 'Vikram'), false);

  const sequelRes = await matchYouTubeTrack(
    { title: 'Rajinimurugan - Title Track', artist: 'SonyMusicSouthVEVO', sourceUrl: 'https://music.youtube.com/watch?v=seq1' },
    async () => [{ id: 'seq_2', title: 'Rajinimurugan', artist: 'X', album: 'Rajinimurugan 2', language: 'Tamil', isPlayable: true }]
  );
  assert.equal(sequelRes.selected, null, 'Rajinimurugan - Title Track must NOT auto-match Rajinimurugan 2');
});
