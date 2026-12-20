import { describe, it, expect, beforeEach } from 'vitest';
import {
  STREAM_QUALITY_KEY,
  DATA_SAVER_KEY,
  getStoredStreamQuality,
  setStoredStreamQuality,
  getStoredDataSaver,
  setStoredDataSaver,
  isCellularConnection,
  effectiveStreamQuality,
  shouldSkipPreload,
  isRequestedQualityAvailable,
  selectCandidateUrls,
} from './streamQuality';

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
  return store;
}

const TIERED_SONG = {
  id: 'saavn_t1',
  streamUrl: 'https://aac.saavncdn.com/111/test_320.mp4',
  streamVariants: {
    low: 'https://aac.saavncdn.com/111/test_96.mp4',
    normal: 'https://aac.saavncdn.com/111/test_160.mp4',
    high: 'https://aac.saavncdn.com/111/test_320.mp4',
  },
};

const NO_320_SONG = {
  id: 'saavn_t2',
  streamUrl: 'https://aac.saavncdn.com/222/test_160.mp4',
  streamVariants: {
    low: 'https://aac.saavncdn.com/222/test_96.mp4',
    normal: 'https://aac.saavncdn.com/222/test_160.mp4',
    high: null,
  },
};

describe('streamQuality & Data Saver', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('defaults Data Saver ON and Stream Quality to high, and persists updates', () => {
    expect(getStoredDataSaver()).toBe(true);
    expect(getStoredStreamQuality()).toBe('high');

    setStoredStreamQuality('normal');
    setStoredDataSaver(false);
    expect(globalThis.window.localStorage.getItem(STREAM_QUALITY_KEY)).toBe('normal');
    expect(globalThis.window.localStorage.getItem(DATA_SAVER_KEY)).toBe('false');
    expect(getStoredStreamQuality()).toBe('normal');
    expect(getStoredDataSaver()).toBe(false);
  });

  it('detects cellular only when explicitly reported and never assumes unsupported browsers are cellular', () => {
    expect(isCellularConnection('cellular')).toBe(true);
    expect(isCellularConnection('wifi')).toBe(false);
    expect(isCellularConnection(undefined)).toBe(false);
    expect(isCellularConnection(null)).toBe(false);

    expect(effectiveStreamQuality({ quality: 'high', dataSaver: true, connectionType: 'cellular' })).toBe('low');
    expect(effectiveStreamQuality({ quality: 'high', dataSaver: true, connectionType: 'wifi' })).toBe('high');
    expect(effectiveStreamQuality({ quality: 'normal', dataSaver: true, connectionType: undefined })).toBe('normal');
    expect(effectiveStreamQuality({ quality: 'high', dataSaver: false, connectionType: 'cellular' })).toBe('high');
  });

  it('skips next-track preloading only when Data Saver is ON and connection is cellular', () => {
    expect(shouldSkipPreload({ dataSaver: true, connectionType: 'cellular' })).toBe(true);
    expect(shouldSkipPreload({ dataSaver: false, connectionType: 'cellular' })).toBe(false);
    expect(shouldSkipPreload({ dataSaver: true, connectionType: 'wifi' })).toBe(false);
    expect(shouldSkipPreload({ dataSaver: true, connectionType: undefined })).toBe(false);
  });

  it('orders Low, Normal, High candidate URLs with graceful fallbacks', () => {
    expect(selectCandidateUrls(TIERED_SONG, { quality: 'low', dataSaver: false }).slice(0, 3)).toEqual([
      'https://aac.saavncdn.com/111/test_96.mp4',
      'https://aac.saavncdn.com/111/test_160.mp4',
      'https://aac.saavncdn.com/111/test_320.mp4',
    ]);
    expect(selectCandidateUrls(TIERED_SONG, { quality: 'normal', dataSaver: false }).slice(0, 3)).toEqual([
      'https://aac.saavncdn.com/111/test_160.mp4',
      'https://aac.saavncdn.com/111/test_320.mp4',
      'https://aac.saavncdn.com/111/test_96.mp4',
    ]);
    expect(selectCandidateUrls(TIERED_SONG, { quality: 'high', dataSaver: false }).slice(0, 3)).toEqual([
      'https://aac.saavncdn.com/111/test_320.mp4',
      'https://aac.saavncdn.com/111/test_160.mp4',
      'https://aac.saavncdn.com/111/test_96.mp4',
    ]);
  });

  it('handles missing 320kbps variant gracefully without requesting unavailable _320.mp4', () => {
    expect(isRequestedQualityAvailable(NO_320_SONG, 'high')).toBe(false);
    expect(isRequestedQualityAvailable(NO_320_SONG, 'normal')).toBe(true);
    const urls = selectCandidateUrls(NO_320_SONG, { quality: 'high', dataSaver: false });
    expect(urls.some((u) => u.includes('_320.mp4'))).toBe(false);
    expect(urls[0]).toBe('https://aac.saavncdn.com/222/test_160.mp4');
  });
});
