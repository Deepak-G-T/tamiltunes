/**
 * Authoritative Playback Transition Controller.
 * Prevents duplicate track-ended callbacks, stale async provider completions,
 * and concurrent next-track race conditions using monotonic playbackInstanceId
 * and transitionId generation tokens.
 */

const isDevEnv = () => {
  try {
    return Boolean(typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV);
  } catch {
    return false;
  }
};

export function createTransitionController({ debug = isDevEnv(), log = console.debug } = {}) {
  let playbackInstanceId = 0;
  let transitionSeq = 0;
  let inFlightTransitionId = null;
  const completedInstances = new Set();

  const emit = (msg, detail) => {
    if (!debug) return;
    try {
      log(`[QUEUE] ${msg}`, detail ?? '');
    } catch { /* ignore logger errors */ }
  };

  return {
    getPlaybackInstanceId: () => playbackInstanceId,
    getInFlightTransitionId: () => inFlightTransitionId,

    /** Start a fresh playback instance, invalidating any older in-flight transition. */
    beginPlayback({ song, entryUid = null, upcoming = [] } = {}) {
      playbackInstanceId += 1;
      inFlightTransitionId = null;
      if (completedInstances.size > 200) completedInstances.clear();
      const preview = (upcoming || [])
        .slice(0, 5)
        .map((e) => `${e.uid || '?'}:${e.song?.title || e.song?.id || '?'}`)
        .join(', ');
      emit(`Playback started: ${song?.title || song?.id || 'unknown'}`, {
        playbackInstanceId,
        entryUid,
        upcomingPreview: preview,
      });
      return playbackInstanceId;
    },

    /** Check whether a completion/error callback belongs to the active, uncompleted playback instance. */
    canAcceptCallback(instanceId, reason = 'callback') {
      if (instanceId !== playbackInstanceId) {
        emit(`Transition rejected: stale_playback_instance (${reason})`, {
          expected: playbackInstanceId,
          received: instanceId,
        });
        return false;
      }
      if (completedInstances.has(instanceId)) {
        emit(`Transition rejected: duplicate_completion (${reason})`, { instanceId });
        return false;
      }
      return true;
    },

    /**
     * Begin an atomic queue transition.
     * When `requireInstance` is provided, rejects stale/duplicate completions for that instance.
     */
    beginTransition({ reason = 'skip', instanceId = null, currentSong = null } = {}) {
      if (instanceId !== null && !this.canAcceptCallback(instanceId, reason)) {
        return { ok: false, reason: 'stale_or_duplicate' };
      }
      if (inFlightTransitionId !== null && instanceId !== null && completedInstances.has(instanceId)) {
        emit(`Transition rejected: transition_in_flight (${reason})`, { inFlightTransitionId, instanceId });
        return { ok: false, reason: 'transition_in_flight' };
      }
      if (inFlightTransitionId !== null && reason !== 'skip' && reason !== 'error-skip') {
        emit(`Transition rejected: transition_in_flight (${reason})`, { inFlightTransitionId });
        return { ok: false, reason: 'transition_in_flight' };
      }
      if (instanceId !== null) {
        completedInstances.add(instanceId);
      } else if (playbackInstanceId > 0) {
        completedInstances.add(playbackInstanceId);
      }
      const transitionId = ++transitionSeq;
      inFlightTransitionId = transitionId;
      emit(`Track ended (${reason}): ${currentSong?.title || currentSong?.id || 'none'}`, {
        playbackInstanceId,
        transitionId,
      });
      return { ok: true, transitionId };
    },

    logConsumed({ prevSong, consumedEntry, upcoming = [] } = {}) {
      if (prevSong) emit(`Previous track moved to history: ${prevSong.title || prevSong.id}`);
      if (consumedEntry) {
        emit(`Consuming entry: ${consumedEntry.uid || 'unknown'} / ${consumedEntry.song?.title || consumedEntry.song?.id}`);
        emit(`Current track updated: ${consumedEntry.song?.title || consumedEntry.song?.id}`);
      }
      const rest = (upcoming || []).slice(0, 5).map((e) => e.song?.title || e.song?.id).join(', ');
      emit(`Remaining upcoming (${(upcoming || []).length}): ${rest || 'empty'}`);
    },

    logFailure({ song, reason } = {}) {
      emit(`Provider playback failure: ${song?.title || song?.id || 'unknown'} (${reason || 'error'})`);
    },

    isCurrentTransition: (transitionId) => inFlightTransitionId === transitionId,

    finishTransition(transitionId) {
      if (transitionId == null || inFlightTransitionId === transitionId) {
        inFlightTransitionId = null;
      }
    },
  };
}
