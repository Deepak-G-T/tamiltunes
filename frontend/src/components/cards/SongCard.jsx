import React, { memo, useMemo, useState } from 'react';
import { Play, Pause, Heart, Plus, MoreHorizontal, Video, ChevronDown, ChevronUp } from 'lucide-react';
import { useAudio } from '../../context/AudioContext';
import Equalizer from '../common/Equalizer';
import { useSongActions } from '../common/SongActionsSheet';
import { useLongPress } from '../../hooks/useLongPress';
import { haptic } from '../../lib/haptics';
import { isCompilation } from '../../lib/songIdentity';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import { getVerifiedSongArtwork } from '../../lib/artworkResolver';

const OTHER_VERSIONS_LIMIT = 5;

/** Orders otherVersions (original/album releases first, then by playCount desc) and puts generic compilations + >5 overflow behind "Show more". */
export function partitionOtherVersions(otherVersions = [], limit = OTHER_VERSIONS_LIMIT) {
  if (!Array.isArray(otherVersions) || otherVersions.length === 0) {
    return { visible: [], hidden: [], all: [] };
  }
  const sorted = [...otherVersions].sort((a, b) => {
    const ca = isCompilation(a) ? 1 : 0;
    const cb = isCompilation(b) ? 1 : 0;
    if (ca !== cb) return ca - cb;
    const pa = Number(a.playCount) || 0;
    const pb = Number(b.playCount) || 0;
    if (pa !== pb) return pb - pa;
    const playA = a.isPlayable !== false && Boolean(a.streamUrl) ? 1 : 0;
    const playB = b.isPlayable !== false && Boolean(b.streamUrl) ? 1 : 0;
    return playB - playA;
  });

  const nonCompilations = sorted.filter((v) => !isCompilation(v));
  const compilations = sorted.filter((v) => isCompilation(v));
  const visible = nonCompilations.length > 0
    ? nonCompilations.slice(0, limit)
    : sorted.slice(0, limit);
  const hidden = nonCompilations.length > 0
    ? [...nonCompilations.slice(limit), ...compilations]
    : sorted.slice(limit);

  return { visible, hidden, all: sorted };
}

const MUSIC_COVER_FALLBACK = "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 300'%3E%3Cdefs%3E%3ClinearGradient id='bg' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%23271219'/%3E%3Cstop offset='50%25' stop-color='%2318181b'/%3E%3Cstop offset='100%25' stop-color='%2309090b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='300' height='300' rx='16' fill='url(%23bg)'/%3E%3Ccircle cx='150' cy='150' r='60' fill='%23e11d48' opacity='0.22'/%3E%3Cpath d='M135 180V120l50-14v54m-50 0a16 16 0 11-32 0 16 16 0 0132 0zm50-14a16 16 0 11-32 0 16 16 0 0132 0z' stroke='%23fb7185' stroke-width='6' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

const formatSourceLabel = (song, meta) => {
  const raw = String(meta?.provider || song?.provider || '').toLowerCase().trim();
  const id = String(song?.id || '').toLowerCase();
  if (raw === 'jiosaavn' || id.startsWith('saavn_')) return 'JioSaavn';
  if (raw === 'itunes' || id.startsWith('itunes_')) return 'iTunes Preview';
  if (raw === 'youtube' || song?.source === 'youtube' || id.startsWith('yt_')) return 'YouTube';
  if (raw === 'local' || song?.source === 'local' || id.startsWith('local_')) return 'Local';
  return null;
};

const formatLangLabel = (lang) => {
  const l = String(lang || '').toLowerCase().trim();
  if (!l || l === 'unknown') return 'Other';
  return l.charAt(0).toUpperCase() + l.slice(1);
};

/** `radio`: playing this card starts a radio from the song instead of following `playlist` (used for search results). */
const SongCard = ({ song, playlist, radio = false, showLanguage = false, onAddToPlaylist, onToggleFavorite, isFavorite }) => {
  const meta = normalizeSongMetadata(song);
  const sourceLabel = formatSourceLabel(song, meta);
  const actions = useSongActions();
  const queueFor = radio ? null : playlist;
  const playable = song.isPlayable !== false && Boolean(song.streamUrl || song.source === 'youtube' || song.videoId);
  const [showVersions, setShowVersions] = useState(false);
  const [showAllVersions, setShowAllVersions] = useState(false);
  const { visible: visibleVersions, hidden: hiddenVersions, all: allVersions } = useMemo(
    () => partitionOtherVersions(song.otherVersions),
    [song.otherVersions]
  );
  const { handlers, guardClick } = useLongPress(() => {
    if (!playable) return;
    haptic(15);
    actions.open(song, { onAddToPlaylist });
  });
  const { currentSong, isPlaying, playSong, togglePlay } = useAudio();
  const isCurrent = currentSong?.id === song.id;

  const handlePlayClick = (e) => {
    e.stopPropagation();
    if (!playable) return;
    if (isCurrent) {
      togglePlay();
    } else {
      playSong(song, queueFor);
    }
  };

  return (
    <div
      onClick={guardClick(() => {
        if (playable && !isCurrent) playSong(song, queueFor);
      })}
      {...handlers}
      className={`group relative bg-surface-2 hover:bg-surface-4 p-3 md:p-4 rounded-card transition-colors duration-300 select-none ${
        playable ? 'cursor-pointer press lift' : 'opacity-60 cursor-not-allowed'
      }`}
    >
      {/* Artwork */}
      <div className="relative aspect-square w-full rounded-md overflow-hidden mb-3 md:mb-4 bg-surface-3 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
        <img
          key={song.id}
          src={getVerifiedSongArtwork(song) || MUSIC_COVER_FALLBACK}
          alt={song.title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = MUSIC_COVER_FALLBACK;
          }}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/55 to-transparent opacity-80 md:opacity-0 md:group-hover:opacity-100 transition-opacity" />

        {/* More / add-to-playlist: always visible on touch, on hover on desktop */}
        <div
          className="absolute top-1.5 right-1.5 flex items-center gap-1 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => actions.open(song, { onAddToPlaylist })}
            title="More actions"
            aria-label={`More actions for ${song.title}`}
            aria-haspopup="dialog"
            className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 flex items-center justify-center text-white transition-colors"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {onAddToPlaylist && (
            <button
              type="button"
              onClick={() => onAddToPlaylist(song)}
              title="Add to playlist"
              aria-label="Add to playlist"
              className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 flex items-center justify-center text-white transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Play button: slides up on hover (desktop), always shown for the current song */}
        {playable ? (
          <button
            onClick={handlePlayClick}
            title={isCurrent && isPlaying ? 'Pause' : 'Play'}
            aria-label={isCurrent && isPlaying ? `Pause ${song.title}` : `Play ${song.title}`}
            className={`absolute bottom-2 right-2 w-11 h-11 rounded-full bg-brand-500 hover:bg-brand-400 text-black flex items-center justify-center shadow-[0_8px_16px_rgba(0,0,0,0.5)] transition-all duration-300 hover:scale-105 ${
              isCurrent
                ? 'opacity-100 translate-y-0'
                : 'md:opacity-0 md:translate-y-2 md:group-hover:opacity-100 md:group-hover:translate-y-0'
            }`}
          >
            {isCurrent && isPlaying ? <Pause className="w-5 h-5 fill-black" /> : <Play className="w-5 h-5 ml-0.5 fill-black" />}
          </button>
        ) : (
          <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[11px] font-semibold text-zinc-300">
            Not available
          </span>
        )}
      </div>

      {/* Info */}
      <div className="min-w-0">
        <div className="flex items-center gap-1 min-w-0">
          {isCurrent && isPlaying && <Equalizer />}
          {song.videoId && <Video className="w-3.5 h-3.5 flex-shrink-0 text-zinc-300" role="img" aria-label="Has a video" data-testid="song-video-icon" />}
          <h3 className={`flex-1 min-w-0 text-sm font-bold truncate ${isCurrent ? 'text-brand-400' : 'text-white'}`}>
            {meta.title}
          </h3>
          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(song);
              }}
              title={isFavorite ? 'Remove from favourites' : 'Add to favourites'}
              aria-label={isFavorite ? `Remove ${song.title} from favourites` : `Add ${song.title} to favourites`}
              aria-pressed={Boolean(isFavorite)}
              className="w-11 h-11 -mr-2 -my-1.5 flex-shrink-0 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors"
            >
              <Heart
                className={`w-4 h-4 ${isFavorite ? 'fill-brand-500 text-brand-500' : 'text-zinc-300'}`}
              />
            </button>
          )}
        </div>
        <p className="text-[13px] text-zinc-400 line-clamp-2 mt-1 leading-snug">
          {meta.singers || meta.artist || song.subtitle}
        </p>
        {(meta.movie || meta.album) && (meta.movie || meta.album) !== meta.title && (
          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
            {meta.movie || meta.album}
          </p>
        )}
        {(song.videoId || sourceLabel || (showLanguage && song.language)) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {song.videoId && (
              <span
                data-testid="song-video-badge"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-[10px] font-semibold text-rose-300 tracking-wide"
              >
                <Video className="w-2.5 h-2.5 text-rose-400" aria-hidden="true" />
                <span>Video</span>
              </span>
            )}
            {sourceLabel && (
              <span
                data-testid="song-source-badge"
                className="inline-block px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-medium text-zinc-400 tracking-wide"
              >
                {sourceLabel}
              </span>
            )}
            {showLanguage && song.language && (
              <span
                data-testid="song-language-badge"
                className="inline-block px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-semibold text-zinc-300 tracking-wide"
              >
                {formatLangLabel(song.language)}
              </span>
            )}
          </div>
        )}
        {!playable && (
          <p className="text-[11px] text-zinc-500 mt-1">Not available</p>
        )}
        {Array.isArray(song.otherVersions) && song.otherVersions.length > 0 && (
          <div className="mt-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setShowVersions((v) => !v)}
              className="text-[11px] font-semibold text-brand-400 hover:text-brand-300 inline-flex items-center gap-1"
            >
              <span>Other versions ({song.otherVersions.length})</span>
              {showVersions ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            {showVersions && (
              <div className="mt-1.5 border-t border-white/10 pt-1.5">
                <ul className="space-y-1">
                  {(showAllVersions ? allVersions : visibleVersions).map((ver) => {
                    const verPlayable = ver.isPlayable !== false && Boolean(ver.streamUrl);
                    return (
                      <li key={ver.id} className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!verPlayable}
                          onClick={() => verPlayable && playSong(ver, queueFor)}
                          className={`flex-1 min-w-0 text-left text-[11px] px-2 py-1 rounded transition-colors truncate ${
                            verPlayable
                              ? 'text-zinc-300 hover:bg-white/10 hover:text-white'
                              : 'text-zinc-500 cursor-not-allowed'
                          }`}
                        >
                          <span>{ver.album || ver.title}</span>
                          {ver.language && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded bg-white/10 text-[10px] font-semibold text-zinc-300">
                              {formatLangLabel(ver.language)}
                            </span>
                          )}
                          {!verPlayable ? ' (Not available)' : ''}
                        </button>
                        {onAddToPlaylist && verPlayable && (
                          <button
                            type="button"
                            onClick={() => onAddToPlaylist(ver)}
                            title="Add to playlist"
                            aria-label={`Add ${ver.title} (${ver.album || 'version'}) to playlist`}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 flex-shrink-0 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {hiddenVersions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllVersions((v) => !v)}
                    className="mt-1 text-[11px] font-medium text-zinc-400 hover:text-white px-2 py-0.5 transition-colors"
                  >
                    {showAllVersions ? 'Show less' : `Show more (${hiddenVersions.length})`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default memo(SongCard);
