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
  DEFAULT_PLAYER_STYLE,
  PLAYER_STYLE_STORAGE_KEY,
  getPreferredPlayerStyle,
  setPreferredPlayerStyle,
} from '../lib/taste';

const REDUCE_EFFECTS_KEY = 'tt_reduce_effects_v1';

const ThemeContext = createContext({
  palette: DEFAULT_DARK_PALETTE,
  reduceEffects: false,
  setReduceEffects: () => {},
  playerStyle: DEFAULT_PLAYER_STYLE,
  setPlayerStyle: () => {},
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

async function resolvePaletteForUrl(imageUrl) {
  if (!imageUrl) return null;
  const cached = sharedCache.get(imageUrl);
  if (cached) return cached;

  const swatches = await extractSwatchesInBrowser(imageUrl);
  if (swatches && swatches.length > 0) {
    const palette = generatePaletteFromSwatches(swatches);
    sharedCache.set(imageUrl, palette);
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
      return palette;
    }
  } catch {
    // Keep previous palette on failure
  }
  return null;
}

export const ThemeProvider = ({ children }) => {
  const { currentSong, queue, currentIndex } = useAudio();
  const [palette, setPalette] = useState(DEFAULT_DARK_PALETTE);
  const [reduceEffects, setReduceEffectsState] = useState(readInitialReduceEffects);
  const [playerStyle, setPlayerStyleState] = useState(() => getPreferredPlayerStyle());
  const trackerRef = useRef(createPaletteRequestTracker());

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

  // Extract palette for currentSong with race protection; keep previous palette until ready
  const imageUrl = currentSong?.image || '';
  useEffect(() => {
    if (!imageUrl) return;
    const reqId = trackerRef.current.next();

    const cached = sharedCache.get(imageUrl);
    if (cached) {
      setPalette(cached);
      return;
    }

    resolvePaletteForUrl(imageUrl).then((nextPalette) => {
      if (!trackerRef.current.isCurrent(reqId)) return;
      if (nextPalette) {
        setPalette(nextPalette);
      }
    });
  }, [imageUrl]);

  // Prefetch next song's palette in the background for instant transitions
  const nextSongImage = queue?.[currentIndex + 1]?.image || '';
  useEffect(() => {
    if (!nextSongImage || sharedCache.get(nextSongImage)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        resolvePaletteForUrl(nextSongImage).catch(() => {});
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nextSongImage]);

  const value = useMemo(
    () => ({ palette, reduceEffects, setReduceEffects, playerStyle, setPlayerStyle }),
    [palette, reduceEffects, setReduceEffects, playerStyle, setPlayerStyle]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
