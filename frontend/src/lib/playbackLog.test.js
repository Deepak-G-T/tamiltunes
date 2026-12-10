import { describe, it, expect, beforeEach } from 'vitest';
import {
  logPlaybackEvent,
  getPlaybackLog,
  formatPlaybackLog,
  clearPlaybackLog,
  safeHostOf,
  MAX_PLAYBACK_LOG_ENTRIES,
} from './playbackLog';

describe('playbackLog ring buffer', () => {
  beforeEach(() => {
    clearPlaybackLog();
  });

  it('caps the ring buffer at 300 entries', () => {
    for (let i = 0; i < 310; i++) {
      logPlaybackEvent({ event: 'tick', songId: `s_${i}`, requestId: i, trigger: 'test' });
    }
    const log = getPlaybackLog();
    expect(log.length).toBe(MAX_PLAYBACK_LOG_ENTRIES);
    expect(log[0].songId).toBe('s_10');
    expect(log[log.length - 1].songId).toBe('s_309');
  });

  it('strips full URLs, tokens, and emails while keeping host and track id', () => {
    expect(safeHostOf('https://aac.saavncdn.com/123/abc_320.mp4?token=secret')).toBe('aac.saavncdn.com');
    const entry = logPlaybackEvent({
      event: 'error',
      songId: 'saavn_999',
      queueIndex: 2,
      requestId: 7,
      currentTime: 12.34,
      duration: 210.56,
      trigger: 'error-skip',
      url: 'https://aac.saavncdn.com/999/stream.mp4?auth=xyz',
      detail: 'user@example.com Bearer abc.def.ghi https://evil.com/leak',
    });
    expect(entry.host).toBe('aac.saavncdn.com');
    expect(entry.songId).toBe('saavn_999');
    expect(entry.detail).not.toContain('user@example.com');
    expect(entry.detail).not.toContain('abc.def.ghi');
    expect(entry.detail).not.toContain('https://evil.com');
    expect(formatPlaybackLog()).toContain('saavn_999');
  });

  it('records rounded ttfs_ms and gap_ms latency metrics when valid and ignores negative values', () => {
    const entry = logPlaybackEvent({
      event: 'playing',
      songId: 'saavn_123',
      ttfsMs: 342.7,
      gapMs: 118.2,
    });
    expect(entry.ttfs_ms).toBe(343);
    expect(entry.gap_ms).toBe(118);

    const ignored = logPlaybackEvent({
      event: 'playing',
      songId: 'saavn_124',
      ttfsMs: -5,
      gapMs: Number.NaN,
    });
    expect(ignored.ttfs_ms).toBeUndefined();
    expect(ignored.gap_ms).toBeUndefined();
  });
});
