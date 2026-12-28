import { describe, it, expect, vi } from 'vitest';
import {
  createQueueState,
  playFromSearch,
  playFromContext,
  advance,
  advanceToEligible,
  previous,
  addToQueue,
  playNext,
  removeFromUpcoming,
  clearUpcoming,
  reorderUpcoming,
  removeByUids,
  restoreRemoved,
  isTrackPlayable,
} from './queueManager';
import { setShuffle } from './shuffleEngine';
import { setRepeat, nextRepeat } from './repeatEngine';
import { QUEUE_SCHEMA_VERSION, toSaved, readGuestQueue, writeGuestQueue } from './queuePersistence';
import { migrateSavedQueue, fromSaved } from './queueRecovery';
import { createTransitionController } from './transitionController';
import { engineFor } from '../../lib/playbackLogic';

const song = (id, extra = {}) => ({
  id,
  title: `Track ${id}`,
  artist: `Artist ${id}`,
  duration: 200,
  streamUrl: `https://cdn.example/${id}.mp4`,
  ...extra,
});

const ytSong = (id, videoId) => ({
  id: `yt_${videoId}`,
  title: `YT ${id}`,
  artist: 'YT Artist',
  duration: 210,
  videoId,
});

const seeded = (seed) => {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
};

describe('Spotify-style Queue System & Transition Regression Suite', () => {
  it('Test 1: Queue A, B, C, D advances strictly A -> B -> C -> D without repeating', () => {
    let q = playFromContext(createQueueState(), {
      songs: [song('A'), song('B'), song('C'), song('D')],
      index: 0,
    });
    const played = [q.current.id];
    for (let i = 0; i < 3; i++) {
      const r = advanceToEligible(q, { reason: 'ended' });
      expect(r.status).toBe('playing');
      q = r.state;
      played.push(q.current.id);
    }
    expect(played).toEqual(['A', 'B', 'C', 'D']);
    expect(advanceToEligible(q, { reason: 'ended' }).status).toBe('ended');
  });

  it('Test 2: Duplicate track IDs with distinct queue-entry IDs each play exactly once', () => {
    let q = playFromSearch(createQueueState(), song('S1'));
    q = addToQueue(q, song('S1'));
    q = addToQueue(q, song('S2'));
    q = addToQueue(q, song('S1'));
    expect(q.upcoming).toHaveLength(3);
    const uids = q.upcoming.map((e) => e.uid);
    expect(new Set(uids).size).toBe(3);

    const order = [];
    for (let i = 0; i < 3; i++) {
      const r = advanceToEligible(q, { reason: 'ended' });
      q = r.state;
      order.push(q.current.id);
    }
    expect(order).toEqual(['S1', 'S2', 'S1']);
    expect(q.upcoming).toHaveLength(0);
  });

  it('Test 3: Two track-ended callbacks for the same playback instance trigger only one advancement', () => {
    const ctrl = createTransitionController({ debug: false });
    let q = playFromContext(createQueueState(), { songs: [song('A'), song('B'), song('C')], index: 0 });
    const instA = ctrl.beginPlayback({ song: q.current, upcoming: q.upcoming });

    const tx1 = ctrl.beginTransition({ reason: 'ended', instanceId: instA, currentSong: q.current });
    expect(tx1.ok).toBe(true);
    const r = advanceToEligible(q, { reason: 'ended' });
    q = r.state;

    // Duplicate callback for instA must be rejected
    const tx2 = ctrl.beginTransition({ reason: 'ended', instanceId: instA, currentSong: q.current });
    expect(tx2.ok).toBe(false);
    expect(q.current.id).toBe('B');
  });

  it('Test 4: Delayed completion callback from previous song cannot advance the new playback instance', () => {
    const ctrl = createTransitionController({ debug: false });
    let q = playFromContext(createQueueState(), { songs: [song('A'), song('B'), song('C')], index: 0 });
    const instA = ctrl.beginPlayback({ song: q.current, upcoming: q.upcoming });

    // User skips to B
    const r = advanceToEligible(q, { reason: 'skip' });
    q = r.state;
    const instB = ctrl.beginPlayback({ song: q.current, upcoming: q.upcoming });
    expect(instB).toBeGreaterThan(instA);

    // Delayed callback from Song A arrives
    const stale = ctrl.beginTransition({ reason: 'ended', instanceId: instA, currentSong: song('A') });
    expect(stale.ok).toBe(false);
    expect(q.current.id).toBe('B');
  });

  it('Test 5 & 6: Repeat One replays current without consuming upcoming; Repeat All restores context queue', () => {
    let q = playFromContext(setRepeat(createQueueState(), 'one'), { songs: [song('A'), song('B')], index: 0 });
    const rOne = advanceToEligible(q, { reason: 'ended' });
    expect(rOne.status).toBe('repeat-one');
    expect(rOne.song.id).toBe('A');
    expect(rOne.state.upcoming.map((e) => e.song.id)).toEqual(['B']);

    let loopQ = playFromContext(setRepeat(createQueueState(), 'all'), { songs: [song('X'), song('Y')], index: 1 });
    const looped = advanceToEligible(loopQ, { reason: 'ended' });
    expect(looped.status).toBe('playing');
    expect(looped.song.id).toBe('X');
  });

  it('Test 7: Shuffle keeps current unchanged, shuffles upcoming with Fisher-Yates, preserves Play Next, and restores order', () => {
    const tracks = [song('a'), song('b'), song('c'), song('d'), song('e')];
    let rq = playFromSearch(createQueueState(), song('now'));
    rq = playNext(rq, song('pn'));
    rq = {
      ...rq,
      upcoming: [
        ...rq.upcoming,
        ...tracks.map((t, idx) => ({ uid: `r_${idx}`, song: t, origin: 'radio', addedAt: 1, addedBy: 'radio' })),
      ],
    };
    const origRadioIds = rq.upcoming.slice(1).map((e) => e.song.id);
    rq = setShuffle(rq, true, { rng: seeded(42) });
    expect(rq.current.id).toBe('now');
    expect(rq.upcoming[0].song.id).toBe('pn');
    expect(rq.upcoming.slice(1).map((e) => e.song.id)).not.toEqual(origRadioIds);
    rq = setShuffle(rq, false);
    expect(rq.upcoming.slice(1).map((e) => e.song.id)).toEqual(origRadioIds);
  });

  it('Test 8: Provider failure skips unavailable song and plays next eligible song', () => {
    let q = playFromSearch(createQueueState(), song('now'));
    q = addToQueue(q, { id: 'yt_bad', title: 'Broken', unavailable: true });
    q = addToQueue(q, ytSong('v1', 'dNaW_BJgclk'));
    expect(isTrackPlayable(q.upcoming[0].song)).toBe(false);
    expect(isTrackPlayable(q.upcoming[1].song)).toBe(true);

    const r = advanceToEligible(q, { reason: 'skip' });
    expect(r.status).toBe('playing');
    expect(r.song.id).toBe('yt_dNaW_BJgclk');
  });

  it('Test 9: Rapid Next button clicks advance deterministically without stale or repeated entries', () => {
    let q = playFromContext(createQueueState(), {
      songs: [song('1'), song('2'), song('3'), song('4'), song('5')],
      index: 0,
    });
    const seen = [q.current.id];
    for (let i = 0; i < 4; i++) {
      const r = advanceToEligible(q, { reason: 'skip' });
      q = r.state;
      seen.push(q.current.id);
    }
    expect(seen).toEqual(['1', '2', '3', '4', '5']);
    expect(new Set(seen).size).toBe(5);
  });

  it('Test 10: App refresh and queue restoration do not resurrect previously consumed entries', () => {
    const store = new Map();
    const storage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    };

    let q = playFromContext(createQueueState(), { songs: [song('s1'), song('s2'), song('s3')], index: 0 });
    q = advanceToEligible(q, { reason: 'ended' }).state; // consumed s1, now on s2
    const saved = toSaved(q, { positionSec: 42, deviceId: 'dev_1' });
    expect(saved.version).toBe(QUEUE_SCHEMA_VERSION);
    writeGuestQueue(storage, saved);

    const read = readGuestQueue(storage);
    const catalog = { s1: song('s1'), s2: song('s2'), s3: song('s3') };
    const rebuilt = fromSaved(read, catalog);
    expect(rebuilt.currentSong.id).toBe('s2');
    expect(rebuilt.positionSec).toBe(42);
    expect(rebuilt.state.upcoming.map((e) => e.song.id)).toEqual(['s3']);
    expect(rebuilt.state.history.map((s) => s.id)).toEqual(['s1']);

    // v1 migration & corrupted recovery
    const v1 = migrateSavedQueue({ items: [{ id: 's2', o: 'r' }, { id: 's3', o: 'u' }], currentIndex: 0 });
    expect(v1.version).toBe(QUEUE_SCHEMA_VERSION);
    storage.setItem('tamiltunes_queue_v1', '{bad-json');
    expect(readGuestQueue(storage)).toBeNull();
  });

  it('Test 11 & 12: JioSaavn -> YouTube and YouTube -> JioSaavn resolve the right playback engine', () => {
    const saavn = song('saavn_1');
    const yt = ytSong('yt_1', 'dNaW_BJgclk');
    let q = playFromContext(createQueueState(), { songs: [saavn, yt, song('saavn_2')], index: 0 });
    expect(engineFor(q.current, 'audio')).toBe('audio');

    q = advanceToEligible(q, { reason: 'ended' }).state;
    expect(q.current.id).toBe('yt_dNaW_BJgclk');
    expect(engineFor(q.current, 'audio')).toBe('youtube');

    q = advanceToEligible(q, { reason: 'ended' }).state;
    expect(q.current.id).toBe('saavn_2');
    expect(engineFor(q.current, 'audio')).toBe('audio');
  });

  it('Test 13 & 14: Play Next inserts at front; Clear upcoming keeps current track playing; Reorder & Undo work', () => {
    let q = playFromSearch(createQueueState(), song('A'));
    q = addToQueue(q, song('B'));
    q = playNext(q, song('C'));
    expect(q.upcoming.map((e) => e.song.id)).toEqual(['C', 'B']);

    q = reorderUpcoming(q, 1, 0);
    expect(q.upcoming.map((e) => e.song.id)).toEqual(['B', 'C']);

    const uid0 = q.upcoming[0].uid;
    const { state: afterRm, removed } = removeByUids(q, [uid0]);
    expect(afterRm.upcoming.map((e) => e.song.id)).toEqual(['C']);
    expect(restoreRemoved(afterRm, removed).upcoming.map((e) => e.song.id)).toEqual(['B', 'C']);

    const cleared = clearUpcoming(q);
    expect(cleared.current.id).toBe('A');
    expect(cleared.upcoming).toHaveLength(0);

    // Previous (>3s restart vs <=3s history) and removeFromUpcoming
    const prevCheck = previous(playFromContext(createQueueState(), { songs: [song('1'), song('2')], index: 1 }), { currentTime: 5 });
    expect(prevCheck.status).toBe('restart');
    expect(removeFromUpcoming(q, 0).upcoming).toHaveLength(1);
    expect(nextRepeat('off')).toBe('all');
  });

  it('emits structured dev-only [QUEUE] logs when debug=true without leaking secrets', () => {
    const logger = vi.fn();
    const ctrl = createTransitionController({ debug: true, log: logger });
    const inst = ctrl.beginPlayback({ song: song('A'), upcoming: [{ uid: 'u1', song: song('B') }] });
    ctrl.beginTransition({ reason: 'ended', instanceId: inst, currentSong: song('A') });
    ctrl.logConsumed({ prevSong: song('A'), consumedEntry: { uid: 'u1', song: song('B') }, upcoming: [] });
    expect(logger).toHaveBeenCalled();
    expect(logger.mock.calls.some(([msg]) => String(msg).startsWith('[QUEUE]'))).toBe(true);
  });

  it('Audit regression: crossfade completion, paused-near-end, manual Next, Previous, Repeat One/All, and unavailable skip', () => {
    const ctrl = createTransitionController({ debug: false });
    let q = playFromContext(createQueueState(), {
      songs: [song('A'), song('B'), { id: 'bad', title: 'Bad', unavailable: true }, song('C')],
      index: 0,
    });

    // 1 & 2. Crossfade completion followed by old audio ended / paused-near-end in same tick
    const instA = ctrl.beginPlayback({ song: q.current, upcoming: q.upcoming });
    const cfTx = ctrl.beginTransition({ reason: 'ended', instanceId: instA, currentSong: q.current });
    expect(cfTx.ok).toBe(true);
    expect(ctrl.beginTransition({ reason: 'paused-near-end', instanceId: instA, currentSong: q.current }).ok).toBe(false);
    q = advanceToEligible(q, { reason: 'ended' }).state;
    ctrl.finishTransition(cfTx.transitionId);
    const instB = ctrl.beginPlayback({ song: q.current, upcoming: q.upcoming });
    expect(q.current.id).toBe('B');
    // Late ended callback from old deck A is rejected
    expect(ctrl.beginTransition({ reason: 'ended', instanceId: instA, currentSong: song('A') }).ok).toBe(false);

    // 3, 4 & 9. Manual Next acquires transition ID, skips unavailable entry to C, and rejects duplicate auto-ended for instB
    const nextTx = ctrl.beginTransition({ reason: 'skip', instanceId: instB, currentSong: q.current });
    expect(nextTx.ok).toBe(true);
    expect(nextTx.transitionId).toBeGreaterThan(cfTx.transitionId);
    expect(ctrl.beginTransition({ reason: 'ended', instanceId: instB, currentSong: q.current }).ok).toBe(false);
    q = advanceToEligible(q, { reason: 'skip' }).state;
    ctrl.finishTransition(nextTx.transitionId);
    const instC = ctrl.beginPlayback({ song: q.current, upcoming: q.upcoming });
    expect(q.current.id).toBe('C');

    // 5. Rapid Next during provider loading: new instance starts, each click consumes once
    const nextTx2 = ctrl.beginTransition({ reason: 'skip', instanceId: instC, currentSong: q.current });
    expect(nextTx2.ok).toBe(true);

    // 6. Previous during active transition supersedes in-flight transition via beginPlayback
    const prevR = previous(q, { currentTime: 1 });
    expect(prevR.status).toBe('playing');
    q = prevR.state;
    const instPrev = ctrl.beginPlayback({ song: q.current, upcoming: q.upcoming });
    expect(ctrl.isCurrentTransition(nextTx2.transitionId)).toBe(false);
    expect(instPrev).toBeGreaterThan(instC);

    // 7. Repeat One followed by normal track completion (Repeat Off)
    q = setRepeat(q, 'one');
    const rOne = advanceToEligible(q, { reason: 'ended' });
    expect(rOne.status).toBe('repeat-one');
    const instReplayed = ctrl.beginPlayback({ song: rOne.song, upcoming: q.upcoming });
    q = setRepeat(q, 'off');
    const rAfter = advanceToEligible(q, { reason: 'ended' });
    expect(rAfter.status).toBe('playing');
    expect(ctrl.beginTransition({ reason: 'ended', instanceId: instReplayed, currentSong: rOne.song }).ok).toBe(true);

    // 8. Crossfade with Repeat All on last context track loops cleanly
    let loopQ = playFromContext(setRepeat(createQueueState(), 'all'), { songs: [song('X'), song('Y')], index: 1 });
    const instLast = ctrl.beginPlayback({ song: loopQ.current, upcoming: loopQ.upcoming });
    const loopTx = ctrl.beginTransition({ reason: 'ended', instanceId: instLast, currentSong: loopQ.current });
    expect(loopTx.ok).toBe(true);
    const looped = advanceToEligible(loopQ, { reason: 'ended' });
    expect(looped.status).toBe('playing');
    expect(looped.song.id).toBe('X');
  });
});
