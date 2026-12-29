/**
 * Offline evaluation script comparing QUEUE_ALGO=v1 vs v2.
 * Replays logged QueueEvent rows if present, or deterministic synthetic sessions otherwise.
 */
import { initDb, db } from '../src/prisma/client.js';
import { generateSmartQueue, resetQueueCacheForTests } from '../src/services/recommendation/queueService.js';
import { resetPoolCacheForTests } from '../src/services/recommendation/retrieval.js';
import { primaryArtist } from '../src/services/recommendation/rerank.js';

const SYNTHETIC_CATALOG = [
  { id: 's1', title: 'Naa Ready', artist: 'Anirudh Ravichander, Vijay', composer: 'Anirudh Ravichander', album: 'Leo', year: 2023, language: 'tamil', genreTags: 'kuthu,mass', moodTag: 'kuthu', playCount: 900 },
  { id: 's2', title: 'Badass', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Leo', year: 2023, language: 'tamil', genreTags: 'mass,action', moodTag: 'kuthu', playCount: 850 },
  { id: 's3', title: 'Anbenum', artist: 'Anirudh Ravichander, Lothika', composer: 'Anirudh Ravichander', album: 'Leo', year: 2023, language: 'tamil', genreTags: 'melody,romantic', moodTag: 'melody', playCount: 700 },
  { id: 's4', title: 'Hukum', artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Jailer', year: 2023, language: 'tamil', genreTags: 'kuthu,mass', moodTag: 'kuthu', playCount: 950 },
  { id: 's5', title: 'Kaavaalaa', artist: 'Shilpa Rao, Anirudh Ravichander', composer: 'Anirudh Ravichander', album: 'Jailer', year: 2023, language: 'tamil', genreTags: 'dance,kuthu', moodTag: 'kuthu', playCount: 880 },
  { id: 's6', title: 'Munbe Vaa', artist: 'Shreya Ghoshal, Naresh Iyer', composer: 'A.R. Rahman', album: 'Sillunu Oru Kaadhal', year: 2006, language: 'tamil', genreTags: 'melody,classic', moodTag: 'melody', playCount: 920 },
  { id: 's7', title: 'New York Nagaram', artist: 'A.R. Rahman', composer: 'A.R. Rahman', album: 'Sillunu Oru Kaadhal', year: 2006, language: 'tamil', genreTags: 'melody,sad', moodTag: 'sad', playCount: 810 },
  { id: 's8', title: 'Vaseegara', artist: 'Bombay Jayashri', composer: 'Harris Jayaraj', album: 'Minnale', year: 2001, language: 'tamil', genreTags: 'melody,romantic', moodTag: 'melody', playCount: 890 },
  { id: 's9', title: 'Nenjukkul Peidhidum', artist: 'Hariharan, Devan', composer: 'Harris Jayaraj', album: 'Vaaranam Aayiram', year: 2008, language: 'tamil', genreTags: 'melody,love', moodTag: 'melody', playCount: 870 },
  { id: 's10', title: 'Mundhinam', artist: 'Naresh Iyer, Prashanthini', composer: 'Harris Jayaraj', album: 'Vaaranam Aayiram', year: 2008, language: 'tamil', genreTags: 'melody', moodTag: null, playCount: 760 },
  { id: 's11', title: 'Pudhu Vellai Mazhai', artist: 'Sujatha, Unni Menon', composer: 'A.R. Rahman', album: 'Roja', year: 1992, language: 'tamil', genreTags: '90s,melody', moodTag: 'melody', playCount: 830 },
  { id: 's12', title: 'Kandha Sashti Kavasam', artist: 'Soolamangalam Sisters', composer: 'Traditional', album: 'Devotional', year: 1995, language: 'tamil', genreTags: 'devotional', moodTag: 'devotional', playCount: 400 },
  { id: 's13', title: 'Why This Kolaveri Di', artist: 'Dhanush', composer: 'Anirudh Ravichander', album: '3', year: 2011, language: 'tamil', genreTags: 'folk,viral', moodTag: null, playCount: 910 },
  { id: 's14', title: 'Kannazhaga', artist: 'Dhanush, Shruti Haasan', composer: 'Anirudh Ravichander', album: '3', year: 2011, language: 'tamil', genreTags: 'melody,love', moodTag: 'melody', playCount: 790 },
  { id: 's15', title: 'Rowdy Baby', artist: 'Dhanush, Dhee', composer: 'Yuvan Shankar Raja', album: 'Maari 2', year: 2018, language: 'tamil', genreTags: 'kuthu,dance', moodTag: 'kuthu', playCount: 940 },
  { id: 's16', title: 'Oru Kal Oru Kannadi', artist: 'Yuvan Shankar Raja', composer: 'Yuvan Shankar Raja', album: 'Siva Manasula Sakthi', year: 2009, language: 'tamil', genreTags: 'sad,melody', moodTag: 'sad', playCount: 720 },
  { id: 's17', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander, Jonita Gandhi', composer: 'Anirudh Ravichander', album: 'Beast', year: 2022, language: 'tamil', genreTags: 'kuthu,dance', moodTag: 'kuthu', playCount: 930 },
  { id: 's18', title: 'Vaathi Coming', artist: 'Anirudh Ravichander, Gana Balachandar', composer: 'Anirudh Ravichander', album: 'Master', year: 2020, language: 'tamil', genreTags: 'kuthu,gana', moodTag: 'kuthu', playCount: 960 },
  { id: 's19', title: 'Aaluma Doluma', artist: 'Anirudh Ravichander, Badshah', composer: 'Anirudh Ravichander', album: 'Vedalam', year: 2015, language: 'tamil', genreTags: 'kuthu,gana', moodTag: 'kuthu', playCount: 840 },
  { id: 's20', title: 'Unakkenna Venum Sollu', artist: 'Benny Dayal, Mahathi', composer: 'Harris Jayaraj', album: 'Yennai Arindhaal', year: 2015, language: 'tamil', genreTags: 'melody,family', moodTag: null, playCount: 680 },
];

const MOOD_SCORE = { kuthu: 3, melody: 1, devotional: 0, sad: 0 };

function countGenreJumps(items) {
  let jumps = 0;
  for (let i = 1; i < items.length; i += 1) {
    const m1 = items[i - 1]?.moodTag;
    const m2 = items[i]?.moodTag;
    if (m1 && m2 && m1 in MOOD_SCORE && m2 in MOOD_SCORE) {
      if (Math.abs(MOOD_SCORE[m1] - MOOD_SCORE[m2]) >= 3) jumps += 1;
    }
  }
  return jumps;
}

function artistDiversity(items) {
  if (!items.length) return 0;
  const unique = new Set(items.map(primaryArtist).filter(Boolean));
  return unique.size / items.length;
}

async function evaluateAlgo(algo, sessions, provider, database) {
  let totalTop10 = 0;
  let hitsAt10 = 0;
  let skipsAt10 = 0;
  let divSum = 0;
  let jumpSum = 0;

  for (const sess of sessions) {
    resetQueueCacheForTests();
    resetPoolCacheForTests();
    const res = await generateSmartQueue({
      seedId: sess.seedId,
      seedSong: SYNTHETIC_CATALOG.find((s) => s.id === sess.seedId),
      limit: 10,
      userId: sess.userId,
      explain: true,
      algo,
      nodeEnv: 'development',
      provider,
      database,
      extraPool: SYNTHETIC_CATALOG,
    });
    const top10 = res.items.slice(0, 10);
    totalTop10 += top10.length;
    for (const item of top10) {
      if (sess.likedOrCompleted.has(item.id)) hitsAt10 += 1;
      if (sess.earlySkipped.has(item.id)) skipsAt10 += 1;
    }
    divSum += artistDiversity(top10);
    jumpSum += countGenreJumps(top10);
  }

  return {
    algo,
    sessions: sessions.length,
    skipRate: totalTop10 ? Number((skipsAt10 / totalTop10).toFixed(3)) : 0,
    hitRateAt10: totalTop10 ? Number((hitsAt10 / totalTop10).toFixed(3)) : 0,
    artistDiversity: sessions.length ? Number((divSum / sessions.length).toFixed(3)) : 0,
    genreJumpCount: jumpSum,
  };
}

async function main() {
  await initDb();
  const loggedEvents = await db.queueEvent?.findMany?.({ take: 500 }).catch(() => []) || [];
  let sessions = [];

  if (loggedEvents.length >= 5) {
    const byUser = new Map();
    for (const ev of loggedEvents) {
      if (!byUser.has(ev.userId)) byUser.set(ev.userId, []);
      byUser.get(ev.userId).push(ev);
    }
    for (const [userId, evs] of byUser.entries()) {
      const firstPlay = evs.find((e) => e.type === 'play') || evs[0];
      sessions.push({
        userId,
        seedId: firstPlay.songId,
        likedOrCompleted: new Set(evs.filter((e) => e.type === 'like' || e.type === 'complete').map((e) => e.songId)),
        earlySkipped: new Set(evs.filter((e) => e.type === 'skip' && e.playedSeconds < 30).map((e) => e.songId)),
      });
    }
  } else {
    // Deterministic synthetic sessions
    for (const s of SYNTHETIC_CATALOG) {
      await db.song.upsert({ where: { id: s.id }, create: s, update: s });
    }
    sessions = [
      {
        userId: 'eval_u1',
        seedId: 's1',
        likedOrCompleted: new Set(['s2', 's4', 's5', 's17', 's18']),
        earlySkipped: new Set(['s12', 's16']),
      },
      {
        userId: 'eval_u2',
        seedId: 's6',
        likedOrCompleted: new Set(['s7', 's8', 's9', 's11', 's14']),
        earlySkipped: new Set(['s18', 's19']),
      },
    ];
    await db.queueEvent.create({ data: { userId: 'eval_u1', songId: 's2', type: 'like', playedSeconds: 180 } });
    await db.queueEvent.create({ data: { userId: 'eval_u1', songId: 's12', type: 'skip', playedSeconds: 10 } });
    await db.queueEvent.create({ data: { userId: 'eval_u2', songId: 's8', type: 'complete', playedSeconds: 240 } });
    await db.queueEvent.create({ data: { userId: 'eval_u2', songId: 's18', type: 'skip', playedSeconds: 12 } });
  }

  const mockProvider = {
    getHomeFeed: async () => ({ trending: SYNTHETIC_CATALOG }),
    search: async () => ({ songs: SYNTHETIC_CATALOG }),
    getSong: async (id) => SYNTHETIC_CATALOG.find((s) => s.id === id) || null,
  };

  const untaggedMoodCount = SYNTHETIC_CATALOG.filter((s) => !s.moodTag).length;
  const v1 = await evaluateAlgo('v1', sessions, mockProvider, db);
  const v2 = await evaluateAlgo('v2', sessions, mockProvider, db);

  console.log('Pool summary:', { poolSize: SYNTHETIC_CATALOG.length, untaggedMoodCount });
  console.table([v1, v2]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
