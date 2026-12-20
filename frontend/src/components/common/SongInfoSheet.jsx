import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Music, Disc, Calendar, PenTool, User, Sparkles } from 'lucide-react';
import BottomSheet from './BottomSheet';
import { normalizeSongMetadata } from '../../lib/songMetadata';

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
  if (!open || !song) return null;

  const meta = normalizeSongMetadata(song);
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
            <span data-testid="song-info-lyricist">{meta.lyricist}</span>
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
            <span className="text-zinc-500" data-testid="song-info-year">Not available</span>
          )}
        </CreditRow>
      </div>
    </BottomSheet>
  );
};

export default SongInfoSheet;
