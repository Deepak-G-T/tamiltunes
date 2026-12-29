import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock } from 'lucide-react';

const DECADES = [
  { id: '1980s', label: '1980s', era: 'Ilaiyaraaja Golden Era', query: '1980s Tamil classic songs' },
  { id: '1990s', label: '1990s', era: '90s Evergreen Melodies', query: '1990s Tamil songs' },
  { id: '2000s', label: '2000s', era: '2000s Kollywood Wave', query: '2000s Tamil songs' },
  { id: '2010s', label: '2010s', era: 'Modern Soundtracks', query: '2010s Tamil songs' },
  { id: '2020s', label: '2020s', era: 'Contemporary Hits', query: '2020s Tamil songs' },
];

/**
 * Section H: Tamil Music Decade Timeline.
 * Uses verified catalogue artwork where available and routes to search without fabricating counts.
 */
const DecadeCollectionsSection = ({ artworkByEra = {} }) => {
  const navigate = useNavigate();

  return (
    <section aria-label="Decade collections" className="space-y-3 md:space-y-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-[#FAFAFA] tracking-tight">
            Decades of Tamil Cinema
          </h2>
          <p className="text-xs md:text-sm text-[#A1A1AA] mt-0.5">
            Explore Tamil music across five eras.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 md:gap-3.5">
        {DECADES.map((d) => {
          const art = artworkByEra[d.id] || null;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => navigate(`/search?q=${encodeURIComponent(d.query)}`)}
              className="group relative overflow-hidden rounded-xl border border-white/[0.08] hover:border-[#E11D48]/50 bg-[#18181B] p-4 text-left min-h-[104px] flex flex-col justify-between transition-colors press focus-visible:ring-2 focus-visible:ring-[#E11D48] focus-visible:outline-none"
            >
              {art && (
                <img
                  src={art}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-20 group-hover:opacity-30 transition-opacity duration-300"
                />
              )}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/70 to-[#111114]/40"
              />
              <div className="relative z-10 flex items-center justify-between">
                <span className="font-display text-2xl sm:text-3xl font-bold text-[#FAFAFA]">
                  {d.label}
                </span>
                <Clock className="w-3.5 h-3.5 text-[#71717A] group-hover:text-[#FB7185] transition-colors" aria-hidden="true" />
              </div>
              <p className="relative z-10 text-xs text-[#A1A1AA] mt-2 line-clamp-1">
                {d.era}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default DecadeCollectionsSection;
