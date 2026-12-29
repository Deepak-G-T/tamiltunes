import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';

const MOODS = [
  { id: 'love', label: 'Love', cue: 'Romantic & heartfelt', tint: 'from-rose-950/80 via-[#18181B] to-[#111114]' },
  { id: 'heartbreak', label: 'Heartbreak', cue: 'Soulful & bittersweet', tint: 'from-slate-900/90 via-[#18181B] to-[#111114]' },
  { id: 'relaxation', label: 'Melody', cue: 'Lush strings & vocals', tint: 'from-amber-950/60 via-[#18181B] to-[#111114]' },
  { id: 'celebration', label: 'Mass', cue: 'High-energy Kollywood', tint: 'from-red-950/80 via-[#18181B] to-[#111114]' },
  { id: 'late-night', label: 'Night', cue: 'Midnight Tamil chill', tint: 'from-indigo-950/80 via-[#18181B] to-[#111114]' },
  { id: 'travel', label: 'Travel', cue: 'Highway & breeze', tint: 'from-cyan-950/60 via-[#18181B] to-[#111114]' },
  { id: 'motivation', label: 'Motivation', cue: 'Rising anthems', tint: 'from-orange-950/70 via-[#18181B] to-[#111114]' },
  { id: 'nostalgia', label: 'Celebration', cue: 'Festive & timeless', tint: 'from-fuchsia-950/70 via-[#18181B] to-[#111114]' },
];

/**
 * Section G: Mood & Emotional Discovery.
 * Connects directly to the existing AI Assistant at /discover without recreating deprecated tabs.
 */
const MoodDiscoverySection = ({ artworkPool = [] }) => {
  const navigate = useNavigate();

  const distinctArt = React.useMemo(() => {
    const seen = new Set();
    return artworkPool
      .map((s) => s?.image)
      .filter((img) => img && !seen.has(img) && seen.add(img));
  }, [artworkPool]);

  return (
    <section aria-label="Mood and emotional discovery" className="space-y-3 md:space-y-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-[#FAFAFA] tracking-tight">
            Mood &amp; Atmosphere
          </h2>
          <p className="text-xs md:text-sm text-[#A1A1AA] mt-0.5">
            Step into a feeling with TamilTune AI Discovery.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/discover')}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#FB7185] hover:text-white transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Open AI Assistant</span>
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 md:gap-3.5">
        {MOODS.map((m, idx) => {
          const bgArt = distinctArt[idx] || null;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => navigate(`/discover?q=${encodeURIComponent(`Play Tamil ${m.label.toLowerCase()} songs`)}`)}
              className={`group relative overflow-hidden rounded-xl border border-white/[0.08] hover:border-[#E11D48]/50 bg-gradient-to-br ${m.tint} p-4 text-left min-h-[96px] sm:min-h-[112px] flex flex-col justify-end transition-colors press focus-visible:ring-2 focus-visible:ring-[#E11D48] focus-visible:outline-none`}
            >
              {bgArt && (
                <img
                  src={bgArt}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-20 group-hover:opacity-30 group-hover:scale-105 transition-all duration-300"
                />
              )}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#09090B]/95 via-[#09090B]/60 to-transparent"
              />
              <div className="relative z-10">
                <p className="font-display text-xl sm:text-2xl font-bold text-[#FAFAFA] leading-tight">
                  {m.label}
                </p>
                <p className="text-[11px] sm:text-xs text-[#A1A1AA] mt-0.5 truncate">
                  {m.cue}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default MoodDiscoverySection;
