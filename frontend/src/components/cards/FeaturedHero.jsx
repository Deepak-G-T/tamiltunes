import React, { useState, useEffect, useMemo } from 'react';
import { Play, Pause, ChevronLeft, ChevronRight, Compass } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAudio } from '../../context/AudioContext';
import useCoverColor from '../../hooks/useCoverColor';
import Equalizer from '../common/Equalizer';

const HERO_FALLBACK =
  "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 400'%3E%3Cdefs%3E%3ClinearGradient id='bg' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%2329020d'/%3E%3Cstop offset='55%25' stop-color='%23111114'/%3E%3Cstop offset='100%25' stop-color='%2309090b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='600' height='400' fill='url(%23bg)'/%3E%3Ccircle cx='460' cy='140' r='140' fill='%23e11d48' opacity='0.14'/%3E%3C/svg%3E";

/**
 * Cinematic Hero Experience: full-bleed backdrop artwork with layered dark vignettes,
 * verified soundtrack/song metadata, Play Now + Explore actions, and restrained carousel controls.
 */
const FeaturedHero = ({ song, slides: slidesProp, playlist }) => {
  const navigate = useNavigate();
  const { currentSong, isPlaying, playSong, togglePlay } = useAudio();

  const slides = useMemo(() => {
    const raw = Array.isArray(slidesProp) && slidesProp.length ? slidesProp : song ? [song] : [];
    const seenImages = new Set();
    const seenIds = new Set();
    const unique = [];
    for (const item of raw) {
      if (!item?.id || seenIds.has(item.id)) continue;
      const img = item.image || '';
      if (img && seenImages.has(img)) continue;
      seenIds.add(item.id);
      if (img) seenImages.add(img);
      unique.push(item);
      if (unique.length >= 4) break;
    }
    return unique;
  }, [slidesProp, song]);

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const leadId = slides[0]?.id || null;
  useEffect(() => {
    setIndex(0);
  }, [leadId]);

  const safeIndex = slides.length ? index % slides.length : 0;
  const active = slides[safeIndex] || null;
  const rgb = useCoverColor(active?.image, active?.id);

  // Restrained auto-advance; pauses on interaction, when backgrounded, and respects prefers-reduced-motion
  useEffect(() => {
    if (paused || slides.length <= 1) return undefined;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;
    let timer = null;
    const startTimer = () => {
      if (timer || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
      timer = setInterval(() => {
        setIndex((i) => (i + 1) % slides.length);
      }, 8000);
    };
    const stopTimer = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') startTimer();
      else stopTimer();
    };
    startTimer();
    document?.addEventListener?.('visibilitychange', onVis);
    return () => {
      stopTimer();
      document?.removeEventListener?.('visibilitychange', onVis);
    };
  }, [paused, slides.length]);

  if (!active) return null;

  const isCurrent = currentSong?.id === active.id;
  const queueList = playlist?.length ? playlist : slides;
  const handlePlay = () => (isCurrent ? togglePlay() : playSong(active, queueList));

  const handleExplore = () => {
    if (active.albumId) {
      navigate(`/album/${active.albumId}`);
    } else if (active.artist) {
      const primaryArtist = String(active.artist).split(',')[0].trim();
      navigate(`/search?q=${encodeURIComponent(primaryArtist || active.title)}`);
    } else {
      navigate(`/search?q=${encodeURIComponent(active.title)}`);
    }
  };

  const metaParts = [
    active.movie || active.album,
    active.composer ? `Music: ${active.composer}` : null,
    active.year ? String(active.year) : null,
  ].filter(Boolean);

  return (
    <section
      aria-roledescription={slides.length > 1 ? 'carousel' : undefined}
      aria-label="Featured today"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      style={{ '--cover-rgb': rgb }}
      className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111114] min-h-[260px] sm:min-h-[320px] md:min-h-[370px] flex items-end shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
    >
      {/* Full-bleed atmospheric backdrop */}
      <img
        src={active.image || HERO_FALLBACK}
        alt=""
        fetchPriority="high"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={(e) => {
          e.currentTarget.onerror = null;
          e.currentTarget.src = HERO_FALLBACK;
        }}
        className="absolute inset-0 w-full h-full object-cover object-center scale-[1.03] opacity-55 transition-opacity duration-500"
      />

      {/* Layered cinematic dark vignettes */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-[#09090B] via-[#09090B]/80 to-[#09090B]/30"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/40 to-transparent"
      />

      {/* Preload next slide with low priority if carousel */}
      {slides.length > 1 && slides[(safeIndex + 1) % slides.length]?.image && (
        <img
          src={slides[(safeIndex + 1) % slides.length].image}
          alt=""
          loading="lazy"
          fetchPriority="low"
          aria-hidden="true"
          className="hidden"
        />
      )}

      <div className="relative z-10 w-full p-5 sm:p-7 lg:p-9 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div className="flex items-end gap-5 min-w-0 flex-1 max-w-2xl">
          {/* Crisp framed cover card on wide desktop */}
          <div className="hidden xl:block w-36 h-36 xl:w-40 xl:h-40 rounded-xl overflow-hidden border border-white/15 bg-[#18181B] shadow-[0_16px_40px_rgba(0,0,0,0.75)] flex-shrink-0">
            <img
              src={active.image || HERO_FALLBACK}
              alt={`${active.title} artwork`}
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = HERO_FALLBACK;
              }}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="min-w-0 space-y-2">
            <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#FB7185]">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#E11D48]" aria-hidden="true" />
              <span>Featured · Editor&apos;s Pick</span>
            </p>

            <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold text-[#FAFAFA] tracking-tight leading-[1.06] line-clamp-2">
              {active.title}
            </h2>

            {(active.artist || active.singers) && (
              <p className="text-sm sm:text-base text-[#A1A1AA] font-medium line-clamp-1">
                {active.artist || active.singers}
              </p>
            )}

            {metaParts.length > 0 && (
              <p className="text-xs text-[#71717A] line-clamp-1">
                {metaParts.join(' · ')}
              </p>
            )}

            <div className="pt-2 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handlePlay}
                aria-label={isCurrent && isPlaying ? `Pause ${active.title}` : `Play ${active.title}`}
                className="press whitespace-nowrap inline-flex items-center gap-2 min-h-11 px-5 py-2.5 rounded-lg bg-[#E11D48] hover:bg-[#FB7185] text-white text-sm font-semibold shadow-[0_10px_28px_rgba(225,29,72,0.35)] transition-colors"
              >
                {isCurrent && isPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Play Now</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleExplore}
                className="press whitespace-nowrap inline-flex items-center gap-2 min-h-11 px-4 py-2.5 rounded-lg bg-[#18181B]/90 hover:bg-[#202026] border border-white/[0.12] text-[#FAFAFA] text-sm font-medium transition-colors"
              >
                <Compass className="w-4 h-4 text-[#A1A1AA]" aria-hidden="true" />
                <span>Explore</span>
              </button>

              {isCurrent && isPlaying && (
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#FB7185] ml-1">
                  <Equalizer /> Now playing
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Restrained carousel controls */}
        {slides.length > 1 && (
          <div className="flex items-center gap-3 self-start lg:self-end flex-shrink-0">
            <div className="flex items-center gap-1.5" role="group" aria-label="Featured slides">
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setPaused(true);
                    setIndex(idx);
                  }}
                  aria-label={`Show featured item ${idx + 1} of ${slides.length}: ${s.title}`}
                  aria-current={idx === safeIndex ? 'true' : undefined}
                  className={`h-2 rounded-full transition-all ${
                    idx === safeIndex
                      ? 'w-6 bg-[#E11D48] ring-1 ring-white/40'
                      : 'w-2 bg-white/25 hover:bg-white/50'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setPaused(true);
                  setIndex((i) => (i - 1 + slides.length) % slides.length);
                }}
                aria-label="Previous featured item"
                className="w-9 h-9 rounded-lg bg-[#18181B]/80 hover:bg-[#202026] border border-white/10 inline-flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(true);
                  setIndex((i) => (i + 1) % slides.length);
                }}
                aria-label="Next featured item"
                className="w-9 h-9 rounded-lg bg-[#18181B]/80 hover:bg-[#202026] border border-white/10 inline-flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        Featured {safeIndex + 1} of {slides.length}: {active.title}
      </p>
    </section>
  );
};

export default FeaturedHero;
