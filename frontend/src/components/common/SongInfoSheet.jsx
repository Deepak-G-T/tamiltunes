import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Music, Disc, Calendar, PenTool, User, Sparkles } from 'lucide-react';
import BottomSheet from './BottomSheet';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import api from '../../services/api';

const enrichedCache = new Map();

const CreditRow = ({ icon: Icon, label, children }) => (
  <div className="flex items-start gap-3 py-2.5 border-b border-white/10 last:border-b-0">
    <Icon className="w-4 h-4 text-zinc-400 mt-0.5 flex-shrink-0" aria-hidden="true" />
    <div className="min-w-0 flex-1">
      <p className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">{label}</p>
      <div className="mt-0.5 text-sm text-white break-words">{children}</div>
    </div>
  </div>
);

/**
 * Responsive Song Info bottom sheet showing genuine normalized credits.
 * Singers and music directors are clickable and open the existing search page.
 */
const SongInfoSheet = ({ song, open, onClose }) => {
  const navigate = useNavigate();
  const [enriched, setEnriched] = useState(null);

  useEffect(() => {
    setEnriched(null);
    if (!open || !song?.id || !String(song.id).startsWith('saavn_')) {
      return undefined;
    }
    const baseMeta = normalizeSongMetadata(song);
    if (baseMeta.composer && baseMeta.lyricist && baseMeta.year && baseMeta.creditMeta) {
      return undefined;
    }
    const cacheKey = `${song.id}:${baseMeta.title}`;
    if (enrichedCache.has(cacheKey)) {
      const cached = enrichedCache.get(cacheKey);
      if (!cached?.id || cached.id === song.id) setEnriched(cached);
      return undefined;
    }
    let alive = true;
    api.get(`/music/songs/${encodeURIComponent(song.id)}?enrich=1`)
      .then(({ data }) => {
        if (!alive || !data?.success) return;
        const fetched = data.data || data.song || null;
        if (fetched && typeof fetched === 'object' && (!fetched.id || fetched.id === song.id)) {
          enrichedCache.set(cacheKey, fetched);
          setEnriched(fetched);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [open, song]);

  if (!open || !song) return null;

  const validEnriched = enriched && (!enriched.id || enriched.id === song.id) ? enriched : null;
  const mergedSong = validEnriched
    ? {
        ...song,
        composer: song.composer || validEnriched.composer,
        lyricist: song.lyricist || validEnriched.lyricist,
        year: song.year || validEnriched.year,
        album: song.album || validEnriched.album,
        movie: song.movie || validEnriched.movie,
        singers: song.singers || validEnriched.singers,
        creditMeta: validEnriched.creditMeta || song.creditMeta || null,
      }
    : song;
  const meta = normalizeSongMetadata(mergedSong);
  const renderSourceBadge = (field) => {
    const info = meta.creditMeta?.[field];
    if (!info || info.status !== 'verified_official_label') return null;
    return (
      <span
        data-testid={`song-info-verified-${field}`}
        className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-medium text-zinc-300"
      >
        Verified · {info.label || 'Official Label'}
      </span>
    );
  };
  const openCreditSearch = (query) => {
    if (!query) return;
    onClose();
    navigate(`/search?q=${encodeURIComponent(query)}`);
  };

  const renderClickableList = (names, kindLabel) => {
    if (!names || names.length === 0) {
      return <span className="text-zinc-400">Not available</span>;
    }
    return (
      <div className="flex flex-wrap gap-2 mt-1">
        {names.map((name) => (
          <button
            key={`${kindLabel}-${name}`}
            type="button"
            onClick={() => openCreditSearch(name)}
            aria-label={`Search ${kindLabel} ${name}`}
            data-testid={`song-info-credit-${kindLabel}`}
            className="min-h-11 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors text-left"
          >
            {name}
          </button>
        ))}
      </div>
    );
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Song Info"
      subtitle={meta.title}
      testId="song-info-sheet"
    >
      <div className="py-2 space-y-1">
        <CreditRow icon={Music} label="Song title">
          <span className="font-semibold" data-testid="song-info-title">
            {meta.title || 'Not available'}
          </span>
        </CreditRow>

        <CreditRow icon={User} label="Singers">
          {renderClickableList(meta.singersList, 'singer')}
        </CreditRow>

        <CreditRow icon={Sparkles} label="Music director">
          {renderClickableList(meta.composerList, 'composer')}
        </CreditRow>

        <CreditRow icon={PenTool} label="Lyricist">
          {meta.lyricist ? (
            <span data-testid="song-info-lyricist">
              {meta.lyricist}
              {renderSourceBadge('lyricist')}
            </span>
          ) : (
            <span className="text-zinc-400" data-testid="song-info-lyricist">Not available</span>
          )}
        </CreditRow>

        <CreditRow icon={Disc} label="Movie / album">
          {meta.movie || meta.album ? (
            <span data-testid="song-info-album">{meta.movie || meta.album}</span>
          ) : (
            <span className="text-zinc-400" data-testid="song-info-album">Not available</span>
          )}
        </CreditRow>

        <CreditRow icon={Calendar} label="Release year">
          {meta.year ? (
            <span data-testid="song-info-year">{meta.year}</span>
          ) : (
            <span className="text-zinc-400" data-testid="song-info-year">Not available</span>
          )}
        </CreditRow>
      </div>
    </BottomSheet>
  );
};

export default SongInfoSheet;
