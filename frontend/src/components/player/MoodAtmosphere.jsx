import React from 'react';

/**
 * Lightweight GPU-friendly atmospheric background per detected/selected mood.
 * Uses pure CSS gradients + minimal vector SVG silhouettes (no heavy blurs or images).
 * Animations pause when bgAnimation is off, Reduce effects is on, or page is hidden.
 */
const MoodAtmosphere = ({ mood = 'chill', animate = true, intensity = 0.85, visible = true }) => {
  if (!visible) return null;
  const opacity = Math.min(0.45, Math.max(0.12, intensity * 0.34));

  return (
    <div
      aria-hidden="true"
      data-testid="mood-atmosphere"
      data-mood={mood}
      style={{ opacity }}
      className="fixed inset-0 pointer-events-none overflow-hidden transition-opacity duration-700"
    >
      {mood === 'romantic' && (
        <>
          <div
            className={`absolute -top-24 left-1/2 -translate-x-1/2 w-[120%] h-72 rounded-full ${animate ? 'ambient-pulse' : ''}`}
            style={{ background: 'radial-gradient(circle, rgb(var(--theme-accent-rgb) / 0.35) 0%, transparent 70%)' }}
          />
          <svg viewBox="0 0 400 200" preserveAspectRatio="none" className="absolute bottom-0 inset-x-0 w-full h-44 opacity-35">
            <path d="M0 160 Q90 120 180 155 T400 140 L400 200 L0 200 Z" fill="rgb(var(--theme-accent-2-rgb) / 0.35)" />
            <circle cx="310" cy="64" r="28" fill="rgb(var(--theme-accent-rgb) / 0.25)" />
          </svg>
        </>
      )}

      {mood === 'party' && (
        <>
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(125deg, rgb(var(--theme-accent-rgb) / 0.18) 0%, transparent 38%, rgb(var(--theme-accent-2-rgb) / 0.18) 68%, transparent 100%)',
            }}
          />
          <svg viewBox="0 0 400 200" preserveAspectRatio="none" className="absolute bottom-0 inset-x-0 w-full h-40 opacity-40">
            <path d="M0 200 L0 145 L30 145 L30 115 L65 115 L65 150 L95 150 L95 95 L130 95 L130 155 L175 155 L175 108 L215 108 L215 148 L255 148 L255 90 L295 90 L295 152 L345 152 L345 120 L400 120 L400 200 Z" fill="rgba(0,0,0,0.55)" />
            <line x1="60" y1="200" x2="180" y2="0" stroke="rgb(var(--theme-accent-rgb) / 0.35)" strokeWidth="2" />
            <line x1="340" y1="200" x2="210" y2="0" stroke="rgb(var(--theme-accent-2-rgb) / 0.35)" strokeWidth="2" />
          </svg>
        </>
      )}

      {mood === 'chill' && (
        <svg viewBox="0 0 400 240" preserveAspectRatio="none" className="absolute inset-0 w-full h-full opacity-40">
          <circle cx="305" cy="58" r="26" fill="rgb(var(--theme-accent-rgb) / 0.42)" />
          <path d="M0 175 L85 125 L160 165 L245 118 L335 162 L400 135 L400 240 L0 240 Z" fill="rgba(0,0,0,0.45)" />
          <ellipse cx="305" cy="202" rx="68" ry="5" fill="rgb(var(--theme-accent-rgb) / 0.28)" className={animate ? 'ambient-pulse' : ''} />
        </svg>
      )}

      {mood === 'nature' && (
        <svg viewBox="0 0 400 240" preserveAspectRatio="none" className="absolute inset-0 w-full h-full opacity-40">
          <path d="M0 240 L0 160 Q70 110 140 165 T290 150 T400 165 L400 240 Z" fill="rgba(0,0,0,0.45)" />
          {[
            [68, 92], [135, 64], [218, 108], [295, 76], [342, 128], [182, 144],
          ].map(([cx, cy], idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r="2.4"
              fill="var(--theme-accent)"
              className={animate ? 'ambient-pulse' : ''}
              style={animate ? { animationDelay: `${idx * 0.4}s` } : undefined}
            />
          ))}
        </svg>
      )}

      {mood === 'folk' && (
        <svg viewBox="0 0 400 220" preserveAspectRatio="none" className="absolute bottom-0 inset-x-0 w-full h-56 opacity-40">
          <circle cx="200" cy="140" r="56" fill="rgb(var(--theme-accent-rgb) / 0.34)" />
          <path d="M0 175 Q120 142 220 168 T400 160 L400 220 L0 220 Z" fill="rgba(0,0,0,0.5)" />
        </svg>
      )}

      {mood === 'rock' && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 18%, rgb(var(--theme-accent-rgb) / 0.28) 0%, rgba(0,0,0,0.55) 68%)',
          }}
        />
      )}

      {mood === 'sad' && (
        <svg viewBox="0 0 400 240" preserveAspectRatio="none" className="absolute inset-0 w-full h-full opacity-35">
          {[45, 95, 145, 205, 265, 325, 365].map((x, i) => (
            <line
              key={x}
              x1={x}
              y1={(i * 23) % 70}
              x2={x - 10}
              y2={((i * 23) % 70) + 42}
              stroke="rgb(var(--theme-accent-rgb) / 0.42)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          ))}
        </svg>
      )}

      {mood === 'classical' && (
        <svg viewBox="0 0 400 240" preserveAspectRatio="none" className="absolute inset-0 w-full h-full opacity-40">
          <circle cx="200" cy="95" r="95" fill="none" stroke="rgb(var(--theme-accent-rgb) / 0.2)" strokeWidth="1" />
          {[
            [90, 62], [160, 40], [250, 55], [315, 88], [130, 150], [275, 142],
          ].map(([cx, cy], idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r="2"
              fill="var(--theme-accent)"
              className={animate ? 'ambient-pulse' : ''}
              style={animate ? { animationDelay: `${idx * 0.5}s` } : undefined}
            />
          ))}
        </svg>
      )}
    </div>
  );
};

export default MoodAtmosphere;
