import React, { useRef } from 'react';
import { Play, Shuffle, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';

// Fixed card width so a row scrolls horizontally (Spotify-style shelf)
const ITEM_CLASS = 'w-[150px] sm:w-[170px] md:w-[188px] flex-shrink-0 snap-start';

const SkeletonCard = () => (
  <div className={`${ITEM_CLASS} bg-surface-2 rounded-card p-3 md:p-4`}>
    <div className="aspect-square w-full rounded-md shimmer mb-3" />
    <div className="h-3 w-3/4 rounded shimmer mb-2" />
    <div className="h-3 w-1/2 rounded shimmer" />
  </div>
);

/**
 * Titled horizontal row of cards. `loading` shows skeleton cards.
 * Supports optional Play All, Shuffle, Show All, and independent section retry.
 */
const Shelf = ({
  title,
  subtitle,
  onShowAll,
  onPlayAll,
  onShuffle,
  error,
  onRetry,
  loading = false,
  children,
}) => {
  const trackRef = useRef(null);
  const items = React.Children.toArray(children).filter(Boolean);
  if (!loading && !error && items.length === 0) return null;

  const scrollTrack = (dir) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <section aria-label={title}>
      <div className="flex items-end justify-between gap-2 mb-3 md:mb-4">
        <div className="min-w-0">
          {loading && !title ? (
            <div aria-hidden="true" className="h-7 md:h-8 w-44 rounded shimmer" />
          ) : (
            <h2 className="text-xl md:text-2xl font-bold text-white tracking-tight hover:underline decoration-2 underline-offset-4 truncate">
              {title}
            </h2>
          )}
          {!loading && subtitle && (
            <p className="text-xs md:text-sm text-zinc-400 mt-0.5 truncate" title={subtitle}>
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {!loading && onPlayAll && items.length > 0 && (
            <button
              type="button"
              onClick={onPlayAll}
              aria-label={`Play all in ${title}`}
              className="inline-flex items-center gap-1 min-h-11 px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
            >
              <Play className="w-3 h-3 fill-current" aria-hidden="true" />
              <span className="hidden sm:inline">Play all</span>
            </button>
          )}
          {!loading && onShuffle && items.length > 1 && (
            <button
              type="button"
              onClick={onShuffle}
              aria-label={`Play shuffled ${title}`}
              title={`Shuffle ${title}`}
              className="inline-flex items-center justify-center min-h-11 min-w-11 px-2 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-zinc-200 transition-colors"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {onShowAll && (
            <button
              type="button"
              onClick={onShowAll}
              className="text-xs sm:text-sm font-semibold text-zinc-400 hover:text-white hover:underline px-1.5 py-1"
            >
              Show all
            </button>
          )}
          {!loading && items.length > 2 && (
            <div className="hidden md:flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => scrollTrack(-1)}
                aria-label={`Scroll ${title} left`}
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/15 border border-white/[0.08] inline-flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => scrollTrack(1)}
                aria-label={`Scroll ${title} right`}
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/15 border border-white/[0.08] inline-flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 border border-zinc-800 px-4 py-3 text-xs text-zinc-300">
          <span>{error}</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      ) : (
        <div
          ref={trackRef}
          className="-mx-4 md:-mx-6 px-4 md:px-6 flex gap-3 md:gap-4 overflow-x-auto overscroll-x-contain scrollbar-none snap-x snap-mandatory scroll-px-4 md:scroll-px-6 pb-2 stagger"
        >
          {loading
            ? Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} />)
            : items.map((child, i) => (
                <div key={child.key ?? i} className={ITEM_CLASS}>
                  {child}
                </div>
              ))}
        </div>
      )}
    </section>
  );
};

export default Shelf;
