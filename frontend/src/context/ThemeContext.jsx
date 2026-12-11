import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useAudio } from './AudioContext';
import api from '../services/api';
import {
  DEFAULT_DARK_PALETTE,
  createPaletteCache,
  createPaletteRequestTracker,
  extractSwatchesInBrowser,
  generatePaletteFromSwatches,
} from '../lib/themePalette';
import {
  buildMoodPalette,
  detectSongMood,
  scalePaletteIntensity,
} from '../lib/themeMoodEngine';

import {
  DEFAULT_PLAYER_STYLE,
  PLAYER_STYLE_STORAGE_KEY,
  getPreferredPlayerStyle,
  setPreferredPlayerStyle,
} from '../lib/taste';

const REDUCE_EFFECTS_KEY = 'tt_reduce_effects_v1';
const THEME_MODE_KEY = 'tt_theme_mode_v1';
const MANUAL_MOOD_KEY = 'tt_manual_mood_v1';
const THEME_INTENSITY_KEY = 'tt_theme_intensity_v1';
const BG_ANIMATION_KEY = 'tt_bg_animation_v1';

const ThemeContext = createContext({
  palette: DEFAULT_DARK_PALETTE,
  reduceEffects: false,
  setReduceEffects: () => {},
  playerStyle: DEFAULT_PLAYER_STYLE,
  setPlayerStyle: () => {},
  themeMode: 'auto',
  setThemeMode: () => {},
  manualMood: 'romantic',
  setManualMood: () => {},
  themeIntensity: 0.85,
  setThemeIntensity: () => {},
  bgAnimation: true,
  setBgAnimation: () => {},
  activeMood: 'chill',
});

export function detectLowEndDevice() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return true;
  const cores = navigator.hardwareConcurrency;
  if (typeof cores === 'number' && cores > 0 && cores <= 4) return true;
  const mem = navigator.deviceMemory;
  if (typeof mem === 'number' && mem > 0 && mem <= 2) return true;
  return false;
}

function readInitialReduceEffects() {
  try {
    const saved = localStorage.getItem(REDUCE_EFFECTS_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // Ignore storage errors
  }
  return detectLowEndDevice();
}

export function applyPaletteToRoot(root, palette) {
  if (!root || !palette) return;
  root.style.setProperty('--theme-accent', palette.accent);
  root.style.setProperty('--theme-accent-rgb', palette.accentRgb);
  root.style.setProperty('--theme-accent-2', palette.accent2);
  root.style.setProperty('--theme-accent-2-rgb', palette.accent2Rgb);
  root.style.setProperty('--theme-on-accent', palette.onAccent);
  root.style.setProperty('--theme-bg-1', palette.bg1);
  root.style.setProperty('--theme-bg-1-rgb', palette.bg1Rgb);
  root.style.setProperty('--theme-bg-2', palette.bg2);
  root.style.setProperty('--theme-bg-2-rgb', palette.bg2Rgb);
  root.style.setProperty('--theme-glass', palette.glass);
  root.style.setProperty('--theme-border', palette.border);
  root.style.setProperty('--theme-text', palette.text);
  root.style.setProperty('--theme-text-muted', palette.textMuted);
  // Keep --cover-rgb aligned for any shared wash utilities
  root.style.setProperty('--cover-rgb', palette.accentRgb);
}

const sharedCache = createPaletteCache();

async function resolvePaletteForUrl(imageUrl, trackId = '') {
  if (!imageUrl) return null;
  const trackKey = trackId ? `track:${trackId}:${imageUrl}` : '';
  const cached = (trackKey && sharedCache.get(trackKey)) || sharedCache.get(imageUrl);
  if (cached) return cached;

  const swatches = await extractSwatchesInBrowser(imageUrl);
  if (swatches && swatches.length > 0) {
    const palette = generatePaletteFromSwatches(swatches);
    sharedCache.set(imageUrl, palette);
    if (trackKey) sharedCache.set(trackKey, palette);
    return palette;
  }

  // Fallback to backend SSRF-safe palette endpoint when CORS taints the canvas
  try {
    const res = await api.get('/theme/palette', {
      params: { img: imageUrl },
      timeout: 5000,
    });
    const palette = res?.data?.palette;
    if (palette && typeof palette.accent === 'string') {
      sharedCache.set(imageUrl, palette);
      if (trackKey) sharedCache.set(trackKey, palette);
      return palette;
    }
  } catch {
    // Keep previous palette on failure
  }
  return null;
}

function readStored(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

export const ThemeProvider = ({ children }) => {
  const { currentSong, queue, currentIndex } = useAudio();
  const [rawArtworkPalette, setRawArtworkPalette] = useState(null);
  const [reduceEffects, setReduceEffectsState] = useState(readInitialReduceEffects);
  const [playerStyle, setPlayerStyleState] = useState(() => getPreferredPlayerStyle());
  const [themeMode, setThemeModeState] = useState(() => {
    const saved = readStored(THEME_MODE_KEY, 'auto');
    return saved === 'artwork' || saved === 'manual' ? saved : 'auto';
  });
  const [manualMood, setManualMoodState] = useState(() => readStored(MANUAL_MOOD_KEY, 'romantic'));
  const [themeIntensity, setThemeIntensityState] = useState(() => {
    const n = Number(readStored(THEME_INTENSITY_KEY, '0.85'));
    return Number.isFinite(n) ? Math.min(1, Math.max(0.4, n)) : 0.85;
  });
  const [bgAnimation, setBgAnimationState] = useState(() => readStored(BG_ANIMATION_KEY, '1') !== '0');
  const trackerRef = useRef(createPaletteRequestTracker());

  const setThemeMode = useCallback((mode) => {
    const next = mode === 'artwork' || mode === 'manual' ? mode : 'auto';
    setThemeModeState(next);
    try { localStorage.setItem(THEME_MODE_KEY, next); } catch { /* ignore */ }
  }, []);

  const setManualMood = useCallback((moodId) => {
    setManualMoodState(moodId);
    setThemeModeState('manual');
    try {
      localStorage.setItem(MANUAL_MOOD_KEY, moodId);
      localStorage.setItem(THEME_MODE_KEY, 'manual');
    } catch { /* ignore */ }
  }, []);

  const setThemeIntensity = useCallback((val) => {
    const clamped = Math.min(1, Math.max(0.4, Number(val) || 0.85));
    setThemeIntensityState(clamped);
    try { localStorage.setItem(THEME_INTENSITY_KEY, String(clamped)); } catch { /* ignore */ }
  }, []);

  const setBgAnimation = useCallback((val) => {
    const next = Boolean(val);
    setBgAnimationState(next);
    try { localStorage.setItem(BG_ANIMATION_KEY, next ? '1' : '0'); } catch { /* ignore */ }
  }, []);

  const setPlayerStyle = useCallback((nextStyle) => {
    const clean = setPreferredPlayerStyle(nextStyle);
    setPlayerStyleState(clean);
  }, []);

  // If signed-in user has a saved playerStyle from /me/taste and hasn't overridden locally, apply it
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    try {
      if (localStorage.getItem(PLAYER_STYLE_STORAGE_KEY) !== null) return undefined;
    } catch {
      return undefined;
    }
    let active = true;
    const token = (() => {
      try { return localStorage.getItem('tamiltunes_token'); } catch { return null; }
    })();
    if (!token) return undefined;
    api.get('/me/taste')
      .then((res) => {
        if (!active) return;
        const serverStyle = res?.data?.taste?.playerStyle;
        if (serverStyle === 'artwork' || serverStyle === 'vinyl' || serverStyle === 'cassette' || serverStyle === 'classic') {
          setPlayerStyleState(serverStyle);
          setPreferredPlayerStyle(serverStyle);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const setReduceEffects = useCallback((nextVal) => {
    const val = Boolean(nextVal);
    setReduceEffectsState(val);
    try {
      localStorage.setItem(REDUCE_EFFECTS_KEY, val ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Auto-enable reduce effects if battery saver / very low battery is detected and user hasn't overridden
  useEffect(() => {
    let active = true;
    try {
      if (localStorage.getItem(REDUCE_EFFECTS_KEY) !== null) return undefined;
    } catch {
      // Ignore
    }
    if (typeof navigator !== 'undefined' && typeof navigator.getBattery === 'function') {
      navigator
        .getBattery()
        .then((bat) => {
          if (!active || !bat) return;
          if (!bat.charging && typeof bat.level === 'number' && bat.level <= 0.2) {
            setReduceEffectsState(true);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  const activeMood = useMemo(() => {
    if (themeMode === 'manual') return manualMood;
    return detectSongMood(currentSong, rawArtworkPalette);
  }, [themeMode, manualMood, currentSong, rawArtworkPalette]);

  const palette = useMemo(() => {
    if (themeMode === 'manual') {
      return buildMoodPalette(manualMood, themeIntensity);
    }
    if (rawArtworkPalette) {
      return scalePaletteIntensity(rawArtworkPalette, themeIntensity);
    }
    if (currentSong && themeMode === 'auto') {
      return buildMoodPalette(detectSongMood(currentSong), themeIntensity);
    }
    return DEFAULT_DARK_PALETTE;
  }, [themeMode, manualMood, themeIntensity, rawArtworkPalette, currentSong]);

  // Apply CSS variables to :root in one place
  useEffect(() => {
    if (typeof document === 'undefined') return;
    applyPaletteToRoot(document.documentElement, palette);
  }, [palette]);

  // Sync data-reduce-effects attribute on :root
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (reduceEffects) {
      document.documentElement.setAttribute('data-reduce-effects', 'true');
    } else {
      document.documentElement.removeAttribute('data-reduce-effects');
    }
  }, [reduceEffects]);

  // Extract palette for currentSong with race protection & track-ID cache; keep previous palette until ready
  const imageUrl = currentSong?.image || '';
  const trackId = currentSong?.id || '';
  useEffect(() => {
    if (!imageUrl) return;
    const reqId = trackerRef.current.next();
    const trackKey = trackId ? `track:${trackId}:${imageUrl}` : '';
    const cached = (trackKey && sharedCache.get(trackKey)) || sharedCache.get(imageUrl);
    if (cached) {
      setRawArtworkPalette(cached);
      return;
    }

    resolvePaletteForUrl(imageUrl, trackId).then((nextPalette) => {
      if (!trackerRef.current.isCurrent(reqId)) return;
      if (nextPalette) {
        setRawArtworkPalette(nextPalette);
      }
    });
  }, [imageUrl, trackId]);

  // Prefetch next song's palette in the background for instant transitions
  const nextSong = queue?.[currentIndex + 1];
  const nextSongImage = nextSong?.image || '';
  const nextSongId = nextSong?.id || '';
  useEffect(() => {
    if (!nextSongImage || sharedCache.get(nextSongImage)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        resolvePaletteForUrl(nextSongImage, nextSongId).catch(() => {});
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nextSongImage, nextSongId]);

  const value = useMemo(
    () => ({
      palette,
      reduceEffects,
      setReduceEffects,
      playerStyle,
      setPlayerStyle,
      themeMode,
      setThemeMode,
      manualMood,
      setManualMood,
      themeIntensity,
      setThemeIntensity,
      bgAnimation,
      setBgAnimation,
      activeMood,
    }),
    [
      palette,
      reduceEffects,
      setReduceEffects,
      playerStyle,
      setPlayerStyle,
      themeMode,
      setThemeMode,
      manualMood,
      setManualMood,
      themeIntensity,
      setThemeIntensity,
      bgAnimation,
      setBgAnimation,
      activeMood,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
