import { describe, it, expect } from 'vitest';
import {
  SPOTIFY_MATCH_BATCH_SIZE,
  chunkInBatches,
  initSpotifyImportState,
  runResumableMatching,
  getOrderedSelectedSongIds,
} from './spotifyImportBatch';

describe('spotifyImportBatch', () => {
  it.each([300, 500, 1000, 5000])('handles %i rows in batches of 20 preserving order', async (count) => {
    const tracks = Array.from({ length: count }, (_, i) => ({
      position: i,
      title: `Track ${i + 1}`,
      artist: `Artist ${(i % 10) + 1}`,
    }));
    expect(chunkInBatches(tracks, SPOTIFY_MATCH_BATCH_SIZE)).toHaveLength(Math.ceil(count / 20));

    const initial = initSpotifyImportState(tracks);
    let batchCalls = 0;
    const res = await runResumableMatching({
      rows: initial,
      batchSize: 20,
      matchBatchFn: async (items) => {
        batchCalls++;
        expect(items.length).toBeLessThanOrEqual(20);
        return items.map((it, k) => ({
          status: k % 5 === 0 ? 'not_found' : 'matched',
          selected: k % 5 === 0 ? null : { id: `id_${it.title}`, canonicalId: `cid_${it.title}`, title: it.title, artist: it.artist },
          candidates: [],
        }));
      },
    });
    expect(batchCalls).toBe(Math.ceil(count / 20));
    expect(res.interrupted).toBe(false);
    expect(res.summary.total).toBe(count);
    expect(res.summary.unmatched).toBeGreaterThan(0);
    expect(res.rows[0].position).toBe(0);
    expect(res.rows[count - 1].position).toBe(count - 1);
  });

  it('detects duplicates and supports resume after interruption without losing unmatched tracks', async () => {
    const tracks = Array.from({ length: 45 }, (_, i) => ({
      position: i,
      title: i === 25 ? 'Track 1' : `Track ${i + 1}`,
      artist: i === 25 ? 'Artist 1' : `Artist ${i + 1}`,
    }));
    const initial = initSpotifyImportState(tracks);
    let stopAfterOne = true;

    const first = await runResumableMatching({
      rows: initial,
      batchSize: 20,
      isAborted: () => !stopAfterOne,
      matchBatchFn: async (items) => {
        stopAfterOne = false;
        return items.map((it, k) => ({
          status: k === 3 ? 'not_found' : 'matched',
          selected: k === 3 ? null : { id: `id_${it.title}`, canonicalId: `cid_${it.title}`, title: it.title, artist: it.artist },
          candidates: [],
        }));
      },
    });
    expect(first.interrupted).toBe(true);
    expect(first.nextIndex).toBe(20);
    expect(first.rows[3].status).toBe('not_found');

    const resumed = await runResumableMatching({
      rows: first.rows,
      startIndex: first.nextIndex,
      batchSize: 20,
      matchBatchFn: async (items) => items.map((it) => ({
        status: 'matched',
        selected: { id: `id_${it.title}`, canonicalId: `cid_${it.title}`, title: it.title, artist: it.artist },
        candidates: [],
      })),
    });
    expect(resumed.interrupted).toBe(false);
    expect(resumed.rows[3].status).toBe('not_found'); // unmatched track NEVER lost
    expect(resumed.rows[25].duplicate).toBe(true);
    expect(resumed.summary.duplicates).toBe(1);
    const orderedIds = getOrderedSelectedSongIds(resumed.rows);
    expect(orderedIds[0]).toBe('id_Track 1');
    expect(orderedIds).not.toContain('id_Track 4');
    expect(orderedIds).toHaveLength(43); // 45 - 1 unmatched - 1 duplicate
  });
});
