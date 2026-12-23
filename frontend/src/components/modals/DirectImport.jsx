import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { provider } from '../../lib/playlistProvider';
import api from '../../services/api';

const field =
  'w-full min-w-0 rounded-xl bg-zinc-900 border border-zinc-700 px-3 py-3 text-sm text-white focus:border-brand-400';
const button =
  'rounded-xl px-4 py-3 font-semibold bg-brand-400 text-black disabled:opacity-50';
export default function DirectImport({ onClose, url, setUrl, onFallback }) {
  const [fallback, setFallback] = useState(false);
  function updateUrl(value) {
    setUrl(value);
    setError('');
    setFallback(false);
  }
  const [lists, setLists] = useState([]);
  const [playlistId, setPlaylistId] = useState('');
  const [review, setReview] = useState(null);
  const [name, setName] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [auth, setAuth] = useState('');
  const [pin, setPin] = useState('');
  const [connected, setConnected] = useState(false);
  const service = provider(url);
  useEffect(() => {
    let active = true;
    async function load() {
      let offset = 0;
      while (active) {
        const { data } = await api.get('/playlists', {
          params: { limit: 100, offset, summary: 1 },
        });
        if (!active || !data.items.length) return;
        setLists((old) => old.concat(data.items));
        offset += data.items.length;
        if (!data.hasMore) return;
      }
    }
    load().catch(() => {
      if (active) setError('Could not load your playlists. Reopen to retry.');
    });
    return () => {
      active = false;
    };
  }, []);
  async function run(label, fn, metadata = false) {
    setFallback(false);
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (e) {
      if (metadata) setFallback(e.response?.data?.playlist || true);
      setError(
        e.response?.status === 401
          ? 'Your session expired. Sign in again.'
          : e.response?.data?.errors?.[0]?.message ||
              e.response?.data?.message ||
              'Could not reach TamilTune. Check your connection and try again.'
      );
    } finally {
      setBusy('');
    }
  }
  const post = async (path, body) =>
    (await api.post('/playlists/import/' + path, body, { timeout: 90000 }))
      .data;
  function preview() {
    run(
      'Reading ' + service + ' tracks and checking your catalog…',
      async () => {
        const data = await post('url', {
          url: url.trim(),
          connected: service === 'Spotify' && connected,
        });
        setPlaylistId('');
        setReview(data);
        setName(data.title.slice(0, 100));
      },
      true
    );
  }
  function changeDestination(id) {
    run('Checking for duplicates…', async () => {
      const data = await post('destination', {
        previewId: review.previewId,
        playlistId: id || undefined,
      });
      setReview(data);
      setPlaylistId(id);
    });
  }
  function confirm() {
    run('Saving playlist…', async () => {
      const data = await post('confirm', {
        previewId: review.previewId,
        name: review.destination ? undefined : name.trim(),
      });
      setResult(data);
    });
  }
  if (result)
    return (
      <section role="status" className="space-y-4 py-3 text-sm">
        <h3 className="text-lg font-bold">{result.playlist.name}</h3>
        <p>
          {result.added} imported · {result.matched} catalog matches ·{' '}
          {result.unmatched} metadata only
        </p>
        <p>
          {result.skipped ?? result.duplicates + result.unavailable} skipped ·{' '}
          {result.duplicates} duplicates · {result.unavailable} unavailable
        </p>
        {result.truncated && <p>Counts cover the first 500 tracks only.</p>}
        <Link
          className={button + ' inline-block'}
          to={'/playlist/' + result.playlist.id}
          state={{ importId: review.previewId }}
          onClick={onClose}
        >
          Open playlist
        </Link>
      </section>
    );
  const count = (status) =>
    review.tracks.filter((t) => t.status === status).length;
  return (
    <div className="text-xs space-y-3">
      <fieldset disabled={!!busy} className="space-y-3 min-w-0">
        {!review ? (
          <>
            <label
              htmlFor="playlist-url"
              className="flex justify-between font-semibold"
            >
              Playlist URL <span className="text-brand-400">{service}</span>
            </label>
            <div className="flex gap-2">
              <input
                id="playlist-url"
                type="url"
                className={field}
                placeholder="Spotify or YouTube Music link"
                value={url}
                onChange={(e) => updateUrl(e.target.value)}
              />
              <button
                className="bg-zinc-800 px-4 rounded-xl"
                onClick={async () => {
                  try {
                    updateUrl(await navigator.clipboard.readText());
                    setError('');
                  } catch {
                    setError(
                      'Clipboard access denied. Paste into the URL field instead.'
                    );
                  }
                }}
              >
                Paste
              </button>
            </div>
            {url && !service && (
              <p>Paste a Spotify or YouTube playlist link.</p>
            )}
            {service === 'Spotify' && (
              <div className="space-y-2 text-zinc-300">
                {connected ? (
                  <button onClick={() => setConnected(false)}>
                    Using Spotify account · Switch to public access
                  </button>
                ) : auth ? (
                  <>
                    <a
                      href={auth}
                      target="_blank"
                      rel="noreferrer"
                      className="text-brand-400 underline"
                    >
                      Authorize Spotify in a new window
                    </a>
                    <div className="flex gap-2">
                      <input
                        aria-label="Connection code"
                        placeholder="Connection code"
                        className={field}
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                      />
                      <button
                        onClick={() =>
                          run('Connecting…', async () => {
                            await post('spotify/pair', { pin });
                            setConnected(true);
                            setPin('');
                            setAuth('');
                          })
                        }
                      >
                        Connect
                      </button>
                    </div>
                    <button onClick={() => setAuth('')}>
                      Restart authorization
                    </button>
                  </>
                ) : (
                  <button
                    className="underline"
                    onClick={() =>
                      run('Preparing authorization…', async () =>
                        setAuth((await post('spotify', {})).url)
                      )
                    }
                  >
                    Connect Spotify for private or restricted playlists
                  </button>
                )}
              </div>
            )}
            <button
              className={button + ' w-full'}
              disabled={!service}
              onClick={preview}
            >
              Import
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              {review.image && (
                <img
                  alt=""
                  src={review.image}
                  className="size-14 rounded-lg object-cover"
                />
              )}
              <div>
                <h3 className="text-base font-bold">
                  <a href={review.playlistUrl} target="_blank" rel="noreferrer">
                    {review.title}
                  </a>
                </h3>
                {service} · {review.tracks.length} tracks
              </div>
            </div>
            {review.truncated && (
              <p role="status" className="text-amber-300">
                Only the first 500 tracks are included. Use a separate playlist
                for the rest.
              </p>
            )}
            <label className="block space-y-2">
              <span>Destination</span>
              <select
                className={field}
                value={playlistId}
                onChange={(e) => changeDestination(e.target.value)}
              >
                <option value="">Create or update this import</option>
                {lists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isPublic ? ' (public)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {review.destination ? (
              <p>
                Adding to {review.destination}
                {review.isPublic && ' · Matched songs will be public'}
              </p>
            ) : (
              <input
                className={field}
                aria-label="New private playlist name"
                value={name}
                maxLength={100}
                onChange={(e) => setName(e.target.value)}
              />
            )}
            <p className="leading-5">
              {[
                'Matched',
                'Unmatched',
                'Already added',
                'Duplicate',
                'Unavailable',
              ]
                .map((s) => s + ' ' + count(s))
                .join(' · ')}
            </p>
            <p className="text-zinc-400">
              Unmatched tracks are saved as links only and cannot play here.
              Unavailable tracks and duplicates are skipped.
            </p>
            <ol className="max-h-[35dvh] overflow-auto divide-y divide-zinc-800">
              {review.tracks.map((t, i) => (
                <li key={i} className="flex items-center gap-2 py-2">
                  {t.image && (
                    <img
                      loading="lazy"
                      className="size-9 rounded"
                      src={t.image}
                      alt=""
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <a
                      href={t.url || undefined}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate font-semibold hover:underline"
                    >
                      {t.title}
                    </a>
                    <span className="block truncate text-zinc-400">
                      {[t.artist || t.channel, t.album]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <span
                    className={
                      t.status === 'Matched'
                        ? 'text-brand-400'
                        : 'text-zinc-400'
                    }
                  >
                    {t.status}
                    {t.status === 'Matched' && t.matchReason && (
                      <small className="block text-zinc-400">
                        {t.matchReason}
                      </small>
                    )}
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex justify-between">
              <button
                onClick={() => {
                  setReview(null);
                  setError('');
                }}
              >
                Back
              </button>
              <button
                disabled={
                  (!review.destination && !name.trim()) ||
                  !(count('Matched') + count('Unmatched'))
                }
                className={button}
                onClick={confirm}
              >
                Import Playlist
              </button>
            </div>
          </>
        )}
      </fieldset>
      {busy && (
        <div role="status">
          {busy}
          <progress className="w-full" />
        </div>
      )}
      {error && (
        <p role="alert" className="text-rose-300">
          {service && <strong>{service} · </strong>}
          {error}
        </p>
      )}
      {fallback && !review && (
        <div className="rounded-xl border border-zinc-700 bg-zinc-900 p-3 space-y-2 leading-5">
          <p>
            {fallback.title && (
              <span className="block font-semibold">{fallback.title}</span>
            )}
            Nothing imported.{' '}
            {service === 'Spotify'
              ? 'Spotify may restrict playlist access even with Premium. Try connecting your account, or use a playlist export you are allowed to share.'
              : 'YouTube requires API access and available quota for public playlists.'}
          </p>
          <p>
            Use a CSV with Track Name, Artist and optional Album columns. Your
            link will stay in the URL tab.
          </p>
          <button
            className="font-semibold text-brand-400 underline py-2"
            onClick={onFallback}
          >
            Use CSV fallback
          </button>
        </div>
      )}
    </div>
  );
}
