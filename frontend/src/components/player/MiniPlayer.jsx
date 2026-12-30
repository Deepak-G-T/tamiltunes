import React from 'react';
import { Play, Pause, SkipForward, ChevronUp, ListMusic } from 'lucide-react';
import { useAudio, usePlaybackTime } from '../../context/AudioContext';
import Equalizer from '../common/Equalizer';
import { useSwipe } from '../../lib/swipe';
import { haptic } from '../../lib/haptics';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import { getVerifiedSongArtwork, getSizedArtworkUrl } from '../../lib/artworkResolver';
import { MUSIC_COVER_FALLBACK } from '../../lib/coverFallback';

const MiniPlayerProgress = () => {
  const { currentTime, duration } = usePlaybackTime();
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  return (
    <div className="w-full h-0.5 bg-white/20 rounded-full overflow-hidden mt-0.5">
      <div
        className="h-full transition-all duration-100"
        style={{ width: `${progressPercent}%`, backgroundColor: 'var(--theme-accent)' }}
      />
    </div>
  );
};

const MiniPlayer = () => {
  const {
    currentSong,
    isPlaying,
    togglePlay,
    nextTrack,
    previousTrack,
    setIsFullScreen,
    setIsQueueOpen,
    isBuffering,
    externalPlaybackInfo,
  } = useAudio();

  // swipe up = open the player, swipe left/right = next/previous song (hooks stay above the early return)
  const swipe = useSwipe({
    onSwipeUp: () => {
      haptic(10);
      setIsFullScreen(true);
    },
    onSwipeLeft: () => {
      haptic(10);
      nextTrack();
    },
    onSwipeRight: () => {
      haptic(10);
      previousTrack();
    }
  });

  if (!currentSong) return null;

  const meta = normalizeSongMetadata(currentSong);

  const handleOpenFull = (e) => {
    if (e) {
      e.stopPropagation?.();
    }
    setIsFullScreen(true);
  };

  return (
    <div className="md:hidden relative shrink-0 z-40 px-2 pb-1 pointer-events-auto slide-up">
      <div
        data-testid="mini-player-card"
        style={{
          background: 'linear-gradient(135deg, rgba(24,24,27,0.96) 0%, rgba(12,12,14,0.98) 100%)',
          borderColor: 'rgba(225,29,72,0.22)',
          color: 'var(--theme-text)',
        }}
        className="theme-transition rounded-xl border p-2 shadow-[0_10px_28px_rgba(0,0,0,0.65)] backdrop-blur-xl flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform select-none touch-manipulation"
        onClick={handleOpenFull}
        onTouchStart={swipe.onTouchStart}
        onTouchEnd={swipe.onTouchEnd}
        onTouchCancel={swipe.onTouchCancel}
      >
        {/* Left: Thumbnail & Song Info (tap opens player) */}
        <div
          className="flex items-center gap-2.5 min-w-0 flex-1 mr-2 cursor-pointer rounded-md"
          onClick={handleOpenFull}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenFull(e);
            }
          }}
          role="button"
          tabIndex={0}
          aria-label="Open now playing full screen"
        >
          <div className="relative flex-shrink-0">
          <img
            key={currentSong.id}
            src={getSizedArtworkUrl(getVerifiedSongArtwork(currentSong), 'thumb') || MUSIC_COVER_FALLBACK}
            alt={currentSong.title}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = MUSIC_COVER_FALLBACK;
            }}
            className="w-11 h-11 rounded-lg object-cover flex-shrink-0 bg-surface-3 ring-1 ring-white/10"
          />
          {isPlaying && (
            <span className="absolute inset-0 rounded-lg bg-black/45 flex items-center justify-center">
              <Equalizer />
            </span>
          )}
        </div>
          <div className="min-w-0 flex-1">
            <h4 dir="auto" className="text-[13px] font-semibold tracking-tight truncate text-zinc-50">
              {meta.title}
            </h4>
            <p dir="auto" className="text-[11px] truncate" style={{ color: 'var(--theme-text-muted)' }}>
              {externalPlaybackInfo ? `${meta.artist} · ${externalPlaybackInfo.playerLabel || 'External'}` : meta.artist}
            </p>
          </div>
        </div>

        {/* Right: Controls + Expand hint */}
        <div className="flex items-center gap-0.5 min-[360px]:gap-1.5" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              haptic(10);
              togglePlay();
            }}
            style={{ backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' }}
            className="w-11 h-11 rounded-full flex items-center justify-center shadow-[0_4px_16px_rgba(225,29,72,0.35)] active:scale-90 transition-transform"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBuffering ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" aria-hidden="true" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => { haptic(8); setIsQueueOpen(true); }}
            className="hidden min-[360px]:inline-flex w-11 h-11 items-center justify-center text-zinc-300 hover:text-white active:scale-90 transition-transform rounded-full"
            aria-label="Show queue"
          >
            <ListMusic className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={nextTrack}
            className="w-11 h-11 inline-flex items-center justify-center text-zinc-300 hover:text-white active:scale-90 transition-transform rounded-full"
            aria-label="Next song"
          >
            <SkipForward className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleOpenFull}
            style={{ color: 'var(--theme-accent)' }}
            className="hidden min-[400px]:inline-flex w-11 h-11 items-center justify-center active:scale-90 transition-transform rounded-full" /* the whole bar already opens the player: this arrow only shows where there is room for a 44px target */
            title="Expand player"
            aria-label="Expand player"
          >
            <ChevronUp className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mini bottom progress bar */}
      <MiniPlayerProgress />
    </div>
  );
};

export default MiniPlayer;
