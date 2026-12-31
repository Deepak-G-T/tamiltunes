import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ListMusic,
  Heart,
  History as HistoryIcon,
  Upload,
  Plus,
  Search,
  LayoutGrid,
  List,
  Play,
  Shuffle,
  Trash2,
  Pencil,
  Radio,
  Video,
  Music2,
  Loader2,
  AlertCircle,
  Check,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAudio } from '../context/AudioContext';
import api from '../services/api';
import ImportFlow from '../components/import/ImportFlow';
import { isImportedPlaylist } from '../lib/importReviewState';

const FALLBACK_ART = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#27272a"/><circle cx="40" cy="40" r="16" fill="#52525b"/></svg>'
);

const FROM_CUE_RE = /\(\s*from\s+["']?[^)"']+["']?\s*\)|\[\s*from\s+["']?[^\]"']+["']?\s*\]|\s*-\s*from\s+["']?[^"']+["']?$/gi;

function clientSongGroupKey(song) {
  if (!song) return '';
  const title = String(song.title || '')
    .replace(FROM_CUE_RE, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const artist = String(song.artist || song.singers || '')
    .toLowerCase()
    .split(/[,&/;]+/)
    .map((a) => a.trim())
    .filter(Boolean)
    .sort()
    .join('|');
  return title ? `${title}@@${artist}` : (song.id || '');
}

function dedupeSongsByGroup(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const song = item?.song || item;
    if (!song) continue;
    const key = clientSongGroupKey(song);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

const PlaylistMosaic = ({ songs = [] }) => {
  const imgs = songs.map((ps) => ps?.song?.image || ps?.image).filter(Boolean).slice(0, 4);
  if (imgs.length === 0) {
    return (
      <div className="w-full aspect-square rounded-lg bg-zinc-800 flex items-center justify-center">
        <ListMusic className="w-8 h-8 text-zinc-500" aria-hidden="true" />
      </div>
    );
  }
  if (imgs.length < 4) {
    return (
      <img
        src={imgs[0]}
        alt=""
        referrerPolicy="no-referrer"
        onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_ART; }}
        className="w-full aspect-square rounded-lg object-cover bg-zinc-800"
      />
    );
  }
  return (
    <div className="w-full aspect-square rounded-lg overflow-hidden grid grid-cols-2 grid-rows-2 bg-zinc-800">
      {imgs.map((src, i) => (
        <img
          key={`${src}_${i}`}
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_ART; }}
          className="w-full h-full object-cover"
        />
      ))}
    </div>
  );
};

const SkeletonGrid = () => (
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-busy="true" aria-label="Loading library">
    {[1, 2, 3, 4].map((i) => (
      <div key={i} className="rounded-xl bg-white/5 h-28 animate-pulse" />
    ))}
  </div>
);

const Library = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { playSong, playQueue, toggleShuffle, startRadio } = useAudio() || {};

  const [activeTab, setActiveTab] = useState('playlists'); // playlists | liked | history | imported
  const [sortBy, setSortBy] = useState('recent'); // recent | az | artist
  const [filterText, setFilterText] = useState('');
  const [viewMode, setViewMode] = useState('grid'); // grid | list

  const [playlists, setPlaylists] = useState([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistsError, setPlaylistsError] = useState('');

  const [liked, setLiked] = useState([]);
  const [likedTotal, setLikedTotal] = useState(0);
  const [likedHasMore, setLikedHasMore] = useState(false);
  const [likedLoading, setLikedLoading] = useState(false);
  const [likedError, setLikedError] = useState('');

  const [history, setHistory] = useState([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  // Playlist create / rename / in-page delete confirm
  const [creatingName, setCreatingName] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [videoMode, setVideoMode] = useState(false);

  const LIMIT = 30;

  const fetchPlaylists = useCallback(async () => {
    if (!isAuthenticated) return;
    setPlaylistsLoading(true);
    setPlaylistsError('');
    try {
      const { data } = await api.get('/playlists', { params: { limit: 100, offset: 0 } });
      setPlaylists(data?.items || data?.playlists || []);
    } catch {
      setPlaylistsError('Could not load playlists.');
    } finally {
      setPlaylistsLoading(false);
    }
  }, [isAuthenticated]);

  const fetchLiked = useCallback(async (offset = 0, append = false) => {
    if (!isAuthenticated) return;
    setLikedLoading(true);
    setLikedError('');
    try {
      const { data } = await api.get('/favorites', { params: { limit: LIMIT, offset } });
      const raw = data?.items || data?.favorites || [];
      setLiked((prev) => dedupeSongsByGroup(append ? [...prev, ...raw] : raw));
      setLikedTotal(data?.total ?? raw.length + offset);
      setLikedHasMore(Boolean(data?.hasMore));
    } catch {
      setLikedError('Could not load liked songs.');
    } finally {
      setLikedLoading(false);
    }
  }, [isAuthenticated]);

  const fetchHistory = useCallback(async (offset = 0, append = false) => {
    if (!isAuthenticated) return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const { data } = await api.get('/history', { params: { limit: LIMIT, offset } });
      const raw = data?.items || data?.history || [];
      setHistory((prev) => dedupeSongsByGroup(append ? [...prev, ...raw] : raw));
      setHistoryTotal(data?.total ?? raw.length + offset);
      setHistoryHasMore(Boolean(data?.hasMore));
    } catch {
      setHistoryError('Could not load listening history.');
    } finally {
      setHistoryLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    fetchPlaylists();
    fetchLiked(0, false);
    fetchHistory(0, false);
  }, [isAuthenticated, fetchPlaylists, fetchLiked, fetchHistory]);

  const handleCreatePlaylist = async (e) => {
    e.preventDefault();
    const name = creatingName.trim();
    if (!name) return;
    try {
      await api.post('/playlists', { name });
      setCreatingName('');
      setShowCreate(false);
      fetchPlaylists();
    } catch {
      setPlaylistsError('Could not create playlist.');
    }
  };

  const handleRenamePlaylist = async (id) => {
    const name = renameValue.trim();
    if (!name) return;
    try {
      await api.put(`/playlists/${id}`, { name });
      setRenamingId(null);
      setRenameValue('');
      fetchPlaylists();
    } catch {
      setPlaylistsError('Could not rename playlist.');
    }
  };

  const handleDeletePlaylist = async (id) => {
    try {
      await api.delete(`/playlists/${id}`);
      setConfirmDeleteId(null);
      fetchPlaylists();
    } catch {
      setPlaylistsError('Could not delete playlist.');
    }
  };

  const handleRemovePlaylistSong = async (playlistId, songId) => {
    try {
      await api.delete(`/playlists/${playlistId}/songs/${songId}`);
      fetchPlaylists();
    } catch {
      setPlaylistsError('Could not remove song from playlist.');
    }
  };

  const playPlaylistSongs = (pl, shuffle = false) => {
    const songs = (pl?.songs || []).map((ps) => ps?.song || ps).filter(Boolean);
    if (songs.length === 0) return;
    const queue = shuffle ? [...songs].sort(() => Math.random() - 0.5) : songs;
    if (typeof playQueue === 'function') {
      playQueue(queue, 0);
    } else if (typeof playSong === 'function') {
      playSong(queue[0], queue);
    }
    if (shuffle && typeof toggleShuffle === 'function') toggleShuffle();
  };

  const filterSortList = useCallback((items, type) => {
    const q = filterText.trim().toLowerCase();
    let list = [...items];
    if (q) {
      list = list.filter((it) => {
        if (type === 'playlist') {
          return String(it.name || '').toLowerCase().includes(q)
            || String(it.description || '').toLowerCase().includes(q);
        }
        const s = it?.song || it;
        return String(s?.title || '').toLowerCase().includes(q)
          || String(s?.artist || '').toLowerCase().includes(q);
      });
    }
    if (sortBy === 'az') {
      list.sort((a, b) => {
        const ta = type === 'playlist' ? (a.name || '') : ((a?.song || a)?.title || '');
        const tb = type === 'playlist' ? (b.name || '') : ((b?.song || b)?.title || '');
        return ta.localeCompare(tb);
      });
    } else if (sortBy === 'artist') {
      list.sort((a, b) => {
        const aa = type === 'playlist' ? (a?.songs?.[0]?.song?.artist || '') : ((a?.song || a)?.artist || '');
        const ab = type === 'playlist' ? (b?.songs?.[0]?.song?.artist || '') : ((b?.song || b)?.artist || '');
        return aa.localeCompare(ab);
      });
    }
    return list;
  }, [filterText, sortBy]);

  const importedPlaylists = useMemo(() => playlists.filter(isImportedPlaylist), [playlists]);
  const visiblePlaylists = useMemo(() => filterSortList(playlists, 'playlist'), [playlists, filterSortList]);
  const visibleImported = useMemo(() => filterSortList(importedPlaylists, 'playlist'), [importedPlaylists, filterSortList]);
  const visibleLiked = useMemo(() => filterSortList(liked, 'song'), [liked, filterSortList]);
  const visibleHistory = useMemo(() => filterSortList(history, 'song'), [history, filterSortList]);

  if (!isAuthenticated) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4" data-testid="library-logged-out">
        <ListMusic className="w-12 h-12 text-zinc-500 mx-auto" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-white">Your Library</h1>
        <p className="text-sm text-zinc-400">Sign in to access your playlists, liked songs, history, and imports.</p>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="min-h-11 px-6 rounded-full bg-brand-500 text-black font-bold text-sm"
        >
          Sign in
        </button>
      </div>
    );
  }

  const tabs = [
    { id: 'playlists', label: 'Playlists', count: playlists.length, icon: ListMusic },
    { id: 'liked', label: 'Liked Songs', count: likedTotal || liked.length, icon: Heart },
    { id: 'history', label: 'History', count: historyTotal || history.length, icon: HistoryIcon },
    { id: 'imported', label: 'Imported', count: importedPlaylists.length, icon: Upload },
  ];

  const renderPlaylistCard = (pl) => {
    const songs = pl.songs || [];
    return (
      <div
        key={pl.id}
        data-testid={`playlist-card-${pl.id}`}
        className={`rounded-xl border border-white/10 bg-surface-2 p-3 flex ${viewMode === 'list' ? 'flex-row items-center gap-3' : 'flex-col gap-3'}`}
      >
        <button
          type="button"
          aria-label={`Open playlist ${pl.name}`}
          onClick={() => navigate(`/playlist/${pl.id}`)}
          className={viewMode === 'list' ? 'w-16 flex-shrink-0' : 'w-full'}
        >
          <PlaylistMosaic songs={songs} />
        </button>
        <div className="min-w-0 flex-1 space-y-1">
          {renamingId === pl.id ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="Rename playlist"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="min-h-11 flex-1 min-w-0 rounded-lg bg-zinc-950 border border-white/20 px-2.5 text-sm text-white"
              />
              <button type="button" aria-label="Save name" onClick={() => handleRenamePlaylist(pl.id)} className="w-11 h-11 inline-flex items-center justify-center rounded-lg bg-emerald-500 text-black">
                <Check className="w-4 h-4" />
              </button>
              <button type="button" aria-label="Cancel rename" onClick={() => setRenamingId(null)} className="w-11 h-11 inline-flex items-center justify-center rounded-lg bg-white/10 text-zinc-200">
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <p className="text-sm font-bold text-white truncate">{pl.name}</p>
          )}
          <p className="text-xs text-zinc-400">{songs.length} song{songs.length === 1 ? '' : 's'}</p>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              aria-label={`Play ${pl.name}`}
              onClick={() => playPlaylistSongs(pl, false)}
              disabled={songs.length === 0}
              className="min-h-11 px-3 rounded-full bg-brand-500 text-black text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" /> Play
            </button>
            <button
              type="button"
              aria-label={`Shuffle ${pl.name}`}
              onClick={() => playPlaylistSongs(pl, true)}
              disabled={songs.length === 0}
              className="min-h-11 px-3 rounded-full bg-white/10 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" /> Shuffle
            </button>
            <button
              type="button"
              aria-label={`Rename ${pl.name}`}
              onClick={() => { setRenamingId(pl.id); setRenameValue(pl.name); }}
              className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-white/5 hover:bg-white/15 text-zinc-300"
            >
              <Pencil className="w-4 h-4" aria-hidden="true" />
            </button>
            {confirmDeleteId === pl.id ? (
              <div className="flex items-center gap-1" role="group" aria-label={`Confirm delete ${pl.name}`}>
                <button
                  type="button"
                  data-testid={`confirm-delete-${pl.id}`}
                  onClick={() => handleDeletePlaylist(pl.id)}
                  className="min-h-11 px-3 rounded-full bg-rose-600 text-white text-xs font-bold"
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="min-h-11 px-2.5 rounded-full bg-white/10 text-zinc-200 text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Delete ${pl.name}`}
                onClick={() => setConfirmDeleteId(pl.id)}
                className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-white/5 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {viewMode === 'list' && songs.length > 0 && (
            <div className="pt-2 space-y-1">
              {songs.slice(0, 3).map((ps) => {
                const s = ps?.song || ps;
                return (
                  <div key={s.id} className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="truncate">{s.title}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${s.title} from ${pl.name}`}
                      onClick={() => handleRemovePlaylistSong(pl.id, s.id)}
                      className="min-h-11 min-w-11 inline-flex items-center justify-center text-zinc-500 hover:text-rose-300"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderSongRow = (item) => {
    const song = item?.song || item;
    if (!song) return null;
    const albumDisplay = (song.albumStatus === 'verified' || song.albumStatus === 'verified_film') ? (song.albumDisplay || '') : '';
    return (
      <div
        key={`${song.id}_${item.id || ''}`}
        className={`rounded-xl border border-white/10 bg-surface-2 p-2.5 flex ${viewMode === 'grid' ? 'flex-col gap-2' : 'flex-row items-center gap-3'}`}
      >
        <div className={`flex items-center gap-3 min-w-0 ${viewMode === 'grid' ? 'w-full' : 'flex-1'}`}>
          <img
            src={song.image || FALLBACK_ART}
            alt=""
            referrerPolicy="no-referrer"
            onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_ART; }}
            className="w-12 h-12 rounded-md object-cover bg-zinc-800 flex-shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white truncate">{song.title}</p>
            <p className="text-xs text-zinc-400 truncate">
              {song.artist}{albumDisplay ? ` · ${albumDisplay}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            aria-label={`Play ${song.title}`}
            onClick={() => playSong && playSong(song, [song])}
            className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-brand-500 text-black"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
          </button>
          {typeof startRadio === 'function' && (
            <button
              type="button"
              aria-label={`Start radio from ${song.title}`}
              onClick={() => startRadio(song)}
              className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-white/10 text-zinc-200 hover:bg-white/20"
            >
              <Radio className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 pb-36 space-y-5" data-testid="library-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-white">Your Library</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={videoMode ? 'Switch to Audio mode' : 'Switch to Video mode'}
            aria-pressed={videoMode}
            onClick={() => setVideoMode((v) => !v)}
            className={`min-h-11 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 ${
              videoMode ? 'bg-brand-500 text-black' : 'bg-white/10 text-zinc-200'
            }`}
          >
            <Video className="w-4 h-4" aria-hidden="true" />
            {videoMode ? 'Video' : 'Audio'}
          </button>
          <button
            type="button"
            aria-label="Create playlist"
            onClick={() => setShowCreate((v) => !v)}
            className="min-h-11 px-4 rounded-full bg-brand-500 text-black text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> New
          </button>
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreatePlaylist} className="flex items-center gap-2 rounded-xl border border-white/10 bg-surface-2 p-3">
          <input
            type="text"
            aria-label="New playlist name"
            placeholder="Playlist name"
            maxLength={100}
            value={creatingName}
            onChange={(e) => setCreatingName(e.target.value)}
            className="min-h-11 flex-1 min-w-0 rounded-lg bg-zinc-950 border border-white/10 px-3 text-sm text-white"
          />
          <button type="submit" className="min-h-11 px-4 rounded-full bg-brand-500 text-black text-xs font-bold">
            Create
          </button>
        </form>
      )}

      {/* Tabs */}
      <div role="tablist" aria-label="Library sections" className="flex items-center gap-2 overflow-x-auto pb-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`library-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-11 px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap inline-flex items-center gap-1.5 flex-shrink-0 ${
                active ? 'bg-brand-500 text-black' : 'bg-white/10 text-zinc-200 hover:bg-white/15'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
              <span className={`px-1.5 py-0.5 rounded-full text-[11px] ${active ? 'bg-black/20' : 'bg-white/10'}`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter, Sort, View toggle */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter in library"
            placeholder="Filter in library..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-full min-h-11 pl-9 pr-3 rounded-full bg-surface-2 border border-white/10 text-sm text-white placeholder-zinc-500"
          />
        </div>
        <select
          aria-label="Sort library"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="min-h-11 px-3 rounded-full bg-surface-2 border border-white/10 text-xs text-zinc-200"
        >
          <option value="recent">Recent</option>
          <option value="az">A–Z</option>
          <option value="artist">Artist</option>
        </select>
        <div className="flex items-center rounded-full border border-white/10 bg-surface-2 p-0.5">
          <button
            type="button"
            aria-label="Grid view"
            aria-pressed={viewMode === 'grid'}
            onClick={() => setViewMode('grid')}
            className={`w-11 h-11 inline-flex items-center justify-center rounded-full ${viewMode === 'grid' ? 'bg-white/15 text-white' : 'text-zinc-400'}`}
          >
            <LayoutGrid className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="List view"
            aria-pressed={viewMode === 'list'}
            onClick={() => setViewMode('list')}
            className={`w-11 h-11 inline-flex items-center justify-center rounded-full ${viewMode === 'list' ? 'bg-white/15 text-white' : 'text-zinc-400'}`}
          >
            <List className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Tab content */}
      {activeTab === 'playlists' && (
        playlistsLoading ? <SkeletonGrid /> : playlistsError ? (
          <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-sm text-rose-200">
            <span className="inline-flex items-center gap-2"><AlertCircle className="w-4 h-4" />{playlistsError}</span>
            <button type="button" onClick={fetchPlaylists} className="min-h-11 px-4 rounded-full bg-white/10 text-white text-xs font-semibold">Retry</button>
          </div>
        ) : visiblePlaylists.length === 0 ? (
          <div className="py-12 text-center text-zinc-400 space-y-2">
            <Music2 className="w-8 h-8 mx-auto text-zinc-600" aria-hidden="true" />
            <p className="text-sm">No playlists yet.</p>
          </div>
        ) : (
          <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' : 'space-y-3'}>
            {visiblePlaylists.map(renderPlaylistCard)}
          </div>
        )
      )}

      {activeTab === 'liked' && (
        likedLoading && liked.length === 0 ? <SkeletonGrid /> : likedError ? (
          <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-sm text-rose-200">
            <span>{likedError}</span>
            <button type="button" onClick={() => fetchLiked(0, false)} className="min-h-11 px-4 rounded-full bg-white/10 text-white text-xs font-semibold">Retry</button>
          </div>
        ) : visibleLiked.length === 0 ? (
          <div className="py-12 text-center text-zinc-400 text-sm">No liked songs yet.</div>
        ) : (
          <div className="space-y-4">
            <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' : 'space-y-2'}>
              {visibleLiked.map(renderSongRow)}
            </div>
            {likedHasMore && (
              <button
                type="button"
                data-testid="liked-load-more"
                disabled={likedLoading}
                onClick={() => fetchLiked(liked.length, true)}
                className="min-h-11 px-5 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {likedLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                Load more
              </button>
            )}
          </div>
        )
      )}

      {activeTab === 'history' && (
        historyLoading && history.length === 0 ? <SkeletonGrid /> : historyError ? (
          <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-sm text-rose-200">
            <span>{historyError}</span>
            <button type="button" onClick={() => fetchHistory(0, false)} className="min-h-11 px-4 rounded-full bg-white/10 text-white text-xs font-semibold">Retry</button>
          </div>
        ) : visibleHistory.length === 0 ? (
          <div className="py-12 text-center text-zinc-400 text-sm">No listening history yet.</div>
        ) : (
          <div className="space-y-4">
            <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' : 'space-y-2'}>
              {visibleHistory.map(renderSongRow)}
            </div>
            {historyHasMore && (
              <button
                type="button"
                data-testid="history-load-more"
                disabled={historyLoading}
                onClick={() => fetchHistory(history.length, true)}
                className="min-h-11 px-5 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {historyLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                Load more
              </button>
            )}
          </div>
        )
      )}

      {activeTab === 'imported' && (
        <div className="space-y-6">
          <ImportFlow onSaved={() => fetchPlaylists()} />
          {visibleImported.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold text-white">Imported Playlists</h2>
              <div className={viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3' : 'space-y-3'}>
                {visibleImported.map(renderPlaylistCard)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Library;
