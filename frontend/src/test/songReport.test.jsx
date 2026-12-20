import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearPlaybackLog,
  logPlaybackEvent,
  getReportDiagnostics,
} from '../lib/playbackLog';
import { SONG_REPORT_REASONS } from '../components/common/SongReportDialog';

function installMemoryLocalStorage() {
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
  };
}

describe('Song Problem Reporting & Privacy-Safe Diagnostics', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
    clearPlaybackLog();
  });

  it('exposes the 4 required report reasons', () => {
    expect(SONG_REPORT_REASONS.map((r) => r.label)).toEqual([
      'Wrong song',
      'Wrong title or artist',
      "Won't play",
      'Bad quality',
    ]);
  });

  it('extracts only technical playback events for the reported song and scrubs URLs/emails/tokens', () => {
    logPlaybackEvent({ event: 'play', songId: 'saavn_s1', url: 'https://aac.saavncdn.com/private/a.mp4' });
    logPlaybackEvent({ event: 'stalled', songId: 'saavn_s1', trigger: 'buffer' });
    logPlaybackEvent({
      event: 'audio_error',
      songId: 'saavn_s1',
      trigger: 'network',
      detail: 'Bearer secret123 for test@example.com on https://aac.saavncdn.com/b.mp4',
    });
    logPlaybackEvent({ event: 'play', songId: 'saavn_other', detail: 'ignore other song' });

    const diag = getReportDiagnostics('saavn_s1');
    expect(diag.events).toHaveLength(3);
    expect(diag.events.map((e) => e.type)).toEqual([
      'playback_started',
      'buffering_occurred',
      'playback_failed',
    ]);
    const serialized = JSON.stringify(diag);
    expect(serialized).not.toContain('saavncdn.com');
    expect(serialized).not.toContain('test@example.com');
    expect(serialized).not.toContain('secret123');
    expect(serialized).not.toContain('saavn_other');
  });
});
