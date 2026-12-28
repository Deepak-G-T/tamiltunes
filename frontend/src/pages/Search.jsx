import { VideoGrid } from '../components/cards/VideoThumbCard';
import React, { useState, useEffect } from 'react';
import { useSearchParams, useOutletContext } from 'react-router-dom';
import { Search as SearchIcon, X, Music, Disc, User, Clock, ListMusic, Mic } from 'lucide-react';
import { tileColor } from '../lib/tileColors';
import SongCard from '../components/cards/SongCard';
import AlbumCard from '../components/cards/AlbumCard';
import ArtistCard from '../components/cards/ArtistCard';
import PlaylistResultCard from '../components/cards/PlaylistResultCard';
import VoiceSearchOverlay from '../components/search/VoiceSearchOverlay';
import api from '../services/api';
import { useRecentSearches } from '../hooks/useRecentSearches';
import { useVoiceSearch } from '../hooks/useVoiceSearch';

const POPULAR_SEARCHES = [
  'Leo', 'Jailer', 'Master', 'Anirudh', 'AR Rahman', 'Ilaiyaraaja',
  'Harris Jayaraj', 'Yuvan Shankar Raja', 'Sid Sriram', 'Ponniyin Selvan', 'Kantara', 'Vikram'
];

const LANGUAGE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'tamil', label: 'Tamil' },
  { id: 'telugu', label: 'Telugu' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'malayalam', label: 'Malayalam' },
  { id: 'kannada', label: 'Kannada' },
  { id: 'english', label: 'English' },
];

const Search = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryParam = searchParams.get('q') || '';
  const langParam = searchParams.get('lang') || 'all';
  const { onOpenAddToPlaylist } = useOutletContext();

  const [searchTerm, setSearchTerm] = useState(queryParam);
  const [debouncedTerm, setDebouncedTerm] = useState(queryParam);
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'songs' | 'albums' | 'artists'
  const [activeLang, setActiveLang] = useState(
    LANGUAGE_FILTERS.some((l) => l.id === langParam) ? langParam : 'all'
  );
  const [retryTick, setRetryTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState({ songs: [], albums: [], artists: [], playlists: [] });
  const [searchMeta, setSearchMeta] = useState(null);
  const [missingReportedFor, setMissingReportedFor] = useState('');
  const [missingBusy, setMissingBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ytFallbackSongs, setYtFallbackSongs] = useState([]);
  const [ytFallbackLoading, setYtFallbackLoading] = useState(false);
  const [ytFallbackNote, setYtFallbackNote] = useState('');
  // Recent searches are saved only when a search is committed (Enter, a chip or tile, or an action on a result), never while typing
  const { recent: recentSearches, save: saveRecentSearch, remove: removeRecent, clear: clearRecent } = useRecentSearches();
  const [voiceOpen, setVoiceOpen] = useState(false);

  // Run a search right now (no waiting for the typing pause) and remember it
  const commitSearch = (text) => {
    const q = text.trim();
    setSearchTerm(q);
    setDebouncedTerm(q);
    if (q) setSearchParams({ q }, { replace: true });
    saveRecentSearch(q);
  };

  const voice = useVoiceSearch({
    onInterim: (text) => {
      setSearchTerm(text);
    },
    onResult: (text) => {
      setVoiceOpen(false);
      commitSearch(text);
    },
  });

  useEffect(() => {
    if (searchParams.get('voice') === '1') {
      const next = new URLSearchParams(searchParams);
      next.delete('voice');
      setSearchParams(next, { replace: true });
      setVoiceOpen(true);
      voice.startListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Debounce input: results and the address bar follow the typing, but NOTHING is stored here
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedTerm(searchTerm);
      if (searchTerm.trim()) {
        const nextParams = { q: searchTerm.trim() };
        if (activeLang !== 'all') nextParams.lang = activeLang;
        setSearchParams(nextParams, { replace: true }); // replace: typing must not fill the Back button either
      } else {
        setSearchParams({}, { replace: true });
      }
    }, 350);

    return () => clearTimeout(handler);
  }, [searchTerm, activeLang, setSearchParams]);

  // Execute search when debounced term, filter, or language changes
  useEffect(() => {
    if (!debouncedTerm.trim()) {
      setResults({ songs: [], albums: [], artists: [], playlists: [] });
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setError(null);

    api.get('/music/search', {
      params: {
        query: debouncedTerm,
        type: activeFilter === 'videos' ? 'songs' : activeFilter, // "Videos" = songs that have a video, picked out here (the server has no videos type)
        ...(activeLang !== 'all' ? { lang: activeLang } : {}),
      }
    })
      .then(({ data }) => {
        if (isMounted) {
          if (data.success) {
            setResults(data.data || { songs: [], albums: [], artists: [], playlists: [] });
            setSearchMeta(data.meta || null);
          } else {
            setError(data.message || 'Search failed. Please try again.');
          }
        }
      })
      .catch(() => {
        if (isMounted) {
          setError('Search failed. Please check network connection or try again.');
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [debouncedTerm, activeFilter, activeLang, retryTick]);

  const handleClear = () => {
    setSearchTerm('');
    setDebouncedTerm('');
    setSearchParams({});
    setResults({ songs: [], albums: [], artists: [], playlists: [] });
  };

  // Pressing Enter commits what is typed. A chip or tile commits its own text.
  const onSearchKeyDown = (e) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); commitSearch(searchTerm); } // isComposing: do not fire while a Tamil input method is still composing
  };

  // Playing, adding or opening something from the results means the search worked: remember the text that found it
  const onResultsClick = (e) => {
    if (e.target.closest('button, a, [role="button"]')) saveRecentSearch(debouncedTerm);
  };

  const hasResults =
    (results.songs && results.songs.length > 0) ||
    (results.albums && results.albums.length > 0) ||
    (results.artists && results.artists.length > 0) ||
    (results.playlists && results.playlists.length > 0);

  const playableSongs = (results.songs || []).filter((s) => s.isPlayable !== false && Boolean(s.streamUrl || s.source === 'youtube' || s.videoId));
  const showMissingPrompt = !loading && debouncedTerm.trim().length >= 2 && !error && (!hasResults || (results.songs?.length || 0) <= 2);

  const reportMissing = async () => {
    const q = debouncedTerm.trim();
    if (q.length < 2 || missingBusy) return;
    setMissingBusy(true);
    try {
      await api.post('/music/missing-song', { query: q });
      setMissingReportedFor(q);
    } catch {
      /* ignore rate-limit or network error */
    } finally {
      setMissingBusy(false);
    }
  };

  const searchYouTubeFallback = async () => {
    const q = debouncedTerm.trim();
    if (!q || ytFallbackLoading) return;
    setYtFallbackLoading(true);
    setYtFallbackNote('');
    try {
      const { data } = await api.get('/music/youtube-fallback', {
        params: { query: q, lang: activeLang },
      });
      const songs = data?.data?.songs || [];
      setYtFallbackSongs(songs);
      if (data?.data?.quotaExhausted) {
        setYtFallbackNote('YouTube search quota reached for today.');
      } else if (songs.length === 0) {
        setYtFallbackNote('No embeddable YouTube matches found for this query.');
      }
    } catch {
      setYtFallbackNote('YouTube fallback search is temporarily unavailable.');
    } finally {
      setYtFallbackLoading(false);
    }
  };

  useEffect(() => {
    setYtFallbackSongs([]);
    setYtFallbackNote('');
  }, [debouncedTerm, activeLang]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Search Input Bar */}
      <div className="relative max-w-2xl">
        <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-zinc-400">
          <SearchIcon className="w-5 h-5 text-zinc-300" />
        </div>
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          onKeyDown={onSearchKeyDown}
          enterKeyHint="search"
          aria-label="Search"
          placeholder="Search Tamil songs, movies, singers, music directors, albums..."
          className={`w-full pl-12 ${searchTerm ? 'pr-24' : 'pr-14'} py-3.5 rounded-full bg-surface-4 hover:bg-surface-5 border-2 border-transparent text-white placeholder-zinc-400 text-sm font-medium focus:outline-none focus:border-white transition-colors`}
        />
        <div className="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
          {searchTerm && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search"
              className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-full text-zinc-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (voice.isListening) return;
              setVoiceOpen(true);
              voice.startListening();
            }}
            aria-label="Voice search"
            aria-pressed={voice.isListening}
            data-testid="voice-search-trigger"
            className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-full transition-colors ${
              voice.isListening
                ? 'bg-brand-500 text-white shadow-[0_0_16px_rgba(239,68,68,0.45)]'
                : 'text-zinc-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Mic className="w-4 h-4" />
          </button>
        </div>
      </div>

      <VoiceSearchOverlay
        isOpen={voiceOpen}
        isSupported={voice.isSupported}
        isListening={voice.isListening}
        lang={voice.lang}
        onSelectLang={(nextLang) => {
          voice.setLang(nextLang);
          if (voice.isListening) {
            voice.cancelListening();
            setTimeout(() => voice.startListening(nextLang), 0);
          }
        }}
        transcript={voice.transcript}
        onTranscriptChange={(text) => {
          voice.setTranscript(text);
          setSearchTerm(text);
        }}
        error={voice.error}
        onStart={() => voice.startListening()}
        onStop={voice.stopListening}
        onCancel={() => {
          voice.cancelListening();
          voice.clearError();
          setVoiceOpen(false);
        }}
        onSearch={() => {
          const q = voice.transcript.trim();
          voice.cancelListening();
          voice.clearError();
          setVoiceOpen(false);
          if (q) commitSearch(q);
        }}
      />

      {/* Filter Tabs & Language Chips */}
      {debouncedTerm && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5" role="group" aria-label="Filter by type">
            {['all', 'songs', 'videos', 'albums', 'artists', 'playlists'].map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveFilter(tab)}
                aria-pressed={activeFilter === tab}
                className={`shrink-0 min-h-11 px-4 inline-flex items-center justify-center rounded-full text-sm font-medium capitalize transition-colors ${
                  activeFilter === tab
                    ? 'bg-white text-black'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5" role="group" aria-label="Filter by language" data-testid="search-language-filters">
            {LANGUAGE_FILTERS.map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => setActiveLang(lang.id)}
                aria-pressed={activeLang === lang.id}
                aria-label={`Filter results by ${lang.label}`}
                data-testid={`lang-chip-${lang.id}`}
                className={`shrink-0 min-h-11 px-3.5 inline-flex items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                  activeLang === lang.id
                    ? 'bg-brand-500 text-black'
                    : 'bg-surface-3 text-zinc-300 hover:bg-surface-4 hover:text-white'
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Loading state: responsive skeleton grid to prevent layout shift */}
      {loading && (
        <div className="space-y-4" role="status" aria-label="Searching catalog">
          <p className="text-xs text-zinc-400">Searching catalog...</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="p-3 md:p-4 rounded-card bg-surface-2 animate-pulse space-y-3">
                <div className="aspect-square w-full rounded-md bg-surface-3" />
                <div className="h-3.5 w-3/4 rounded bg-surface-3" />
                <div className="h-3 w-1/2 rounded bg-surface-3/70" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error state with Retry */}
      {!loading && error && (
        <div className="p-5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs flex flex-col items-center gap-3 text-center" role="alert" data-testid="search-error">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setRetryTick((t) => t + 1)}
            data-testid="search-retry"
            className="px-4 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-black font-semibold text-xs transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* Results View */}
      {!loading && debouncedTerm && hasResults && (
        <div className="space-y-8" onClickCapture={onResultsClick}>
          {/* Videos: the songs that have an official video, as thumbnails (nothing plays until tapped) */}
          {activeFilter === 'videos' && (results.songs || []).some((s) => s.videoId) && (
            <VideoGrid songs={(results.songs || []).filter((s) => s.videoId)} title="Videos" testId="search-videos" />
          )}
          {activeFilter === 'videos' && !(results.songs || []).some((s) => s.videoId) && (
            <p className="py-10 text-center text-sm text-zinc-400" data-testid="search-no-videos">No video songs for this search. Only some songs have a video so far; try All or Songs.</p>
          )}

          {/* Songs Section */}
          {(activeFilter === 'all' || activeFilter === 'songs') && results.songs?.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Music className="w-4 h-4 text-brand-400" />
                <h3 className="text-xl font-bold text-white">Songs</h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {results.songs.map((song) => (
                  <SongCard
                    key={song.id}
                    song={song}
                    radio
                    showLanguage
                    playlist={playableSongs}
                    onAddToPlaylist={onOpenAddToPlaylist}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Albums Section */}
          {(activeFilter === 'all' || activeFilter === 'albums') && results.albums?.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Disc className="w-4 h-4 text-brand-400" />
                <h3 className="text-xl font-bold text-white">Albums</h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {results.albums.map((album) => (
                  <AlbumCard key={album.id} album={album} />
                ))}
              </div>
            </div>
          )}

          {/* Playlists Section: public playlists from other listeners */}
          {(activeFilter === 'all' || activeFilter === 'playlists') && results.playlists?.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <ListMusic className="w-4 h-4 text-accent-400" />
                <h3 className="text-xl font-bold text-white">Playlists</h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {results.playlists.map((pl) => (
                  <PlaylistResultCard key={pl.id} playlist={pl} />
                ))}
              </div>
            </div>
          )}

          {/* Artists Section */}
          {(activeFilter === 'all' || activeFilter === 'artists') && results.artists?.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <User className="w-4 h-4 text-pink-400" />
                <h3 className="text-xl font-bold text-white">Artists</h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {results.artists.map((artist) => (
                  <ArtistCard key={artist.id || artist.name} artist={artist} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Empty State when searched but nothing returned */}
      {!loading && debouncedTerm && !hasResults && !error && (
        <div className="py-12 text-center text-zinc-400 space-y-3">
          <p className="text-base font-semibold text-white">
            {searchMeta?.primaryFailed
              ? `Could not reach the primary music catalogue for "${debouncedTerm}"`
              : `No results found for "${debouncedTerm}"`}
          </p>
          <p className="text-xs max-w-md mx-auto">
            {searchMeta?.quotaExhausted
              ? 'YouTube fallback search quota is reached for today. Try retrying the audio catalogue or simplifying the song title.'
              : 'Try searching for a different song name, movie, singer, or Tamil composer like "Anirudh", "AR Rahman", or "Ilaiyaraaja".'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setRetryTick((n) => n + 1)}
              className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
            >
              Retry search
            </button>
            {(activeFilter !== 'all' || activeLang !== 'all') && (
              <button
                type="button"
                onClick={() => { setActiveFilter('all'); setActiveLang('all'); }}
                className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
              >
                Reset filters
              </button>
            )}
            <button
              type="button"
              onClick={searchYouTubeFallback}
              disabled={ytFallbackLoading}
              data-testid="search-youtube-fallback"
              className="px-4 py-2 rounded-full bg-brand-500/20 hover:bg-brand-500/30 border border-brand-500/40 text-brand-300 text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {ytFallbackLoading ? 'Searching YouTube...' : 'Search on YouTube'}
            </button>
            <a
              href={`https://open.spotify.com/search/${encodeURIComponent(debouncedTerm.trim())}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
            >
              Open in Spotify
            </a>
          </div>
          {ytFallbackNote && (
            <p className="text-xs text-amber-300">{ytFallbackNote}</p>
          )}
        </div>
      )}

      {/* Optional YouTube fallback matches */}
      {ytFallbackSongs.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-white">YouTube Matches</h3>
            <span className="text-[11px] text-zinc-400">Official YouTube IFrame Player</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {ytFallbackSongs.map((song) => (
              <SongCard key={song.id} song={song} onAddToPlaylist={onOpenAddToPlaylist} />
            ))}
          </div>
        </div>
      )}

      {/* "Can't find a song?" on empty or weak results (counts only, no personal data) */}
      {showMissingPrompt && (
        <div className="p-4 rounded-xl bg-surface-2 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">Can't find a song?</p>
            <p className="text-xs text-zinc-400">
              Let us know you searched for "{debouncedTerm.trim()}". Only the song name is counted — no personal data is saved.
            </p>
          </div>
          <button
            type="button"
            disabled={missingBusy || missingReportedFor === debouncedTerm.trim()}
            onClick={reportMissing}
            data-testid="report-missing-song"
            className="press px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-60 text-xs font-semibold text-white flex-shrink-0"
          >
            {missingReportedFor === debouncedTerm.trim() ? 'Reported — thanks!' : missingBusy ? 'Sending…' : "Can't find a song?"}
          </button>
        </div>
      )}

      {/* Default State: Popular tags & Recent Searches */}
      {!debouncedTerm && (
        <div className="space-y-6 pt-2">
          {recentSearches.length > 0 && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  <Clock className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Recent Searches</span>
                </div>
                <button type="button" onClick={clearRecent} className="text-xs font-semibold text-zinc-400 hover:text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 rounded">
                  Clear all
                </button>
              </div>
              <ul className="flex flex-wrap gap-2" aria-label="Recent searches">
                {recentSearches.map((item) => (
                  <li key={item} className="flex items-center rounded-full bg-white/10 hover:bg-white/20 transition-colors">
                    <button type="button" onClick={() => commitSearch(item)} className="pl-3.5 pr-1.5 py-1.5 text-sm text-white rounded-l-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
                      {item}
                    </button>
                    <button type="button" onClick={() => removeRecent(item)} aria-label={`Remove ${item} from recent searches`}
                      className="pr-3 pl-1 py-1.5 text-zinc-400 hover:text-rose-400 rounded-r-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h2 className="text-xl font-bold text-white mb-4">Browse all</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
              {POPULAR_SEARCHES.map((term, idx) => (
                <button
                  key={term}
                  onClick={() => commitSearch(term)}
                  className={`relative overflow-hidden aspect-[16/9] md:aspect-[2/1] rounded-lg p-3 md:p-4 text-left text-base md:text-xl font-extrabold text-white leading-tight hover:scale-[1.02] transition-transform focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none ${tileColor(idx)}`}
                >
                  <span className="relative z-10 line-clamp-2">{term}</span>
                  <Music
                    aria-hidden="true"
                    className="absolute -bottom-2 -right-2 w-16 h-16 md:w-20 md:h-20 text-black/25 rotate-[25deg]"
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Search;
