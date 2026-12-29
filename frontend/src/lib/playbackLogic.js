// Pure helpers deciding which engine plays a song and when the Video/Audio toggle is allowed.
// Kept free of React/DOM so the rules are unit-testable.

const YT_URL_RE = /youtube\.com|youtu\.be|youtube-nocookie\.com/;
const YT_ID_RE = /(?:embed\/|v=|vi=|\/v\/|youtu\.be\/|\/embed\/)([a-zA-Z0-9_-]{11})/;
const VALID_YT_ID_RE = /^[a-zA-Z0-9_-]+$/;

// YouTube-source song: its only playable thing is the YouTube embed (no separate audio stream).
export const isYouTubeSource = (song) =>
  !!song &&
  (song.source === 'youtube' ||
    song.provider === 'youtube' ||
    (typeof song.streamUrl === 'string' && YT_URL_RE.test(song.streamUrl)));

export const getVideoId = (song) => {
  if (!song) return null;
  if (song.videoMismatch === true) return null;
  if (typeof song.videoId === 'string' && VALID_YT_ID_RE.test(song.videoId.trim())) return song.videoId.trim();
  if (typeof song.youtubeId === 'string' && VALID_YT_ID_RE.test(song.youtubeId.trim())) return song.youtubeId.trim();
  if (typeof song.streamUrl === 'string') {
    const m = song.streamUrl.match(YT_ID_RE);
    if (m && m[1]) return m[1];
  }
  return null;
};

// A real audio stream exists (JioSaavn/local). YouTube-source songs only have an embed URL.
export const hasAudioStream = (song) =>
  !!song && !isYouTubeSource(song) && !!(song.streamUrl || song.downloadUrl || song.media_url);

// Toggle is offered only when BOTH engines can play this song and the video has not failed.
export const canToggleVideo = (song, unavailable = new Set()) => {
  const id = getVideoId(song);
  return hasAudioStream(song) && !!id && !unavailable.has(id);
};

// Which engine plays: 'audio' (HTML5) or 'youtube' (IFrame). A videoId alone never selects YouTube.
export const engineFor = (song, mode = 'audio', unavailable = new Set()) => {
  if (!song) return 'audio';
  if (isYouTubeSource(song)) return 'youtube';
  if (!hasAudioStream(song)) return getVideoId(song) ? 'youtube' : 'audio';
  return mode === 'video' && canToggleVideo(song, unavailable) ? 'youtube' : 'audio';
};

// 2 = bad id, 100 = removed or private, 101 / 150 = embedding turned off by the owner (also how a region block shows up)
export const isFatalEmbedError = (code) => code === 2 || code === 100 || code === 101 || code === 150;

// Decide whether a mode switch is allowed. Whether to keep playing is decided by the caller (it continues
// only if the song was playing).
export const planSwitch = ({ song, currentMode, targetMode, unavailable = new Set() }) => {
  if (!song) return { ok: false, reason: 'no-song' };
  if (currentMode === targetMode) return { ok: false, reason: 'same-mode' };
  if (targetMode === 'video' && !canToggleVideo(song, unavailable)) return { ok: false, reason: 'no-video' };
  if (targetMode === 'audio' && !hasAudioStream(song)) return { ok: false, reason: 'no-audio' };
  return { ok: true };
};

// YouTube IFrame error handling: a fatal embed error on a song that also has audio falls back to audio.
export const planEmbedError = ({ song, code }) => {
  if (isFatalEmbedError(code) && hasAudioStream(song) && getVideoId(song)) {
    return { action: 'fallback-audio', videoId: getVideoId(song) };
  }
  return { action: 'skip' }; // YouTube-only song or other error codes: keep existing skip-to-next behaviour
};

// Audio stream error handling: if an audio stream fails and a working YouTube videoId exists, fall back to YouTube once.
export const canFallbackToYouTube = (song, unavailable = new Set()) => {
  const vid = getVideoId(song);
  if (!vid || unavailable?.has?.(vid) || song?._hasFallenBackToYouTube) return null;
  return vid;
};

/**
 * YouTube's player pauses when the screen locks or the app goes to the background, and YouTube's rules do not allow working around that.
 * So a song that plays through YouTube gets a small notice instead of silently stopping. `canSwitchToAudio`: the song also has an audio stream.
 */
export const screenLockNotice = (song, engine) =>
  song && engine === 'youtube'
    ? { text: 'This song pauses when the screen locks.', canSwitchToAudio: hasAudioStream(song) }
    : null;
