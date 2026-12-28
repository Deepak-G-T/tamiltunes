/**
 * Unified Spotify-style Queue Manager facade.
 * Re-exports the pure immutable queue engine from `lib/radioQueue.js` and adds
 * provider-aware eligibility skipping without duplicating queue state.
 */
import {
  createQueueState,
  playFromSearch,
  playFromContext,
  switchToRadio,
  advance,
  previous,
  jumpTo,
  addToQueue,
  playNext,
  removeFromUpcoming,
  reorderUpcoming,
  clearUserQueue,
  clearUpcoming,
  removeByUids,
  restoreRemoved,
  moveToQueue,
  moveManyToQueue,
  findQueued,
  isQueueFull,
  setAutoplay,
  getSections,
  toFlatQueue,
  newUid,
} from '../../lib/radioQueue';
import { getVideoId } from '../../lib/playbackLogic';

export function isTrackPlayable(song) {
  if (!song || !song.id) return false;
  if (song.unavailable === true) return false;
  const hasAudio = Boolean(song.streamUrl || song.url || (typeof song.id === 'string' && !song.id.startsWith('yt_')));
  const hasVideo = Boolean(getVideoId(song));
  return hasAudio || hasVideo;
}

/**
 * Advance to the next eligible playable track, skipping up to `maxSkip` unplayable entries safely.
 */
export function advanceToEligible(state, { reason = 'skip', maxSkip = 5, isPlayable = isTrackPlayable, ...opts } = {}) {
  let result = advance(state, { reason, ...opts });
  let skipped = 0;
  while (result.status === 'playing' && result.song && !isPlayable(result.song) && skipped < maxSkip) {
    skipped += 1;
    result = advance(result.state, { reason: 'skip', ...opts });
  }
  return result;
}

export {
  createQueueState,
  playFromSearch,
  playFromContext,
  switchToRadio,
  advance,
  previous,
  jumpTo,
  addToQueue,
  playNext,
  removeFromUpcoming,
  reorderUpcoming,
  clearUserQueue,
  clearUpcoming,
  removeByUids,
  restoreRemoved,
  moveToQueue,
  moveManyToQueue,
  findQueued,
  isQueueFull,
  setAutoplay,
  getSections,
  toFlatQueue,
  newUid,
};
