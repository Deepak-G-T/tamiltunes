import { describe, it, expect } from 'vitest';
import { parseLyrics, findActiveLyricIndex, findActiveWordIndex } from './lrcParser';

describe('lrcParser', () => {
  it('parses valid LRC with millisecond precision and sorts out-of-order timestamps', () => {
    const raw = `[01:05.2]Second line
[00:12.50]First line
[00:02.125]Intro line`;
    const parsed = parseLyrics(raw);
    expect(parsed.synced).toBe(true);
    expect(parsed.format).toBe('lrc');
    expect(parsed.lines).toEqual([
      { timeSec: 2.125, text: 'Intro line' },
      { timeSec: 12.5, text: 'First line' },
      { timeSec: 65.2, text: 'Second line' },
    ]);
  });

  it('supports multiple timestamps on a single line', () => {
    const raw = '[00:10.00][00:45.50]Chorus repeat';
    const parsed = parseLyrics(raw);
    expect(parsed.synced).toBe(true);
    expect(parsed.lines).toEqual([
      { timeSec: 10, text: 'Chorus repeat' },
      { timeSec: 45.5, text: 'Chorus repeat' },
    ]);
  });

  it('applies offset metadata and clamps to 0', () => {
    const raw = `[offset:-1500]
[00:01.00]Early
[00:05.00]Later`;
    const parsed = parseLyrics(raw);
    expect(parsed.offsetMs).toBe(-1500);
    expect(parsed.lines[0].timeSec).toBe(0);
    expect(parsed.lines[1].timeSec).toBe(3.5);
  });

  it('supports Tamil Unicode lyrics in both LRC and plain text', () => {
    const lrc = '[00:08.00]முன்பே வா என் அன்பே வா';
    const parsed = parseLyrics(lrc);
    expect(parsed.synced).toBe(true);
    expect(parsed.lines[0].text).toBe('முன்பே வா என் அன்பே வா');

    const plain = 'கண்ணே கலைமானே\nகன்னி மயிலெனக் கண்டேன்';
    const plainParsed = parseLyrics(plain);
    expect(plainParsed.synced).toBe(false);
    expect(plainParsed.format).toBe('plain');
    expect(plainParsed.lines.map((l) => l.text)).toEqual([
      'கண்ணே கலைமானே',
      'கன்னி மயிலெனக் கண்டேன்',
    ]);
  });

  it('handles invalid timestamps and empty lyrics gracefully', () => {
    expect(parseLyrics('')).toEqual({ synced: false, enhanced: false, format: 'none', lines: [], offsetMs: 0 });
    expect(parseLyrics(null)).toEqual({ synced: false, enhanced: false, format: 'none', lines: [], offsetMs: 0 });
    const bad = '[00:99.00]Invalid seconds\n[ti:Song Title]\n[00:15.00]Valid line';
    const parsed = parseLyrics(bad);
    expect(parsed.synced).toBe(true);
    expect(parsed.lines).toEqual([{ timeSec: 15, text: 'Valid line' }]);
  });

  it('finds active lyric index via binary search', () => {
    const { lines } = parseLyrics('[00:05.00]A\n[00:12.50]B\n[00:25.00]C');
    expect(findActiveLyricIndex(lines, 0)).toBe(-1);
    expect(findActiveLyricIndex(lines, 5)).toBe(0);
    expect(findActiveLyricIndex(lines, 12.48)).toBe(1);
    expect(findActiveLyricIndex(lines, 20)).toBe(1);
    expect(findActiveLyricIndex(lines, 30)).toBe(2);
    expect(findActiveLyricIndex([{ timeSec: null, text: 'Plain' }], 10)).toBe(-1);
  });

  it('parses enhanced word-level karaoke LRC and finds active word index', () => {
    const raw = '[00:10.00]<00:10.00>Munbe <00:10.60>Vaa <00:11.20>En <00:11.80>Anbe';
    const parsed = parseLyrics(raw);
    expect(parsed.synced).toBe(true);
    expect(parsed.enhanced).toBe(true);
    expect(parsed.format).toBe('enhanced');
    expect(parsed.lines[0].text).toBe('Munbe Vaa En Anbe');
    expect(parsed.lines[0].words).toEqual([
      { timeSec: 10, text: 'Munbe' },
      { timeSec: 10.6, text: 'Vaa' },
      { timeSec: 11.2, text: 'En' },
      { timeSec: 11.8, text: 'Anbe' },
    ]);
    expect(findActiveWordIndex(parsed.lines[0].words, 9.5)).toBe(-1);
    expect(findActiveWordIndex(parsed.lines[0].words, 10.0)).toBe(0);
    expect(findActiveWordIndex(parsed.lines[0].words, 10.75)).toBe(1);
    expect(findActiveWordIndex(parsed.lines[0].words, 12.0)).toBe(3);

    // Line-level LRC must not invent word timings
    const lineOnly = parseLyrics('[00:10.00]Munbe Vaa');
    expect(lineOnly.enhanced).toBe(false);
    expect(lineOnly.lines[0].words).toBeUndefined();
  });
});
