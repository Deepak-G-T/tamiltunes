import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ListMusic, FileText, Sparkles, Play, Plus, Loader2, Music2, RotateCcw, ArrowDownCircle,
} from 'lucide-react';
import api from '../../services/api';
import { fetchRelated } from '../../lib/radioApi';
import { parseLyrics, findActiveLyricIndex, findActiveWordIndex } from '../../lib/lrcParser';
import {
  LYRICS_LANG_OPTIONS,
  detectLyricsScript,
  getSavedLyricsLang,
  saveLyricsLang,
  transliterateTamilToTanglish,
} from '../../lib/tamilTransliterate';
import { formatTimestamp } from '../../lib/format';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import { haptic } from '../../lib/haptics';
import { MUSIC_COVER_FALLBACK } from '../../lib/coverFallback';
import { usePlaybackTime } from '../../context/AudioContext';

const LazyQueueContent = lazy(() => import('./queue/QueueContent'));

const QueueFallback = () => (
  <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-400" role="status">
    <Loader2 className="w-4 h-4 animate-spin text-[#e11d48]" aria-hidden="true" />
    <span>Loading queue...</span>
  </div>
);

const TAMIL_FONT_FAMILY = "'Noto Sans Tamil', 'Nirmala UI', 'Latha', system-ui, sans-serif";

// Bounded client-side session caches to avoid duplicate lyrics/related requests for the same track
export const LYRICS_CACHE_MAX = 100;
const lyricsClientCache = new Map();
const lyricsInFlight = new Map();
const relatedClientCache = new Map();

function setBoundedCache(map, key, value, max = LYRICS_CACHE_MAX) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > max) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
}

export const resetNowPlayingCachesForTests = () => {
  lyricsClientCache.clear();
  lyricsInFlight.clear();
  relatedClientCache.clear();
};

const TABS = [
  { id: 'up-next', label: 'Up Next', Icon: ListMusic },
  { id: 'lyrics', label: 'Lyrics', Icon: FileText },
  { id: 'related', label: 'Related', Icon: Sparkles },
];

export const NowPlayingTabBar = ({ activeTab, onSelectTab }) => {
  const handleKeyDown = (e, idx) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectTab(TABS[(idx + 1) % TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectTab(TABS[(idx - 1 + TABS.length) % TABS.length].id);
    }
  };

  return (
    <div
      role="tablist"
      aria-label="Now Playing sections"
      data-testid="np-tablist"
      className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-black/50 border border-white/10"
    >
      {TABS.map(({ id, label, Icon }, idx) => {
        const selected = activeTab === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={`np-tab-${id}`}
            aria-selected={selected}
            aria-controls={`np-panel-${id}`}
            data-testid={`np-tab-${id}`}
            onClick={() => {
              haptic(8);
              onSelectTab(selected ? 'player' : id);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            style={
              selected
                ? { backgroundColor: '#e11d48', color: '#ffffff' }
                : { color: 'var(--theme-text-muted)' }
            }
            className={`min-h-9 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-200 ${
              selected ? 'shadow-sm' : 'hover:text-white hover:bg-white/10'
            }`}
          >
            <Icon className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
};

const LyricsSkeleton = () => (
  <div data-testid="lyrics-skeleton" className="space-y-5 py-6 px-2 animate-pulse" aria-busy="true" aria-label="Loading lyrics">
    {[72, 88, 60, 82, 54, 78, 64, 70].map((pct, i) => (
      <div
        key={i}
        className="h-5 rounded-lg bg-white/10"
        style={{ width: `${pct}%` }}
      />
    ))}
  </div>
);

const NowPlayingTabsInner = ({
  activeTab,
  onSelectTab,
  currentSong,
  currentTime = 0,
  onSeek,
  onPlaySong,
  onAddToQueue,
  queueComponent: QueueComp = LazyQueueContent,
}) => {
  const songId = currentSong?.id || '';
  const [lyricsState, setLyricsState] = useState({ status: 'idle', raw: null, translation: null, source: null, enhanced: false });
  const [retryToken, setRetryToken] = useState(0);
  const [relatedState, setRelatedState] = useState({ status: 'idle', items: [] });
  const [autoScrollPaused, setAutoScrollPaused] = useState(false);
  const [lyricsLang, setLyricsLang] = useState(() => getSavedLyricsLang());

  const lyricsScrollRef = useRef(null);
  const activeLineRef = useRef(null);
  const lastScrolledIdxRef = useRef(-1);
  const programmaticScrollRef = useRef(false);
  const pauseTimerRef = useRef(null);
  const scrollTimerRef = useRef(null);
  const lyricsSeqRef = useRef(0);
  const relatedSeqRef = useRef(0);

  const handleSelectLyricsLang = useCallback((lang) => {
    haptic(6);
    setLyricsLang(lang);
    saveLyricsLang(lang);
    lastScrolledIdxRef.current = -1;
    setAutoScrollPaused(false);
  }, []);

  // Reset scroll tracking on track change
  useEffect(() => {
    lastScrolledIdxRef.current = -1;
    setAutoScrollPaused(false);
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  }, [songId]);

  useEffect(() => () => {
    if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
  }, []);

  // Load lyrics for current track when Lyrics tab is opened
  useEffect(() => {
    if (!songId) {
      setLyricsState({ status: 'unavailable', raw: null, source: null, enhanced: false });
      return undefined;
    }

    if (typeof currentSong?.lyrics === 'string' && currentSong.lyrics.trim()) {
      setLyricsState({ status: 'ready', raw: currentSong.lyrics, source: currentSong.provider || 'catalog', enhanced: false });
      return undefined;
    }

    if (activeTab !== 'lyrics') return undefined;

    if (retryToken === 0 && lyricsClientCache.has(songId)) {
      setLyricsState(lyricsClientCache.get(songId));
      return undefined;
    }

    const seq = ++lyricsSeqRef.current;
    const controller = new AbortController();
    setLyricsState({ status: 'loading', raw: null, translation: null, source: null, enhanced: false });

    const params = {};
    if (currentSong?.title) params.title = currentSong.title;
    if (currentSong?.artist || currentSong?.singers) params.artist = currentSong.artist || currentSong.singers;
    if (currentSong?.album || currentSong?.movie) params.album = currentSong.album || currentSong.movie;
    if (currentSong?.duration && Number.isFinite(Number(currentSong.duration))) {
      params.duration = Math.round(Number(currentSong.duration));
    }

    let reqPromise = retryToken === 0 ? lyricsInFlight.get(songId) : null;
    if (!reqPromise) {
      reqPromise = api
        .get(`/music/lyrics/${encodeURIComponent(songId)}`, { params, signal: controller.signal })
        .then(({ data }) => {
          if (data?.available && data?.lyrics) {
            const ready = {
              status: 'ready',
              raw: data.lyrics,
              translation: typeof data.translation === 'string' && data.translation.trim() ? data.translation : null,
              source: data.source || 'verified-provider',
              enhanced: Boolean(data.enhanced),
            };
            setBoundedCache(lyricsClientCache, songId, ready);
            return ready;
          }
          if (data?.transientError) {
            return { status: 'error', raw: null, translation: null, source: null, enhanced: false };
          }
          const unavailable = { status: 'unavailable', raw: null, translation: null, source: 'unavailable', enhanced: false };
          setBoundedCache(lyricsClientCache, songId, unavailable);
          return unavailable;
        })
        .finally(() => {
          lyricsInFlight.delete(songId);
        });
      lyricsInFlight.set(songId, reqPromise);
    }

    reqPromise
      .then((nextState) => {
        if (seq !== lyricsSeqRef.current) return;
        setLyricsState(nextState);
      })
      .catch((err) => {
        if (seq !== lyricsSeqRef.current || err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
        setLyricsState({ status: 'error', raw: null, source: null, enhanced: false });
      });

    return () => {
      controller.abort();
    };
  }, [songId, currentSong?.lyrics, currentSong?.provider, currentSong?.title, currentSong?.artist, currentSong?.singers, currentSong?.album, currentSong?.movie, currentSong?.duration, activeTab, retryToken]);

  const handleRetryLyrics = useCallback(() => {
    if (!songId) return;
    haptic(8);
    lyricsClientCache.delete(songId);
    lyricsInFlight.delete(songId);
    setRetryToken((n) => n + 1);
  }, [songId]);

  // Load related Tamil tracks when Related tab is opened
  useEffect(() => {
    if (!songId || activeTab !== 'related') return undefined;

    if (relatedClientCache.has(songId)) {
      setRelatedState({ status: 'ready', items: relatedClientCache.get(songId) });
      return undefined;
    }

    const seq = ++relatedSeqRef.current;
    let cancelled = false;
    setRelatedState({ status: 'loading', items: [] });

    fetchRelated({ seedId: songId, exclude: [songId], limit: 20 })
      .then((items) => {
        if (cancelled || seq !== relatedSeqRef.current) return;
        const filtered = (Array.isArray(items) ? items : []).filter((it) => it?.id && it.id !== songId);
        relatedClientCache.set(songId, filtered);
        setRelatedState({ status: 'ready', items: filtered });
      })
      .catch(() => {
        if (cancelled || seq !== relatedSeqRef.current) return;
        setRelatedState({ status: 'error', items: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [songId, activeTab]);

  const inlineLyrics = typeof currentSong?.lyrics === 'string' && currentSong.lyrics.trim() ? currentSong.lyrics : null;
  const effectiveLyricsState = inlineLyrics
    ? { status: 'ready', raw: inlineLyrics, source: currentSong?.provider || 'catalog', enhanced: false }
    : lyricsState;

  const parsedLyrics = useMemo(() => parseLyrics(effectiveLyricsState.raw), [effectiveLyricsState.raw]);
  const lyricsScript = useMemo(() => detectLyricsScript(effectiveLyricsState.raw), [effectiveLyricsState.raw]);
  const verifiedTranslation = useMemo(() => {
    const t = currentSong?.translation || effectiveLyricsState.translation || null;
    return typeof t === 'string' && t.trim() ? parseLyrics(t) : null;
  }, [currentSong?.translation, effectiveLyricsState.translation]);
  const displayLyrics = useMemo(() => {
    if (lyricsLang === 'english') {
      return verifiedTranslation || { synced: false, enhanced: false, lines: [] };
    }
    if (lyricsLang === 'tanglish' && (lyricsScript === 'tamil' || lyricsScript === 'mixed')) {
      return {
        ...parsedLyrics,
        lines: parsedLyrics.lines.map((line) => ({
          ...line,
          text: transliterateTamilToTanglish(line.text),
          ...(Array.isArray(line.words)
            ? { words: line.words.map((w) => ({ ...w, text: transliterateTamilToTanglish(w.text) })) }
            : {}),
        })),
      };
    }
    return parsedLyrics;
  }, [lyricsLang, lyricsScript, parsedLyrics, verifiedTranslation]);
  const activeLyricIndex = useMemo(
    () => (displayLyrics.synced ? findActiveLyricIndex(displayLyrics.lines, currentTime) : -1),
    [displayLyrics, currentTime]
  );

  const scrollToActiveLine = useCallback((behavior = 'smooth') => {
    if (!activeLineRef.current || typeof activeLineRef.current.scrollIntoView !== 'function') return;
    programmaticScrollRef.current = true;
    activeLineRef.current.scrollIntoView({ block: 'center', behavior });
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      programmaticScrollRef.current = false;
      scrollTimerRef.current = null;
    }, 450);
  }, []);

  // Auto-scroll only when active synced line changes and user hasn't manually scrolled
  useEffect(() => {
    if (activeTab !== 'lyrics' || activeLyricIndex < 0 || autoScrollPaused) return;
    if (lastScrolledIdxRef.current === activeLyricIndex) return;
    lastScrolledIdxRef.current = activeLyricIndex;
    scrollToActiveLine('smooth');
  }, [activeTab, activeLyricIndex, autoScrollPaused, lyricsLang, scrollToActiveLine]);

  const handleManualScroll = useCallback(() => {
    if (!displayLyrics.synced || programmaticScrollRef.current) return;
    setAutoScrollPaused(true);
    if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
  }, [displayLyrics.synced]);

  const handleResumeAutoScroll = useCallback(() => {
    haptic(6);
    setAutoScrollPaused(false);
    scrollToActiveLine('smooth');
  }, [scrollToActiveLine]);

  if (activeTab !== 'up-next' && activeTab !== 'lyrics' && activeTab !== 'related') {
    return null;
  }

  const syncLabel = lyricsLang === 'english' && !verifiedTranslation
    ? 'Translation Unavailable'
    : displayLyrics.enhanced
      ? 'Karaoke Word Sync'
      : displayLyrics.synced
        ? 'Synchronized Lyrics · Tap a line to seek'
        : 'Plain Lyrics · Not time-synced';

  return (
    <div
      data-testid="np-tab-overlay"
      style={{ backgroundColor: 'rgb(var(--theme-bg-2-rgb) / 0.96)' }}
      className="fixed inset-x-0 bottom-0 top-[calc(4.75rem+var(--safe-top))] z-20 backdrop-blur-xl flex flex-col transition-opacity duration-200"
    >
      <div className="w-full max-w-2xl mx-auto px-4 pt-2 pb-2 flex-shrink-0">
        <NowPlayingTabBar activeTab={activeTab} onSelectTab={onSelectTab} />
      </div>

      <div className="relative flex-1 min-h-0 w-full max-w-2xl mx-auto overflow-hidden">
        {activeTab === 'up-next' && (
          <div
            role="tabpanel"
            id="np-panel-up-next"
            aria-labelledby="np-tab-up-next"
            data-testid="fs-queue"
            className="h-full"
          >
            {QueueComp === LazyQueueContent ? (
              <Suspense fallback={<QueueFallback />}>
                <QueueComp embedded />
              </Suspense>
            ) : (
              <QueueComp embedded />
            )}
          </div>
        )}

        {activeTab === 'lyrics' && (
          <div
            ref={lyricsScrollRef}
            onWheel={handleManualScroll}
            onTouchMove={handleManualScroll}
            role="tabpanel"
            id="np-panel-lyrics"
            aria-labelledby="np-tab-lyrics"
            data-testid="np-panel-lyrics"
            style={{ fontFamily: TAMIL_FONT_FAMILY }}
            className="h-full overflow-y-auto px-5 py-4 scroll-smooth"
          >
            {effectiveLyricsState.status === 'loading' && <LyricsSkeleton />}

            {effectiveLyricsState.status === 'ready' && parsedLyrics.lines.length > 0 && (
              <div className="space-y-2 pb-[calc(6rem+var(--safe-bottom))]">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-2 border-b border-white/10">
                  <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-zinc-400">
                    <span className="inline-flex items-center gap-1.5">
                      {displayLyrics.synced && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#e11d48]" aria-hidden="true" />
                      )}
                      <span>{syncLabel}</span>
                    </span>
                    {effectiveLyricsState.source && (
                      <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] text-zinc-300">
                        {effectiveLyricsState.source}
                      </span>
                    )}
                  </div>
                  <div
                    role="group"
                    aria-label="Lyrics language"
                    data-testid="lyrics-lang-switcher"
                    className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-white/5 border border-white/10"
                  >
                    {LYRICS_LANG_OPTIONS.map(({ id, label }) => {
                      const active = lyricsLang === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handleSelectLyricsLang(id)}
                          aria-pressed={active}
                          data-testid={`lyrics-lang-${id}`}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-[#e11d48] text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {lyricsLang === 'tanglish' && (lyricsScript === 'tamil' || lyricsScript === 'mixed') && (
                  <p className="text-[11px] text-zinc-400 pb-1" data-testid="lyrics-tanglish-note">
                    Tanglish transliteration generated from verified Tamil script.
                  </p>
                )}

                {lyricsLang === 'tamil' && lyricsScript === 'latin' && (
                  <p className="text-[11px] text-zinc-400 pb-1" data-testid="lyrics-latin-note">
                    Original lyrics from provider are already in Latin script.
                  </p>
                )}

                {lyricsLang === 'english' && !verifiedTranslation && (
                  <div
                    data-testid="lyrics-translation-unavailable"
                    className="rounded-xl bg-white/5 border border-white/10 px-4 py-6 text-center space-y-2"
                  >
                    <p className="text-sm font-semibold text-white">English translation unavailable</p>
                    <p className="text-xs text-zinc-400">
                      No verified English translation is available for this song yet. Switch to Tamil or Tanglish to view the original lyrics.
                    </p>
                  </div>
                )}

                {displayLyrics.lines.map((line, idx) => {
                  const isActive = displayLyrics.synced && idx === activeLyricIndex;
                  const distance = displayLyrics.synced && activeLyricIndex >= 0 ? Math.abs(idx - activeLyricIndex) : 0;
                  const hasWords = isActive && displayLyrics.enhanced && Array.isArray(line.words) && line.words.length > 0;
                  const activeWordIdx = hasWords ? findActiveWordIndex(line.words, currentTime) : -1;

                  if (displayLyrics.synced && typeof line.timeSec === 'number') {
                    const inactiveTone =
                      distance === 1
                        ? 'text-zinc-300/80 hover:text-white'
                        : distance === 2
                          ? 'text-zinc-400/65 hover:text-zinc-200'
                          : 'text-zinc-500/60 hover:text-zinc-300';
                    return (
                      <button
                        key={`${line.timeSec}-${idx}`}
                        ref={isActive ? activeLineRef : undefined}
                        type="button"
                        onClick={() => {
                          haptic(6);
                          setAutoScrollPaused(false);
                          onSeek?.(line.timeSec);
                        }}
                        data-testid={`lyric-line-${idx}`}
                        data-active={isActive ? 'true' : 'false'}
                        dir="auto"
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl transition-all duration-300 border-l-2 ${
                          isActive
                            ? 'bg-[#e11d48]/14 border-[#e11d48] text-white font-bold text-xl sm:text-2xl leading-snug shadow-[0_0_24px_rgba(225,29,72,0.12)]'
                            : `border-transparent hover:bg-white/5 text-lg sm:text-xl leading-relaxed ${inactiveTone}`
                        }`}
                      >
                        {hasWords ? (
                          <span className="inline-flex flex-wrap gap-x-1.5">
                            {line.words.map((w, wi) => {
                              const wordLit = wi <= activeWordIdx;
                              const isCurrentWord = wi === activeWordIdx;
                              return (
                                <span
                                  key={`${w.timeSec}-${wi}`}
                                  data-testid={`lyric-word-${idx}-${wi}`}
                                  data-word-active={isCurrentWord ? 'true' : 'false'}
                                  className={`transition-colors duration-150 ${
                                    isCurrentWord
                                      ? 'text-[#fb7185]'
                                      : wordLit
                                        ? 'text-white'
                                        : 'text-zinc-400/65'
                                  }`}
                                >
                                  {w.text}
                                </span>
                              );
                            })}
                          </span>
                        ) : (
                          line.text
                        )}
                      </button>
                    );
                  }

                  return (
                    <p
                      key={`plain-${idx}`}
                      dir="auto"
                      data-testid={`lyric-line-${idx}`}
                      className="px-2 py-1.5 text-lg sm:text-xl text-zinc-200 leading-relaxed"
                    >
                      {line.text}
                    </p>
                  );
                })}
              </div>
            )}

            {effectiveLyricsState.status === 'error' && (
              <div
                data-testid="lyrics-error"
                className="flex flex-col items-center justify-center text-center py-16 px-4 space-y-3"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#e11d48]/10 border border-[#e11d48]/30 flex items-center justify-center">
                  <Music2 className="w-7 h-7 text-[#e11d48]" aria-hidden="true" />
                </div>
                <p className="text-base font-semibold text-white">Couldn&apos;t load lyrics</p>
                <p className="text-xs text-zinc-400 max-w-xs">
                  The lyrics provider timed out or is temporarily unavailable. Playback is unaffected.
                </p>
                <button
                  type="button"
                  onClick={handleRetryLyrics}
                  data-testid="lyrics-retry-btn"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#e11d48] hover:bg-[#f43f5e] text-white text-xs font-semibold transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {(effectiveLyricsState.status === 'unavailable' ||
              (effectiveLyricsState.status === 'ready' && parsedLyrics.lines.length === 0)) && (
              <div
                data-testid="lyrics-unavailable"
                className="flex flex-col items-center justify-center text-center py-16 px-4 space-y-3"
              >
                <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
                  <Music2 className="w-7 h-7 text-[#e11d48]" aria-hidden="true" />
                </div>
                <p className="text-base font-semibold text-white">Lyrics Unavailable</p>
                <p className="text-xs text-zinc-400 max-w-xs">
                  Verified lyrics are not available for this track yet. Enjoy the music uninterrupted.
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'lyrics' && displayLyrics.synced && autoScrollPaused && (
          <div className="absolute bottom-[calc(1rem+var(--safe-bottom))] left-1/2 -translate-x-1/2 z-30">
            <button
              type="button"
              onClick={handleResumeAutoScroll}
              data-testid="resume-auto-scroll"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#e11d48] hover:bg-[#f43f5e] text-white text-xs font-semibold shadow-xl transition-transform active:scale-95"
            >
              <ArrowDownCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Resume sync</span>
            </button>
          </div>
        )}

        {activeTab === 'related' && (
          <div
            role="tabpanel"
            id="np-panel-related"
            aria-labelledby="np-tab-related"
            data-testid="np-panel-related"
            className="h-full overflow-y-auto px-4 py-3 space-y-2 pb-[calc(4rem+var(--safe-bottom))]"
          >
            {relatedState.status === 'loading' && (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#e11d48]" />
                <span>Finding similar Tamil songs...</span>
              </div>
            )}

            {relatedState.status === 'error' && (
              <p className="text-sm text-zinc-400 text-center py-12">
                Could not load related tracks right now.
              </p>
            )}

            {relatedState.status === 'ready' && relatedState.items.length === 0 && (
              <p className="text-sm text-zinc-400 text-center py-12">
                No additional related Tamil tracks found for this song.
              </p>
            )}

            {relatedState.items.map((track) => {
              const meta = normalizeSongMetadata(track);
              return (
                <div
                  key={track.id}
                  data-testid={`related-track-${track.id}`}
                  className="flex items-center gap-3 p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      onPlaySong?.(track);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    aria-label={`Play ${meta.title}`}
                  >
                    <img
                      src={meta.image || MUSIC_COVER_FALLBACK}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = MUSIC_COVER_FALLBACK;
                      }}
                      className="w-11 h-11 rounded-lg object-cover bg-surface-3 flex-shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">{meta.title}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {meta.artist}
                        {track.duration ? ` · ${formatTimestamp(track.duration)}` : ''}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(8);
                      onPlaySong?.(track);
                    }}
                    aria-label={`Play ${meta.title}`}
                    className="w-11 h-11 rounded-full bg-white/10 hover:bg-[#e11d48] text-white inline-flex items-center justify-center transition-colors flex-shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(8);
                      onAddToQueue?.(track);
                    }}
                    aria-label={`Add ${meta.title} to queue`}
                    className="w-11 h-11 rounded-full bg-white/5 hover:bg-white/15 text-zinc-200 inline-flex items-center justify-center transition-colors flex-shrink-0"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const NowPlayingTabsClocked = (props) => {
  const { currentTime } = usePlaybackTime();
  return <NowPlayingTabsInner {...props} currentTime={currentTime} />;
};

const NowPlayingTabs = (props) => {
  if (props.activeTab === 'lyrics' && typeof props.currentTime !== 'number') {
    return <NowPlayingTabsClocked {...props} />;
  }
  return <NowPlayingTabsInner {...props} />;
};

export default NowPlayingTabs;
