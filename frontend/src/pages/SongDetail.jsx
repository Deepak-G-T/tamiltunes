import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Disc3, Film, Mic2, Loader2, Compass } from 'lucide-react';
import CoverImage from '../components/common/CoverImage';
import api from '../services/api';

const SongDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [song, setSong] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.get(`/v2/catalog/songs/${encodeURIComponent(id)}`)
      .then(({ data }) => {
        if (active) setSong(data?.data || null);
      })
      .catch(() => {
        if (active) setError('Song details could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [id]);

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center gap-3 text-zinc-400">
        <Loader2 className="w-7 h-7 animate-spin text-brand-500" />
        <p className="text-xs">Loading song details...</p>
      </div>
    );
  }

  if (error || !song) {
    return (
      <div className="py-16 text-center space-y-4">
        <p className="text-sm text-zinc-400">{error || 'Song not found.'}</p>
        <button onClick={() => navigate(-1)} className="min-h-11 px-4 rounded-lg bg-zinc-800 text-white text-xs font-semibold">
          Go Back
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <button onClick={() => navigate(-1)} className="min-h-11 inline-flex items-center gap-2 text-xs font-semibold text-zinc-400 hover:text-white">
        <ArrowLeft className="w-4 h-4" />
        <span>Back</span>
      </button>

      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5 p-5 rounded-2xl bg-surface-2 border border-white/5">
        <div className="w-40 h-40 sm:w-48 sm:h-48 rounded-xl overflow-hidden bg-surface-3 flex-shrink-0">
          <CoverImage src={song.image} alt={song.title} className="w-full h-full object-cover" />
        </div>
        <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-brand-400">
            <Compass className="w-3.5 h-3.5" aria-hidden="true" /> Canonical Song
          </span>
          <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">{song.title}</h1>
          <p className="text-sm text-zinc-300">{song.artist}</p>
          <p className="text-xs text-zinc-400">{song.year || 'Year unknown'} • {song.language || 'tamil'}</p>
        </div>
      </div>

      {song.albums?.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
            <Disc3 className="w-4 h-4 text-brand-400" aria-hidden="true" /> Appears On
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {song.albums.map((a) => (
              <Link key={`${a.albumId}-${a.membershipType}`} to={`/album/${a.albumId}`} className="min-h-11 flex items-center justify-between px-4 py-3 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5">
                <span className="text-sm font-semibold text-white truncate">{a.name || a.albumId}</span>
                <span className="text-[11px] uppercase tracking-wide text-zinc-400">{a.membershipType}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {song.movies?.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
            <Film className="w-4 h-4 text-brand-400" aria-hidden="true" /> Movies
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {song.movies.map((m) => (
              <Link key={m.movieId} to={`/movie/${m.movieId}`} className="min-h-11 flex items-center justify-between px-4 py-3 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5">
                <span className="text-sm font-semibold text-white truncate">{m.title || m.movieId}</span>
                <span className="text-xs text-zinc-400">{m.releaseYear || ''}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {song.credits?.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
            <Mic2 className="w-4 h-4 text-brand-400" aria-hidden="true" /> Verified Credits
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {song.credits.map((c) => (
              <Link key={`${c.artistId}-${c.role}`} to={`/artist/${c.artistId}`} className="min-h-11 flex items-center justify-between px-4 py-3 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5">
                <span className="text-sm font-semibold text-white truncate">{c.name || c.artistId}</span>
                <span className="text-[11px] uppercase tracking-wide text-brand-400">{c.role}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default SongDetail;
