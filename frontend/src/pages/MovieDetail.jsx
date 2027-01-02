import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Film, Loader2, Music2 } from 'lucide-react';
import CoverImage from '../components/common/CoverImage';
import api from '../services/api';

const MovieDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.get(`/v2/catalog/movies/${encodeURIComponent(id)}`)
      .then(({ data }) => {
        if (active) setMovie(data?.data || null);
      })
      .catch(() => {
        if (active) setError('Movie details could not be loaded.');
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
        <p className="text-xs">Loading movie details...</p>
      </div>
    );
  }

  if (error || !movie) {
    return (
      <div className="py-16 text-center space-y-4">
        <p className="text-sm text-zinc-400">{error || 'Movie not found.'}</p>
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
        <div className="w-36 h-48 sm:w-44 sm:h-56 rounded-xl overflow-hidden bg-surface-3 flex-shrink-0">
          <CoverImage src={movie.posterUrl} alt={movie.title} className="w-full h-full object-cover" />
        </div>
        <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-brand-400">
            <Film className="w-3.5 h-3.5" aria-hidden="true" /> Tamil Movie
          </span>
          <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">{movie.title}</h1>
          <p className="text-xs text-zinc-400">
            {movie.releaseYear || 'Release year unknown'}
            {movie.isVerified ? ' • Verified' : ''}
          </p>
          {movie.synopsis && <p className="text-sm text-zinc-300 max-w-2xl">{movie.synopsis}</p>}
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-2">
          <Music2 className="w-4 h-4 text-brand-400" aria-hidden="true" /> Linked Songs ({movie.songs?.length || 0})
        </h2>
        {movie.songs?.length ? (
          <div className="space-y-2">
            {movie.songs.map((s) => (
              <Link
                key={s.id}
                to={`/song/${s.id}`}
                className="flex items-center justify-between min-h-11 px-4 py-3 rounded-xl bg-surface-2 hover:bg-surface-4 border border-white/5 transition-colors"
              >
                <div className="min-w-0 pr-3">
                  <p className="text-sm font-semibold text-white truncate">{s.title}</p>
                  <p className="text-xs text-zinc-400 truncate">{s.artist}</p>
                </div>
                <span className="text-[11px] uppercase tracking-wide text-zinc-400 flex-shrink-0">{s.linkType}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-400">No linked canonical songs yet.</p>
        )}
      </section>
    </div>
  );
};

export default MovieDetail;
