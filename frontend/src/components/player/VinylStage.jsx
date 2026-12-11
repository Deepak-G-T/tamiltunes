import React, { useEffect, useRef, useState } from 'react';
import { computeProgress, computeTonearmAngle } from '../../lib/playerStyleMath';

const DEGREES_PER_SEC = 22.5; // 16 seconds per full 360-degree turn

/**
 * Vinyl Stage: large grooved record with circular artwork label, spindle hole,
 * adjacent album sleeve, and progress-tracking SVG tonearm.
 */
const VinylStage = ({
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
  const recordRef = useRef(null);
  const angleRef = useRef(0);
  const velocityRef = useRef(0);
  const rafRef = useRef(null);
  const reqIdRef = useRef(0);
  const [shownImage, setShownImage] = useState(song?.image || fallbackImage);

  // Request-id guarded artwork preload so a slow older song never overwrites a newer song
  useEffect(() => {
    const targetUrl = song?.image || fallbackImage;
    reqIdRef.current += 1;
    const reqId = reqIdRef.current;
    if (!targetUrl || targetUrl === fallbackImage || typeof Image === 'undefined') {
      setShownImage(targetUrl || fallbackImage);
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

  // GPU-only transform rotation: spins smoothly while playing, decelerates & holds angle when paused
  useEffect(() => {
    if (reduceEffects) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      velocityRef.current = 0;
      if (recordRef.current) {
        recordRef.current.style.transform = `rotate(${angleRef.current.toFixed(2)}deg)`;
      }
      return undefined;
    }

    let lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const targetVel = animateVisuals ? DEGREES_PER_SEC : 0;
      // Smooth acceleration / deceleration
      const accel = animateVisuals ? 4.5 : 6.5;
      velocityRef.current += (targetVel - velocityRef.current) * Math.min(1, dt * accel);

      if (Math.abs(velocityRef.current) < 0.08 && !animateVisuals) {
        velocityRef.current = 0;
        rafRef.current = null;
        return;
      }

      angleRef.current = (angleRef.current + velocityRef.current * dt) % 360;
      if (recordRef.current) {
        recordRef.current.style.transform = `rotate(${angleRef.current.toFixed(2)}deg)`;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    if (animateVisuals || velocityRef.current > 0.08) {
      rafRef.current = requestAnimationFrame(tick);
    }

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [animateVisuals, reduceEffects]);

  const progress = computeProgress(currentTime, duration);
  const armAngle = computeTonearmAngle(progress, { isPlaying, reduceEffects });

  return (
    <div
      key={song?.id}
      data-testid="fs-artwork"
      style={{ touchAction: 'none' }}
      onTouchStart={artSwipe?.onTouchStart}
      onTouchEnd={artSwipe?.onTouchEnd}
      onTouchCancel={artSwipe?.onTouchCancel}
      className="relative flex-shrink-0 w-[min(86vw,21rem)] h-[min(56vw,13.5rem,27svh)] md:w-[min(46vw,34rem)] md:h-[min(42vw,28rem,62svh)] flex items-center justify-center mb-3 md:mb-0 select-none"
    >
      <div data-testid="vinyl-stage" className="relative w-full h-full flex items-center justify-center">
        {/* Ambient themed glow behind the record */}
        {!reduceEffects && (
          <div
            aria-hidden="true"
            className="absolute inset-4 rounded-full pointer-events-none"
            style={{
              background:
                'radial-gradient(circle, rgb(var(--theme-accent-rgb) / 0.34) 0%, rgb(var(--theme-accent-2-rgb) / 0.14) 52%, transparent 74%)',
            }}
          />
        )}

        {/* Album sleeve on the left, partly behind the record without glitch cropping */}
        <div
          data-testid="fs-cover"
          data-playing={isPlaying ? 'true' : 'false'}
          className="relative z-10 flex-shrink-0 w-[44%] aspect-square rounded-xl overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.72)] border mr-[-14%] transition-transform duration-500 ease-out"
          style={{
            borderColor: 'var(--theme-border)',
            backgroundColor: 'var(--theme-bg-1)',
          }}
        >
          <img
            src={shownImage || fallbackImage}
            alt={song?.title || 'Album artwork'}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = fallbackImage;
            }}
            className="w-full h-full object-cover"
          />
          {isBuffering && (
            <div className="absolute inset-0 bg-black/45 backdrop-blur-sm flex items-center justify-center">
              <div
                className="w-8 h-8 border-4 border-t-transparent rounded-full animate-spin"
                style={{ borderColor: 'var(--theme-accent)', borderTopColor: 'transparent' }}
              />
            </div>
          )}
        </div>

        {/* Large grooved vinyl record (~70%+ of stage height) */}
        <div
          ref={recordRef}
          aria-hidden="true"
          data-testid="vinyl"
          data-spinning={animateVisuals ? 'true' : 'false'}
          className="relative z-20 flex-shrink-0 h-[86%] md:h-[78%] aspect-square rounded-full flex items-center justify-center will-change-transform shadow-[0_22px_60px_rgba(0,0,0,0.78)]"
          style={{
            background: [
              'radial-gradient(circle at center, transparent 0 33%, rgba(255,255,255,0.06) 33.5%, rgba(0,0,0,0.94) 34%, rgba(255,255,255,0.04) 40%, rgba(12,12,14,0.96) 41%, rgba(255,255,255,0.05) 49%, rgba(10,10,12,0.97) 50%, rgba(255,255,255,0.05) 58%, rgba(12,12,14,0.97) 59%, rgba(255,255,255,0.05) 66%, rgba(8,8,10,0.98) 67%)',
              'conic-gradient(from 40deg, rgba(255,255,255,0.09) 0deg, transparent 45deg, transparent 140deg, rgba(255,255,255,0.07) 185deg, transparent 230deg, transparent 320deg, rgba(255,255,255,0.08) 360deg)',
            ].join(', '),
            border: '1px solid var(--theme-border)',
          }}
        >
          {/* Circular cropped artwork center label */}
          <div
            className="w-[38%] h-[38%] rounded-full overflow-hidden border-2 relative flex items-center justify-center"
            style={{
              borderColor: 'var(--theme-accent)',
              boxShadow: '0 0 18px rgb(var(--theme-accent-rgb) / 0.4)',
            }}
          >
            <img
              src={shownImage || fallbackImage}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            {/* Center spindle hole */}
            <span
              className="absolute w-3.5 h-3.5 md:w-4 md:h-4 rounded-full border shadow-inner"
              style={{
                backgroundColor: 'var(--theme-bg-2)',
                borderColor: 'var(--theme-border)',
              }}
            />
          </div>
        </div>

        {/* Decorative SVG tonearm (lifts/drops on play/pause and tracks progress along grooves) */}
        <svg
          aria-hidden="true"
          data-testid="vinyl-tonearm"
          data-arm-angle={armAngle}
          viewBox="0 0 120 180"
          className={`pointer-events-none absolute z-30 right-[2%] md:right-[4%] top-[4%] h-[68%] w-auto overflow-visible ${
            reduceEffects ? '' : 'transition-transform duration-500 ease-out'
          }`}
          style={{
            transformOrigin: '88px 24px',
            transform: `rotate(${armAngle}deg) translateY(${isPlaying || reduceEffects ? '0px' : '-3px'})`,
          }}
        >
          {/* Pivot base */}
          <circle cx="88" cy="24" r="14" fill="var(--theme-bg-1)" stroke="var(--theme-border)" strokeWidth="2.5" />
          <circle cx="88" cy="24" r="6" fill="var(--theme-accent)" />
          {/* Arm tube */}
          <path
            d="M 88 24 L 84 112 L 62 146"
            fill="none"
            stroke="var(--theme-text-muted)"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 88 24 L 84 112 L 62 146"
            fill="none"
            stroke="var(--theme-accent)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.7"
          />
          {/* Cartridge headshell */}
          <rect
            x="51"
            y="140"
            width="16"
            height="22"
            rx="4"
            transform="rotate(26 59 151)"
            fill="var(--theme-bg-1)"
            stroke="var(--theme-accent)"
            strokeWidth="2"
          />
        </svg>
      </div>
    </div>
  );
};

export default VinylStage;
