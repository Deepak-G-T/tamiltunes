import { describe, it, expect } from 'vitest';
import { isStrictTamilTrack, filterStrictTamilQueue } from './tamilLanguage';
import { createQueueState, playFromContext, advance, previous } from './radioQueue';
import { toSaved, fromSaved } from './queuePersist';

describe('Strict Tamil Language Filter & Queue Preservation', () => {
  const tracks = [
    { id: 'ta1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', composer: 'A. R. Rahman', language: 'tamil', duration: 240 },
    { id: 'ta2', title: 'தமிழ் பாடல்', artist: 'Sid Sriram', duration: 220 },
    { id: 'hi1', title: 'Kun Faya Kun', artist: 'A. R. Rahman', language: 'hindi', duration: 300 },
    { id: 'te1', title: 'Butta Bomma', artist: 'Armaan Malik', language: 'telugu', duration: 200 },
    { id: 'ml1', title: 'Malare', artist: 'Vijay Yesudas', language: 'malayalam', duration: 250 },
    { id: 'unk1', title: 'Mystery Song', artist: 'A. R. Rahman', album: 'Unknown Album', duration: 210 },
  ];

  it('accepts only verified Tamil tracks and rejects Hindi, Telugu, Malayalam, and unknown tracks', () => {
    expect(isStrictTamilTrack(tracks[0])).toBe(true);
    expect(isStrictTamilTrack(tracks[1])).toBe(true);
    expect(isStrictTamilTrack(tracks[2])).toBe(false);
    expect(isStrictTamilTrack(tracks[3])).toBe(false);
    expect(isStrictTamilTrack(tracks[4])).toBe(false);
    expect(isStrictTamilTrack(tracks[5])).toBe(false);

    const filtered = filterStrictTamilQueue(tracks);
    expect(filtered.map((t) => t.id)).toEqual(['ta1', 'ta2']);
  });

  it('preserves Tamil-only filtering across Next/Previous and queue restoration', () => {
    const filtered = filterStrictTamilQueue(tracks);
    let state = playFromContext(createQueueState(), {
      songs: filtered,
      index: 0,
      type: 'discovery',
      label: 'Romantic Mix',
      strictLanguage: 'tamil',
    });
    expect(state.context.strictLanguage).toBe('tamil');
    expect(state.current.id).toBe('ta1');

    // Next advances only to verified Tamil track
    const nextRes = advance(state, { reason: 'skip' });
    expect(nextRes.song.id).toBe('ta2');
    state = nextRes.state;

    // Previous returns to ta1
    const prevRes = previous(state);
    expect(prevRes.song.id).toBe('ta1');
    state = prevRes.state;

    // Queue persistence & restoration preserves strictLanguage: 'tamil'
    const saved = toSaved(state, { positionSec: 42, deviceId: 'dev1' });
    expect(saved.strictLanguage).toBe('tamil');

    const byId = Object.fromEntries(filtered.map((t) => [t.id, t]));
    const restored = fromSaved(saved, byId);
    expect(restored.state.context.strictLanguage).toBe('tamil');
    expect(restored.state.context.type).toBe('discovery');
    expect(restored.currentSong.id).toBe('ta1');
  });
});
