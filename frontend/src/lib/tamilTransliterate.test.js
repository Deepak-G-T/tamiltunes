import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  LYRICS_LANG_KEY,
  detectLyricsScript,
  getSavedLyricsLang,
  saveLyricsLang,
  transliterateLyricsText,
  transliterateTamilToTanglish,
} from './tamilTransliterate';

describe('tamilTransliterate', () => {
  const store = new Map();
  let prevLS;

  beforeEach(() => {
    store.clear();
    prevLS = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevLS });
  });

  it('transliterates common Tamil lyrics accurately with long vowels and compound consonants', () => {
    expect(transliterateTamilToTanglish('தமிழ்')).toBe('thamizh');
    expect(transliterateTamilToTanglish('முன்பே வா')).toBe('munbae vaa');
    expect(transliterateTamilToTanglish('என் அன்பே வா')).toBe('en anbae vaa');
    expect(transliterateTamilToTanglish('பூவே வா')).toBe('poovae vaa');
    expect(transliterateTamilToTanglish('மழை')).toBe('mazhai');
    expect(transliterateTamilToTanglish('நன்றி')).toBe('nandri');
    expect(transliterateTamilToTanglish('காற்றே')).toBe('kaattrae');
  });

  it('handles Grantha conjunct க்ஷ, geminates, and nasals', () => {
    expect(transliterateTamilToTanglish('தங்கம்')).toBe('thangam');
    expect(transliterateTamilToTanglish('அம்மா')).toBe('ammaa');
    expect(transliterateTamilToTanglish('நட்சத்திரம்')).toBe('natchaththiram');
    expect(transliterateTamilToTanglish('லக்ஷ்மி')).toBe('lakshmi');
  });

  it('produces natural colloquial Tanglish for all 6 v1.0.86 polish examples', () => {
    expect(transliterateTamilToTanglish('காதல்')).toBe('kaadhal');
    expect(transliterateTamilToTanglish('புது')).toBe('pudhu');
    expect(transliterateTamilToTanglish('நெஞ்சமே')).toBe('nenjamae');
    expect(transliterateTamilToTanglish('ஏன்டா')).toBe('aendaa');
    expect(transliterateTamilToTanglish('சின்ன')).toBe('chinna');
    expect(transliterateTamilToTanglish('சந்தோஷம்')).toBe('sandhosham');
  });

  it('passes full 27-sample Tamil film lyric transliteration stress corpus', () => {
    const samples = [
      ['தமிழ்', 'thamizh'],
      ['முன்பே வா', 'munbae vaa'],
      ['என் அன்பே வா', 'en anbae vaa'],
      ['பூவே வா', 'poovae vaa'],
      ['மழை', 'mazhai'],
      ['நன்றி', 'nandri'],
      ['காற்றே', 'kaattrae'],
      ['தங்கம்', 'thangam'],
      ['அம்மா', 'ammaa'],
      ['அப்பா', 'appaa'],
      ['காதல்', 'kaadhal'],
      ['வாழ்க்கை', 'vaazhkkai'],
      ['நெஞ்சமே', 'nenjamae'],
      ['வெண்ணிலவே', 'vennilavae'],
      ['கண்ணம்மா', 'kannammaa'],
      ['உயிரே', 'uyirae'],
      ['சின்ன சின்ன ஆசை', 'chinna chinna aasai'],
      ['புது வெள்ளை மழை', 'pudhu vellai mazhai'],
      ['ஓடும் மேகமே', 'oadum maegamae'],
      ['வணக்கம்', 'vanakkam'],
      ['சந்தோஷம்', 'sandhosham'],
      ['அழகியே', 'azhagiyae'],
      ['நட்சத்திரம்', 'natchaththiram'],
      ['லக்ஷ்மி', 'lakshmi'],
      ['ஏன்டா', 'aendaa'],
      ['உன் smile அழகு', 'un smile azhagu'],
      ['100% காதல்!', '100% kaadhal!'],
    ];
    for (const [ta, expected] of samples) {
      expect(transliterateTamilToTanglish(ta), ta).toBe(expected);
    }
  });

  it('preserves mixed Tamil and English text, numbers, and punctuation', () => {
    expect(transliterateTamilToTanglish('உன் love 100% pure!')).toBe('un love 100% pure!');
    expect(transliterateTamilToTanglish('Already English lyrics')).toBe('Already English lyrics');
  });

  it('preserves line breaks, blank verse lines, and repeated chorus without mutating source', () => {
    const original = 'முன்பே வா\nமுன்பே வா\n\nஎன் அன்பே வா';
    const result = transliterateLyricsText(original);
    expect(original).toBe('முன்பே வா\nமுன்பே வா\n\nஎன் அன்பே வா');
    expect(result.split('\n')).toEqual([
      'munbae vaa',
      'munbae vaa',
      '',
      'en anbae vaa',
    ]);
  });

  it('detects tamil, latin, mixed, and unknown scripts', () => {
    expect(detectLyricsScript('முன்பே வா')).toBe('tamil');
    expect(detectLyricsScript('Munbe Vaa')).toBe('latin');
    expect(detectLyricsScript('முன்பே Vaa')).toBe('mixed');
    expect(detectLyricsScript('   ')).toBe('unknown');
  });

  it('persists lyrics language preference and rejects invalid values', () => {
    expect(getSavedLyricsLang()).toBe('tamil');
    saveLyricsLang('tanglish');
    expect(store.get(LYRICS_LANG_KEY)).toBe('tanglish');
    expect(getSavedLyricsLang()).toBe('tanglish');
    saveLyricsLang('english');
    expect(getSavedLyricsLang()).toBe('english');
    saveLyricsLang('klingon');
    expect(getSavedLyricsLang()).toBe('english');
  });
});
