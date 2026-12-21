/** Pure helpers for the Android media notification (capacitor-music-controls-plugin). */
import { normalizeSongMetadata } from './songMetadata';

function safeRemoteCover(url) {
  if (!url || typeof url !== 'string') return '';
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : '';
}

/** What the notification shows. `cover` is the song's picture (an https address; the plugin downloads it). */
export function controlsOptions(song, { isPlaying = false, duration = 0, currentTime = 0 } = {}) {
  const meta = normalizeSongMetadata(song);
  const artist = meta.singers || meta.primaryArtist || 'TamilTunes';
  return {
    track: meta.title || '',
    artist,
    album: meta.movie || meta.album || 'TamilTunes',
    cover: safeRemoteCover(meta.image || song?.image),
    hasPrev: true,
    hasNext: true,
    hasClose: false,
    notificationIcon: 'ic_notification', // android/app/src/main/res/drawable/ic_notification.xml (the logo's note)
    dismissable: false, // a playing song keeps its notification; it goes away when playback stops or the app is closed
    isPlaying: Boolean(isPlaying),
    duration: duration > 0 ? Math.round(duration) : 0,
    elapsed: Math.max(0, Math.round(currentTime)),
    hasScrubbing: duration > 0,
    ticker: meta.title ? `${meta.title} · TamilTunes` : 'TamilTunes',
  };
}

/** Which player action a notification / headset event means (or null to ignore it). */
export function actionForEvent(event) {
  switch (event?.message) {
    case 'music-controls-play': return { type: 'play' };
    case 'music-controls-pause':
    case 'music-controls-stop':
    case 'music-controls-headset-unplugged': return { type: 'pause' }; // pull the headphones out: stop the music
    case 'music-controls-toggle-play-pause': return { type: 'toggle' };
    case 'music-controls-duck': return { type: 'duck' };
    case 'music-controls-unduck': return { type: 'unduck' };
    case 'music-controls-next': return { type: 'next', trigger: 'lock-screen-next' };
    case 'music-controls-synthetic-next': return { type: 'next', trigger: 'native-synthetic-next' };
    case 'music-controls-previous': return { type: 'previous' };
    case 'music-controls-destroy': return { type: 'dismissed' };
    case 'music-controls-seek-to': return Number.isFinite(Number(event.position)) ? { type: 'seek', position: Math.max(0, Number(event.position)) } : null;
    default: return null; // media-button, plugged ...: nothing to do
  }
}

/** The notification is only for songs the audio engine plays: YouTube's player stops when the screen locks, so it gets no controls. */
export const shouldShowControls = ({ native, song, engine }) => Boolean(native && song && engine !== 'youtube');

/** Avoid rebuilding the notification on 1s rounding jitter; rebuild on track/metadata/cover change or meaningful duration change (0 <-> >0 or >= 2s). */
export function shouldRecreateControls(prev, next) {
  if (!prev) return true;
  if (
    prev.songId !== next.songId ||
    prev.title !== next.title ||
    prev.artist !== next.artist ||
    (prev.album || '') !== (next.album || '') ||
    (prev.cover || '') !== (next.cover || '')
  ) {
    return true;
  }
  const prevDur = Number(prev.durationSec) || 0;
  const nextDur = Number(next.durationSec) || 0;
  if ((prevDur === 0) !== (nextDur === 0)) return true;
  return Math.abs(prevDur - nextDur) >= 2;
}
