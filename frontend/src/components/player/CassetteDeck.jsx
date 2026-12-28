import React, { useEffect, useRef, useState } from 'react';
import { computeCassetteReels, computeProgress } from '../../lib/playerStyleMath';

const REEL_DEG_PER_SEC = 68;

/**
 * Cassette Deck: themed SVG/CSS cassette with artwork label, rotating reels,
 * and tape distribution that winds from the left reel to the right reel with progress.
 */
const CassetteDeck = ({
  song,
  fallbackImage,
  isPlaying,
  isBuffering,
  animateVisuals,
  reduceEffects,
  currentTime,
  duration,
  artSwipe,
}) => {
  const leftReelRef = useRef(null);
  const rightReelRef = useRef(null);
  const angleRef = useRef(0);
  const rafRef = useRef(null);
  const reqIdRef = useRef(0);
  const [shownImage, setShownImage] = useState(song?.image || fallbackImage);

  useEffect(() => {
    const targetUrl = song?.image || fallbackImage;
    reqIdRef.current += 1;
    const reqId = reqIdRef.current;
    // Reset immediately so previous song's artwork is never shown during transitions
    setShownImage(targetUrl || fallbackImage);
    if (!targetUrl || targetUrl === fallbackImage || typeof Image === 'undefined') {
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (reqIdRef.current === reqId) setShownImage(targetUrl);
    };
    img.onerror = () => {
      if (reqIdRef.current === reqId) setShownImage(fallbackImage);
    };
    img.src = targetUrl;
  }, [song?.id, song?.image, fallbackImage]);

  useEffect(() => {
    if (!animateVisuals || reduceEffects) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return undefined;
    }

    let lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      angleRef.current = (angleRef.current + REEL_DEG_PER_SEC * dt) % 360;
      const rot = `rotate(${angleRef.current.toFixed(1)}deg)`;
      if (leftReelRef.current) leftReelRef.current.style.transform = rot;
      if (rightReelRef.current) rightReelRef.current.style.transform = rot;
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [animateVisuals, reduceEffects]);

  const progress = computeProgress(currentTime, duration);
  const { leftFill, rightFill } = computeCassetteReels(progress);

  return (
    <div
      key={song?.id}
      data-testid="fs-artwork"
      style={{ touchAction: 'none' }}
      onTouchStart={artSwipe?.onTouchStart}
      onTouchEnd={artSwipe?.onTouchEnd}
      onTouchCancel={artSwipe?.onTouchCancel}
      className="relative flex-shrink-0 w-[min(88vw,22rem)] md:w-[min(46vw,34rem)] aspect-[16/10] flex items-center justify-center mb-3 md:mb-0 select-none"
    >
      <div
        data-testid="cassette-deck"
        style={{
          background: 'linear-gradient(155deg, var(--theme-glass) 0%, var(--theme-bg-2) 100%)',
          borderColor: 'var(--theme-border)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72)',
        }}
        className="relative w-full h-full rounded-2xl border-2 p-3 sm:p-4 md:p-5 flex flex-col justify-between overflow-hidden"
      >
        {/* Top cassette label with artwork */}
        <div
          data-testid="fs-cover"
          data-playing={isPlaying ? 'true' : 'false'}
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-bg-1)' }}
          className="relative w-full h-[54%] rounded-xl border overflow-hidden flex items-center gap-3 p-2 sm:p-3"
        >
          <img
            src={shownImage || fallbackImage}
            alt={song?.title || 'Cassette label artwork'}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = fallbackImage;
            }}
            className="h-full aspect-square rounded-lg object-cover flex-shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-widest font-bold" style={{ color: 'var(--theme-accent)' }}>
              Side A · Stereo
            </p>
            <p className="text-xs sm:text-sm font-bold truncate mt-0.5" style={{ color: 'var(--theme-text)' }}>
              {song?.title}
            </p>
            <p className="text-[11px] truncate" style={{ color: 'var(--theme-text-muted)' }}>
              {song?.artist || song?.singers}
            </p>
          </div>
          {isBuffering && (
            <div className="absolute inset-0 bg-black/45 backdrop-blur-sm flex items-center justify-center">
              <div
                className="w-7 h-7 border-4 border-t-transparent rounded-full animate-spin"
                style={{ borderColor: 'var(--theme-accent)', borderTopColor: 'transparent' }}
              />
            </div>
          )}
        </div>

        {/* Tape window with supply (left) and take-up (right) reels */}
        <div
          className="relative h-[32%] mx-3 sm:mx-6 rounded-xl border flex items-center justify-between px-4 sm:px-7 overflow-hidden"
          style={{
            backgroundColor: 'var(--theme-bg-2)',
            borderColor: 'var(--theme-border)',
          }}
        >
          {/* Left supply reel */}
          <div
            data-testid="cassette-reel-left"
            data-tape-fill={leftFill}
            className="relative h-[86%] aspect-square flex items-center justify-center"
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full transition-transform duration-300"
              style={{
                backgroundColor: 'rgb(var(--theme-accent-2-rgb) / 0.25)',
                border: '1.5px solid var(--theme-border)',
                transform: `scale(${leftFill})`,
              }}
            />
            <svg ref={leftReelRef} viewBox="0 0 40 40" className="relative w-7 h-7 sm:w-9 sm:h-9 will-change-transform">
              <circle cx="20" cy="20" r="14" fill="var(--theme-bg-1)" stroke="var(--theme-accent)" strokeWidth="2" />
              <circle cx="20" cy="20" r="4" fill="var(--theme-bg-2)" />
              <path d="M20 7 L20 13 M20 27 L20 33 M7 20 L13 20 M27 20 L33 20" stroke="var(--theme-text)" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>

          {/* Tape bridge */}
          <div className="flex-1 mx-2 h-2 rounded-full overflow-hidden flex items-center" style={{ backgroundColor: 'rgb(var(--theme-accent-rgb) / 0.14)' }}>
            <div
              className="h-full rounded-full transition-[width] duration-200"
              style={{
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: 'var(--theme-accent)',
              }}
            />
          </div>

          {/* Right take-up reel */}
          <div
            data-testid="cassette-reel-right"
            data-tape-fill={rightFill}
            className="relative h-[86%] aspect-square flex items-center justify-center"
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full transition-transform duration-300"
              style={{
                backgroundColor: 'rgb(var(--theme-accent-2-rgb) / 0.25)',
                border: '1.5px solid var(--theme-border)',
                transform: `scale(${rightFill})`,
              }}
            />
            <svg ref={rightReelRef} viewBox="0 0 40 40" className="relative w-7 h-7 sm:w-9 sm:h-9 will-change-transform">
              <circle cx="20" cy="20" r="14" fill="var(--theme-bg-1)" stroke="var(--theme-accent)" strokeWidth="2" />
              <circle cx="20" cy="20" r="4" fill="var(--theme-bg-2)" />
              <path d="M20 7 L20 13 M20 27 L20 33 M7 20 L13 20 M27 20 L33 20" stroke="var(--theme-text)" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
        </div>

        {/* Decorative bottom trapezoid ridge */}
        <div className="mx-auto w-[64%] h-2 rounded-t-md border-t border-x opacity-60" style={{ borderColor: 'var(--theme-border)' }} />
      </div>
    </div>
  );
};

export default CassetteDeck;
