import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Play,
  Trash2,
  Edit2,
  Clock,
  ListMusic,
  ArrowLeft,
  ArrowUpDown,
  Loader2,
  X
} from 'lucide-react';
import CoverImage from '../components/common/CoverImage';
import SafeImage from '../components/common/SafeImage';
import { getVerifiedSongArtwork } from '../lib/artworkResolver';
import { normalizeSongMetadata } from '../lib/songMetadata';
import Equalizer from '../components/common/Equalizer';
import { useAudio } from '../context/AudioContext';
import useCoverColor from '../hooks/useCoverColor';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import SongMoreButton from '../components/common/SongMoreButton';

const sortSongsAlphabetically = (list) =>
  [...(list || [])].sort((a, b) =>
    String(a?.title || '').localeCompare(String(b?.title || ''), undefined, { sensitivity: 'base' })
  );

const formatDuration = (seconds) => {
  if (!seconds || isNaN(seconds)) return '3:30';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

const PlaylistDetail = () => {
  const { id } = useParams();
  const importId = useLocation().state?.importId;
  const navigate = useNavigate();
  const { currentSong, isPlaying, playSong } = useAudio();
  const { user } = useAuth();

  const [playlist, setPlaylist] = useState(null);
  const coverRgb = useCoverColor(playlist?.songs?.[0]?.song?.image || playlist?.image, playlist?.id);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sortOrder, setSortOrder] = useState('az'); // 'az' | 'added'

  // Edit & Delete states
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fetchPlaylist = () => {
    setLoading(true);
    api.get(`/playlists/${id}`)
      .then(({ data }) => {
        if (data.success && data.playlist) {
          setPlaylist(data.playlist);
          setEditName(data.playlist.name);
          setEditDesc(data.playlist.description || '');
        } else {
          setError('Playlist not found');
        }
      })
      .catch((err) => {
        setError(err.response?.data?.message || 'Failed to fetch playlist.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchPlaylist();
  }, [id, importId]);

  const handlePlayAll = () => {
    if (!playlist?.songs || playlist.songs.length === 0) return;
    const rawList = playlist.songs.map((ps) => ps.song || ps);
    const ordered = sortOrder === 'az' ? sortSongsAlphabetically(rawList) : rawList;
    playSong(ordered[0], ordered, {
      type: 'playlist',
      id: playlist.id,
      label: playlist.name || 'Playlist',
    });
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editName.trim()) return;
    setActionError('');

    try {
      const { data } = await api.put(`/playlists/${id}`, {
        name: editName.trim(),
        description: editDesc.trim()
      });
      if (data.success) {
        setPlaylist((prev) => ({
          ...prev,
          name: editName.trim(),
          description: editDesc.trim()
        }));
        setIsEditing(false);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || 'Failed to update playlist.');
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setActionError('');
    try {
      const { data } = await api.delete(`/playlists/${id}`);
      if (data.success) {
        navigate('/favorites');
      }
    } catch (err) {
      setActionError(err.response?.data?.message || 'Failed to delete playlist.');
      setConfirmDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const handleRemoveSong = async (songId, e) => {
    e?.stopPropagation?.();
    setActionError('');
    try {
      const { data } = await api.delete(`/playlists/${id}/songs/${songId}`);
      if (data.success) {
        setPlaylist((prev) => ({
          ...prev,
          songs: prev.songs.filter((s) => (s.songId || s.id) !== songId)
        }));
      }
    } catch (err) {
      setActionError(err.response?.data?.message || 'Failed to remove song.');
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center text-zinc-400 gap-3">
        <Loader2 className="w-8 h-8 text-brand-500 animate-spin" />
        <p className="text-xs">Loading playlist...</p>
      </div>
    );
  }

  if (error || !playlist) {
    return (
      <div className="py-16 text-center space-y-4">
        <p className="text-sm text-zinc-400">{error || 'Playlist not found.'}</p>
        <button
          onClick={() => navigate('/favorites')}
          className="px-4 py-2 bg-zinc-800 text-white rounded-lg text-xs font-semibold hover:bg-zinc-700"
        >
          View Library
        </button>
      </div>
    );
  }

  const unavailable = playlist.sourceTracks?.filter(t => !t.songId) || [];
  const rawSongsList = (playlist.songs || []).map((item) => item.song || item);
  const songsList = sortOrder === 'az' ? sortSongsAlphabetically(rawSongsList) : rawSongsList;
  const isOwner = Boolean(user?.id && (playlist.userId === user.id || playlist.user?.id === user.id));

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      <button
        onClick={() => navigate(-1)}
        className="min-h-11 inline-flex items-center gap-2 text-xs font-semibold text-zinc-400 hover:text-white transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back</span>
      </button>

      {actionError && (
        <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200 flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} aria-label="Dismiss error" className="p-1 text-rose-300 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Playlist Header */}
      <div style={{ '--cover-rgb': coverRgb }} className="flex flex-col md:flex-row items-center md:items-end gap-6 cover-wash-strong -mx-4 md:-mx-6 -mt-4 px-4 md:px-6 pt-10 pb-6">
        <div className="w-44 h-44 sm:w-52 sm:h-52 rounded-md overflow-hidden shadow-[0_16px_48px_rgba(0,0,0,0.6)] flex-shrink-0 bg-gradient-to-tr from-zinc-900 to-rose-950 flex items-center justify-center">
          {songsList[0]?.image || playlist.image ? (
            <CoverImage src={songsList[0]?.image || playlist.image} alt={playlist.name} className="w-full h-full object-cover" />
          ) : (
            <ListMusic className="w-20 h-20 text-brand-400/80" />
          )}
        </div>

        <div className="flex-1 text-center md:text-left space-y-2">
          <span className="text-xs font-bold text-white">
            Playlist
          </span>
          <h1 className="text-3xl sm:text-6xl font-black text-white tracking-tight leading-tight">
            {playlist.name}
          </h1>
          {playlist.description && (
            <p className="text-sm text-zinc-300">
              {playlist.description}
            </p>
          )}
          <p className="text-xs text-zinc-400">
            Created by {playlist.user?.name || 'You'} • {songsList.length + unavailable.length} songs
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
            {songsList.length > 0 && (
              <button
                onClick={handlePlayAll}
                className="px-8 py-3 rounded-full bg-brand-500 hover:bg-brand-400 text-black text-sm font-bold flex items-center gap-2 shadow-lg shadow-brand-600/30 hover:scale-105 active:scale-95 transition-all"
              >
                <Play className="w-4 h-4 fill-black" />
                <span>Play All</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSortOrder((prev) => (prev === 'az' ? 'added' : 'az'))}
              aria-label={`Sort songs: ${sortOrder === 'az' ? 'A to Z' : 'Recently added'}`}
              data-testid="playlist-sort-toggle"
              className="min-h-11 px-3.5 py-2.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>{sortOrder === 'az' ? 'A–Z' : 'Added order'}</span>
            </button>

            <button
              onClick={() => setIsEditing(!isEditing)}
              className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors"
              title="Edit playlist name & description"
              aria-label="Edit playlist"
            >
              <Edit2 className="w-4 h-4" />
            </button>

            <button
              onClick={() => setConfirmDeleteOpen(true)}
              className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-full bg-zinc-800 hover:bg-rose-950 text-zinc-300 hover:text-rose-400 transition-colors"
              title="Delete playlist"
              aria-label="Delete playlist"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Inline Editing Form */}
      {isEditing && (
        <form onSubmit={handleUpdate} className="p-4 rounded-xl bg-surface-2 border border-zinc-700/80 space-y-3 max-w-lg">
          <h3 className="text-sm font-bold text-white">Edit Playlist Details</h3>
          <input
            type="text"
            required
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-white focus:outline-none focus:border-brand-500"
            placeholder="Playlist name"
          />
          <textarea
            rows={2}
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-white focus:outline-none focus:border-brand-500 resize-none"
            placeholder="Optional description"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-400 text-black text-xs font-semibold"
            >
              Save Changes
            </button>
          </div>
        </form>
      )}

      {/* Songs Table */}
      <div className="space-y-1">
        <div className="grid grid-cols-12 px-4 py-2 text-[11px] uppercase tracking-wider font-semibold text-zinc-500 border-b border-white/10">
          <div className="col-span-1">#</div>
          <div className="col-span-6 sm:col-span-7">Title</div>
          <div className="col-span-3 sm:col-span-2 hidden sm:block">Album</div>
          <div className="col-span-5 sm:col-span-2 text-right flex items-center justify-end gap-1">
            <Clock className="w-3.5 h-3.5" />
          </div>
        </div>

        {unavailable.length > 0 && (
          <section className="space-y-2 p-3 text-xs text-zinc-400">
            <h3>Unavailable for playback · No catalog match</h3>
            {unavailable.map(track => (
              <a key={track.url} href={track.url} target="_blank" rel="noreferrer" className="block hover:underline">
                {track.title} · {track.artist} ↗
              </a>
            ))}
          </section>
        )}
        {songsList.length === 0 && !unavailable.length ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-zinc-400 text-xs">
              This playlist has no songs yet. Search for Tamil songs and add them here!
            </p>
            <button
              type="button"
              onClick={() => navigate('/search')}
              className="min-h-11 px-5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
            >
              Browse & Search Songs
            </button>
          </div>
        ) : (
          songsList.map((song, idx) => {
            const isThisSong = currentSong?.id === song.id;
            const meta = normalizeSongMetadata(song);
            const verifiedArt = getVerifiedSongArtwork(song);

            return (
              <div
                key={song.id || idx}
                onClick={() => playSong(song, songsList, {
                type: 'playlist',
                id: playlist.id,
                label: playlist.name || 'Playlist',
              })}
                className={`grid grid-cols-12 items-center px-4 py-3 rounded-md hover:bg-white/10 cursor-pointer group transition-colors ${
                  isThisSong ? 'bg-white/10 text-brand-400' : 'text-zinc-300'
                }`}
              >
                <div className="col-span-1 text-xs text-zinc-500 group-hover:hidden">
                  {isThisSong && isPlaying ? <Equalizer /> : idx + 1}
                </div>
                <div className="col-span-1 hidden group-hover:block">
                  <Play className="w-4 h-4 text-brand-400 fill-brand-400" />
                </div>

                <div className="col-span-6 sm:col-span-7 min-w-0 pr-2 flex items-center gap-3">
                  <SafeImage src={verifiedArt} alt="" className="w-9 h-9 rounded object-cover flex-shrink-0 bg-surface-3" />
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold truncate ${isThisSong ? 'text-brand-400' : 'text-white'}`}>
                      {meta.title || song.title}
                    </p>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {meta.artist}
                    </p>
                  </div>
                </div>

                <div className="col-span-3 sm:col-span-2 hidden sm:block text-xs text-zinc-400 truncate">
                  {meta.album || 'Tamil Single'}
                </div>

                <div className="col-span-5 sm:col-span-2 flex items-center justify-end gap-3 text-xs text-zinc-400">
                  {isOwner && (
                    <button
                      onClick={(e) => handleRemoveSong(song.id, e)}
                      title="Remove from playlist"
                      className="opacity-0 group-hover:opacity-100 hover:text-rose-400 transition-opacity p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  <SongMoreButton song={song} onRemoveFromPlaylist={isOwner ? () => handleRemoveSong(song.id) : undefined} />
                  <span className="font-mono text-[11px] tabular-nums">
                    {formatDuration(song.duration)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Delete confirmation dialog */}
      {confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center playlist-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-playlist-title"
          onKeyDown={(e) => { if (e.key === 'Escape' && !deleting) setConfirmDeleteOpen(false); }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-surface-2 border border-white/10 p-5 space-y-4 shadow-2xl">
            <div className="space-y-1.5">
              <h2 id="delete-playlist-title" className="text-base font-bold text-white">Delete playlist?</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                "{playlist.name}" will be permanently deleted. Your favourite songs and listening history will not be affected.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="min-h-11 px-4 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="min-h-11 px-5 rounded-full bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-bold text-white transition-colors"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PlaylistDetail;
