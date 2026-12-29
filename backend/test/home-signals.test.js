import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrismaSignals } from '../src/services/homeFeed/signals.js';

test('trendingSnapshot passes explicit orderBy when take is set on groupBy', async () => {
  const calls = [];
  const mockPrisma = {
    playEvent: { findMany: async () => [] },
    favorite: {
      groupBy: async (args) => {
        calls.push({ model: 'favorite', args });
        return [{ songId: 's1', _count: { _all: 3 } }];
      }
    },
    playlistSong: {
      groupBy: async (args) => {
        calls.push({ model: 'playlistSong', args });
        return [{ songId: 's2', _count: { _all: 2 } }];
      }
    }
  };

  const signals = createPrismaSignals(mockPrisma);
  const snap = await signals.trendingSnapshot(Date.now());

  assert.equal(snap.favoritesCount.get('s1'), 3);
  assert.equal(snap.playlistAddsCount.get('s2'), 2);
  for (const c of calls) {
    assert.ok(c.args.orderBy, `${c.model}.groupBy must specify orderBy when take is set`);
  }
});

test('userProfileSignals does not include non-existent song relation on playEvent', async () => {
  let playEventArgs = null;
  let songFindArgs = null;
  const mockPrisma = {
    listeningHistory: { findMany: async () => [] },
    favorite: { findMany: async () => [] },
    playEvent: {
      findMany: async (args) => {
        playEventArgs = args;
        return [{ id: 'ev1', songId: 's1', completed: true, playedAt: new Date() }];
      }
    },
    playlist: { findMany: async () => [] },
    song: {
      findMany: async (args) => {
        songFindArgs = args;
        return [{ id: 's1', title: 'Test Song', artist: 'Test Artist', album: 'Test Album', duration: 200 }];
      }
    }
  };

  const signals = createPrismaSignals(mockPrisma);
  const profile = await signals.userProfileSignals('u1', Date.now());

  assert.equal(playEventArgs.include, undefined);
  assert.deepEqual(songFindArgs, { where: { id: { in: ['s1'] } } });
  assert.equal(profile.playEvents.length, 1);
  assert.equal(profile.playEvents[0].song?.id, 's1');
});
