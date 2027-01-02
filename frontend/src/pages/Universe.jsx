import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Compass, Film, Disc3, Mic2, Music2, Search, Loader2 } from 'lucide-react';
import api from '../services/api';

const Universe = () => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ songs: [], albums: [], artists: [], movies: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    const term = query.trim();
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      api.get('/v2/catalog/search', { params: { q: term || 'jailer', limit: 12 } })
        .then(({ data }) => {
          if (active && data?.success) {
            setResults(data.data || { songs: [], albums: [], artists: [], movies: [] });
          }
        })
        .catch(() => {
          if (active) setError('Could not load the Music Universe right now.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  return (
    <div className="space-y-6 pb-8">
      <header className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-brand-400">
          <Compass className="w-4 h-4" aria-hidden="true" />
          <span>Tamil Music Universe</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
          Explore connected Tamil cinema
        </h1>
        <p className="text-sm text-zinc-400 max-w-xl">
          Navigate across movies, soundtracks, songs, singers, and composers with canonical identities.
        </p>
      </header>

      <div className="relative max-w-lg">
        <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search movies, albums, songs or artists..."
          aria-label="Search Tamil Music Universe"
          className="w-full min-h-11 pl-10 pr-4 rounded-xl bg-surface-2 border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-brand-500"
        />
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-zinc-400 py-6">
          <Loader2 className="w-4 h-4 animate-spin text-brand-500" aria-hidden="true" />
          <span>Loading universe connections...</span>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-amber-300 bg-zinc-900/80 border border-amber-500/30 rounded-xl p-4">
          {error}
        </p>
      )}

      {!loading && !error && (
        <div className="space-y-6">
          {results.movies.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                <Film className="w-4 h-4 text-brand-400" aria-hidden="true" /> Movies
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {results.movies.map((m) => (
                  <Link key={m.id} to={`/movie/${m.id}`} className="min-h-11 p-3 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5 transition-colors">
                    <p className="text-sm font-semibold text-white truncate">{m.title}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">{m.releaseYear || 'Year unknown'}</p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {results.albums.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                <Disc3 className="w-4 h-4 text-brand-400" aria-hidden="true" /> Albums
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {results.albums.map((a) => (
                  <Link key={a.id} to={`/album/${a.id}`} className="min-h-11 p-3 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5 transition-colors">
                    <p className="text-sm font-semibold text-white truncate">{a.name}</p>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">{a.artist}</p>
                    {a.isCompilation && (
                      <span className="inline-block mt-1.5 text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                        Compilation
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {results.artists.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                <Mic2 className="w-4 h-4 text-brand-400" aria-hidden="true" /> Artists
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {results.artists.map((ar) => (
                  <Link key={ar.id} to={`/artist/${ar.id}`} className="min-h-11 p-3 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5 transition-colors">
                    <p className="text-sm font-semibold text-white truncate">{ar.name}</p>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">{ar.role}</p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {results.songs.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
                <Music2 className="w-4 h-4 text-brand-400" aria-hidden="true" /> Songs
              </h2>
              <div className="space-y-2">
                {results.songs.map((s) => (
                  <Link key={s.id} to={`/song/${s.id}`} className="flex items-center justify-between min-h-11 px-4 py-2.5 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5 transition-colors">
                    <div className="min-w-0 pr-3">
                      <p className="text-sm font-semibold text-white truncate">{s.title}</p>
                      <p className="text-xs text-zinc-400 truncate">{s.artist}</p>
                    </div>
                    <span className="text-xs font-semibold text-brand-400 flex-shrink-0">Details</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

export default Universe;
