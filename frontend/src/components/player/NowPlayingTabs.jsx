import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ListMusic, FileText, Sparkles, Play, Plus, Loader2, Music2 } from 'lucide-react';
import api from '../../services/api';
import { fetchRelated } from '../../lib/radioApi';
import { parseLyrics, findActiveLyricIndex } from '../../lib/lrcParser';
import { formatTimestamp } from '../../lib/format';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import { haptic } from '../../lib/haptics';
import QueueContent from './queue/QueueContent';

const COVER_FALLBACK =
  "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 300'%3E%3Crect width='300' height='300' rx='16' fill='%2318181c'/%3E%3Ccircle cx='150' cy='150' r='56' fill='%23e11d48' opacity='0.22'/%3E%3Cpath d='M135 180V120l50-14v54m-50 0a16 16 0 11-32 0 16 16 0 0132 0zm50-14a16 16 0 11-32 0 16 16 0 0132 0z' stroke='%23fb7185' stroke-width='6' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

// Client-side session caches to avoid duplicate lyrics/related requests for the same track
const lyricsClientCache = new Map();
const relatedClientCache = new Map();

export const resetNowPlayingCachesForTests = () => {
  lyricsClientCache.clear();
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

const NowPlayingTabs = ({
  activeTab,
  onSelectTab,
  currentSong,
  currentTime = 0,
  onSeek,
  onPlaySong,
  onAddToQueue,
}) => {
  const songId = currentSong?.id || '';
  const [lyricsState, setLyricsState] = useState({ status: 'idle', raw: null, source: null });
  const [relatedState, setRelatedState] = useState({ status: 'idle', items: [] });
  const activeLineRef = useRef(null);
  const lastScrolledIdxRef = useRef(-1);
  const lyricsSeqRef = useRef(0);
  const relatedSeqRef = useRef(0);

  // Reset scroll tracking on track change
  useEffect(() => {
    lastScrolledIdxRef.current = -1;
  }, [songId]);

  // Load lyrics for current track when Lyrics tab is opened (or preload if track carries lyrics)
  useEffect(() => {
    if (!songId) {
      setLyricsState({ status: 'unavailable', raw: null, source: null });
      return undefined;
    }

    if (typeof currentSong?.lyrics === 'string' && currentSong.lyrics.trim()) {
      setLyricsState({ status: 'ready', raw: currentSong.lyrics, source: currentSong.provider || 'catalog' });
      return undefined;
    }

    if (activeTab !== 'lyrics') return undefined;

    if (lyricsClientCache.has(songId)) {
      const cached = lyricsClientCache.get(songId);
      setLyricsState(cached);
      return undefined;
    }

    const seq = ++lyricsSeqRef.current;
    const controller = new AbortController();
    setLyricsState({ status: 'loading', raw: null, source: null });

    api
      .get(`/music/lyrics/${encodeURIComponent(songId)}`, { signal: controller.signal })
      .then(({ data }) => {
        if (seq !== lyricsSeqRef.current) return;
        const nextState =
          data?.available && data?.lyrics
            ? { status: 'ready', raw: data.lyrics, source: data.source || 'verified-provider' }
            : { status: 'unavailable', raw: null, source: 'unavailable' };
        lyricsClientCache.set(songId, nextState);
        setLyricsState(nextState);
      })
      .catch((err) => {
        if (seq !== lyricsSeqRef.current || err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
        setLyricsState({ status: 'unavailable', raw: null, source: 'unavailable' });
      });

    return () => {
      controller.abort();
    };
  }, [songId, currentSong?.lyrics, currentSong?.provider, activeTab]);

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
    ? { status: 'ready', raw: inlineLyrics, source: currentSong?.provider || 'catalog' }
    : lyricsState;

  const parsedLyrics = useMemo(() => parseLyrics(effectiveLyricsState.raw), [effectiveLyricsState.raw]);
  const activeLyricIndex = useMemo(
    () => (parsedLyrics.synced ? findActiveLyricIndex(parsedLyrics.lines, currentTime) : -1),
    [parsedLyrics, currentTime]
  );

  // Auto-scroll only when the active synced line changes while Lyrics tab is visible
  useEffect(() => {
    if (activeTab !== 'lyrics' || activeLyricIndex < 0) return;
    if (lastScrolledIdxRef.current === activeLyricIndex) return;
    lastScrolledIdxRef.current = activeLyricIndex;
    if (activeLineRef.current && typeof activeLineRef.current.scrollIntoView === 'function') {
      activeLineRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeTab, activeLyricIndex]);

  if (activeTab !== 'up-next' && activeTab !== 'lyrics' && activeTab !== 'related') {
    return null;
  }

  return (
    <div
      data-testid="np-tab-overlay"
      style={{ backgroundColor: 'rgb(var(--theme-bg-2-rgb) / 0.94)' }}
      className="fixed inset-x-0 bottom-0 top-[calc(4.75rem+var(--safe-top))] z-20 backdrop-blur-md flex flex-col transition-opacity duration-200"
    >
      <div className="w-full max-w-2xl mx-auto px-4 pt-2 pb-2 flex-shrink-0">
        <NowPlayingTabBar activeTab={activeTab} onSelectTab={onSelectTab} />
      </div>

      <div className="flex-1 min-h-0 w-full max-w-2xl mx-auto overflow-hidden">
        {activeTab === 'up-next' && (
          <div
            role="tabpanel"
            id="np-panel-up-next"
            aria-labelledby="np-tab-up-next"
            data-testid="fs-queue"
            className="h-full"
          >
            <QueueContent embedded />
          </div>
        )}

        {activeTab === 'lyrics' && (
          <div
            role="tabpanel"
            id="np-panel-lyrics"
            aria-labelledby="np-tab-lyrics"
            data-testid="np-panel-lyrics"
            className="h-full overflow-y-auto px-5 py-4 space-y-2 scroll-smooth"
          >
            {effectiveLyricsState.status === 'loading' && (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#e11d48]" />
                <span>Loading lyrics...</span>
              </div>
            )}

            {effectiveLyricsState.status === 'ready' && parsedLyrics.lines.length > 0 && (
              <div className="space-y-2 pb-16">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-zinc-400 pb-2 border-b border-white/10">
                  <span>{parsedLyrics.synced ? 'Synchronized Lyrics · Tap a line to seek' : 'Lyrics'}</span>
                  {effectiveLyricsState.source && <span>{effectiveLyricsState.source}</span>}
                </div>
                {parsedLyrics.lines.map((line, idx) => {
                  const isActive = parsedLyrics.synced && idx === activeLyricIndex;
                  if (parsedLyrics.synced && typeof line.timeSec === 'number') {
                    return (
                      <button
                        key={`${line.timeSec}-${idx}`}
                        ref={isActive ? activeLineRef : undefined}
                        type="button"
                        onClick={() => {
                          haptic(6);
                          onSeek?.(line.timeSec);
                        }}
                        data-testid={`lyric-line-${idx}`}
                        data-active={isActive ? 'true' : 'false'}
                        dir="auto"
                        className={`w-full text-left px-3 py-2 rounded-xl transition-all duration-200 ${
                          isActive
                            ? 'bg-[#e11d48]/15 text-white font-bold text-lg scale-[1.01] border border-[#e11d48]/40'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5 text-base'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  }
                  return (
                    <p
                      key={`plain-${idx}`}
                      dir="auto"
                      data-testid={`lyric-line-${idx}`}
                      className="px-2 py-1 text-base text-zinc-200 leading-relaxed"
                    >
                      {line.text}
                    </p>
                  );
                })}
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

        {activeTab === 'related' && (
          <div
            role="tabpanel"
            id="np-panel-related"
            aria-labelledby="np-tab-related"
            data-testid="np-panel-related"
            className="h-full overflow-y-auto px-4 py-3 space-y-2"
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
                      src={meta.image || COVER_FALLBACK}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = COVER_FALLBACK;
                      }}
                      className="w-11 h-11 rounded-lg object-cover bg-zinc-900 flex-shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-white truncate">{meta.title}</span>
                      <span className="block text-xs text-zinc-400 truncate">
                        {meta.singers || meta.primaryArtist || 'TamilTunes'}
                        {track.duration > 0 ? ` · ${formatTimestamp(track.duration)}` : ''}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(8);
                      onAddToQueue?.(track);
                    }}
                    aria-label={`Add ${meta.title} to queue`}
                    data-testid={`related-add-${track.id}`}
                    className="min-w-10 min-h-10 rounded-full bg-white/10 hover:bg-[#e11d48] text-white inline-flex items-center justify-center transition-colors flex-shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      onPlaySong?.(track);
                    }}
                    aria-label={`Play ${meta.title} now`}
                    className="min-w-10 min-h-10 rounded-full bg-[#e11d48]/20 hover:bg-[#e11d48] text-white inline-flex items-center justify-center transition-colors flex-shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current" />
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

export default NowPlayingTabs;
