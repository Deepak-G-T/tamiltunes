import React, { useEffect, useRef, useState } from 'react';

/**
 * Big Artwork Stage (Apple Music / Spotify style):
 * Large clean square album cover with subtle dynamic-theme ambient glow,
 * gentle play/pause scale, and request-id guarded cover transitions.
 */
const ArtworkStage = ({
  song,
  fallbackImage,
  isPlaying,
  isBuffering,
  animateVisuals,
  reduceEffects,
  artSwipe,
}) => {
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

  return (
    <div
      key={song?.id}
      data-testid="fs-artwork"
      style={{ touchAction: 'none' }}
      onTouchStart={artSwipe?.onTouchStart}
      onTouchEnd={artSwipe?.onTouchEnd}
      onTouchCancel={artSwipe?.onTouchCancel}
      className="relative flex-shrink-0 w-[min(76vw,19rem,34svh)] md:w-[min(36vw,25rem,52svh)] aspect-square flex items-center justify-center mb-3 md:mb-0 select-none"
    >
      <div data-testid="artwork-stage" className="relative w-full h-full flex items-center justify-center">
        {!reduceEffects && (
          <div
            aria-hidden="true"
            className={`absolute -inset-6 rounded-3xl pointer-events-none transition-opacity duration-500 ${
              animateVisuals ? 'opacity-90' : 'opacity-45'
            }`}
            style={{
              background:
                'radial-gradient(circle, rgb(var(--theme-accent-rgb) / 0.36) 0%, rgb(var(--theme-accent-2-rgb) / 0.14) 55%, transparent 76%)',
            }}
          />
        )}
        <div
          data-testid="fs-cover"
          data-playing={isPlaying ? 'true' : 'false'}
          style={{
            borderColor: 'var(--theme-border)',
            backgroundColor: 'var(--theme-bg-1)',
          }}
          className={`relative z-10 w-full h-full rounded-2xl md:rounded-3xl overflow-hidden border shadow-[0_28px_72px_rgba(0,0,0,0.76)] transition-transform duration-500 ease-out ${
            isPlaying || reduceEffects ? 'scale-100' : 'scale-[0.94]'
          }`}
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
                className="w-9 h-9 border-4 border-t-transparent rounded-full animate-spin"
                style={{ borderColor: 'var(--theme-accent)', borderTopColor: 'transparent' }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ArtworkStage;
