import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Film } from 'lucide-react';
import Shelf from '../common/Shelf';

const POSTER_FALLBACK =
  "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 375'%3E%3Cdefs%3E%3ClinearGradient id='bg' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%2329020d'/%3E%3Cstop offset='60%25' stop-color='%2318181b'/%3E%3Cstop offset='100%25' stop-color='%2309090b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='300' height='375' fill='url(%23bg)'/%3E%3C/svg%3E";

/**
 * Section E: Cinematic Tamil Movie Soundtracks.
 * Uses only verified album/movie records from the catalogue without inferring unverified metadata.
 */
const MovieSoundtracksSection = ({ albums = [] }) => {
  const navigate = useNavigate();

  const items = React.useMemo(() => {
    const seenImg = new Set();
    const out = [];
    for (const a of albums) {
      if (!a?.id && !a?.name && !a?.title) continue;
      if (a.image && seenImg.has(a.image)) continue;
      if (a.image) seenImg.add(a.image);
      out.push(a);
      if (out.length >= 12) break;
    }
    return out;
  }, [albums]);

  if (!items.length) return null;

  return (
    <Shelf
      title="Tamil Cinema Soundtracks"
      subtitle="Original film albums and iconic musical scores."
      onShowAll={() => navigate('/explore')}
    >
      {items.map((album) => {
        const name = album.name || album.title;
        const composer = album.composer || album.music || album.artist || null;
        const songCount = album.songCount || album.songs?.length || null;
        const target = album.id
          ? `/album/${album.id}`
          : `/search?q=${encodeURIComponent(name)}`;

        return (
          <button
            key={album.id || name}
            type="button"
            onClick={() => navigate(target)}
            className="group w-full text-left rounded-xl overflow-hidden bg-[#18181B] border border-white/[0.08] hover:border-white/20 transition-colors press focus-visible:ring-2 focus-visible:ring-[#E11D48] focus-visible:outline-none"
          >
            <div className="relative aspect-[4/5] w-full bg-[#111114] overflow-hidden">
              <img
                src={album.image || POSTER_FALLBACK}
                alt={name}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = POSTER_FALLBACK;
                }}
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/35 to-transparent"
              />
              {!album.image && (
                <Film className="absolute top-3 right-3 w-4 h-4 text-[#FB7185]/70" aria-hidden="true" />
              )}
              <div className="absolute inset-x-0 bottom-0 p-3 space-y-0.5">
                <h3 className="text-sm font-semibold text-[#FAFAFA] truncate">{name}</h3>
                {composer && (
                  <p className="text-xs text-[#A1A1AA] truncate">{composer}</p>
                )}
                {(album.year || songCount) && (
                  <p className="text-[11px] text-[#71717A] truncate">
                    {[album.year, songCount ? `${songCount} songs` : null].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </Shelf>
  );
};

export default MovieSoundtracksSection;
