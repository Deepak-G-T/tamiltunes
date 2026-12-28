import { describe, it, expect } from 'vitest';
import {
  EMBEDDED_PLAYER_ID,
  readExternalPlayerPrefs,
  writeExternalPlayerPrefs,
  getSelectedYouTubeProvider,
  setSelectedYouTubeProvider,
  extractValidVideoId,
  buildExternalWatchUrl,
  explainExternalPlayerError,
  openInExternalPlayer,
} from './externalPlayer';

const makeStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

describe('External ReVanced YouTube Player', () => {
  it('persists and sanitizes playback preferences', () => {
    const s = makeStorage();
    expect(readExternalPlayerPrefs(s)).toEqual({
      enabled: false,
      preferredPlayer: 'revanced_youtube',
      allowFallback: true,
    });
    const next = writeExternalPlayerPrefs(s, { enabled: true, preferredPlayer: 'revanced_yt_music', allowFallback: false });
    expect(next).toEqual({ enabled: true, preferredPlayer: 'revanced_yt_music', allowFallback: false });
    expect(readExternalPlayerPrefs(s)).toEqual(next);

    const invalid = writeExternalPlayerPrefs(s, { preferredPlayer: 'unknown_app' });
    expect(invalid.preferredPlayer).toBe('revanced_youtube');
  });

  it('maps YouTube playback provider selection between embedded and external apps', () => {
    const s = makeStorage();
    expect(getSelectedYouTubeProvider(readExternalPlayerPrefs(s))).toBe(EMBEDDED_PLAYER_ID);
    const revanced = setSelectedYouTubeProvider(s, 'revanced_youtube');
    expect(revanced.enabled).toBe(true);
    expect(getSelectedYouTubeProvider(revanced)).toBe('revanced_youtube');
    const backToEmbedded = setSelectedYouTubeProvider(s, EMBEDDED_PLAYER_ID);
    expect(backToEmbedded.enabled).toBe(false);
    expect(getSelectedYouTubeProvider(backToEmbedded)).toBe(EMBEDDED_PLAYER_ID);
  });

  it('extracts and validates 11-char YouTube video IDs from songs and URLs', () => {
    expect(extractValidVideoId({ id: 'yt_dNaW_BJgclk' })).toBe('dNaW_BJgclk');
    expect(extractValidVideoId({ videoId: 'AZ3U1PkKpYo' })).toBe('AZ3U1PkKpYo');
    expect(extractValidVideoId('https://music.youtube.com/watch?v=WWr9086eWtY&list=RD')).toBe('WWr9086eWtY');
    expect(extractValidVideoId({ id: 'saavn_123', streamUrl: 'https://aac.saavncdn.com/a.mp4' })).toBeNull();
    expect(extractValidVideoId('invalid')).toBeNull();
  });

  it('builds safe youtube.com and music.youtube.com watch URLs', () => {
    expect(buildExternalWatchUrl('dNaW_BJgclk', 'revanced_youtube')).toBe('https://www.youtube.com/watch?v=dNaW_BJgclk');
    expect(buildExternalWatchUrl('dNaW_BJgclk', 'standard_youtube')).toBe('https://www.youtube.com/watch?v=dNaW_BJgclk');
    expect(buildExternalWatchUrl('dNaW_BJgclk', 'revanced_yt_music')).toBe('https://music.youtube.com/watch?v=dNaW_BJgclk');
    expect(buildExternalWatchUrl('dNaW_BJgclk', 'standard_yt_music')).toBe('https://music.youtube.com/watch?v=dNaW_BJgclk');
    expect(buildExternalWatchUrl('bad', 'revanced_youtube')).toBeNull();
  });

  it('formats clear error messages for missing player, invalid ID, and missing activity', () => {
    expect(explainExternalPlayerError({ code: 'PLAYER_NOT_INSTALLED' })).toMatch(/not installed/i);
    expect(explainExternalPlayerError({ code: 'INVALID_VIDEO_ID' })).toMatch(/valid YouTube video ID/i);
    expect(explainExternalPlayerError({ code: 'ACTIVITY_NOT_FOUND' })).toMatch(/Could not open/i);
  });

  it('rejects cleanly when run outside native Android', async () => {
    await expect(openInExternalPlayer({ videoId: 'dNaW_BJgclk' })).rejects.toMatchObject({ code: 'UNSUPPORTED_PLATFORM' });
  });
});
