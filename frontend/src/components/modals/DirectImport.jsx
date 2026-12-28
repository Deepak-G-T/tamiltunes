import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, ChevronUp, ExternalLink, Search, X } from 'lucide-react';
import { provider } from '../../lib/playlistProvider';
import api from '../../services/api';
import CoverImage from '../common/CoverImage';
import SafeImage from '../common/SafeImage';
import { getVerifiedSongArtwork } from '../../lib/artworkResolver';
import {
  dedupeCandidatesForDisplay,
  formatDuration,
  getSourceLinkMeta,
} from './PlaylistImportModal';

const MATCH_BATCH_SIZE = 20;
const field =
  'w-full min-w-0 min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-700 px-3 py-2.5 text-sm text-white focus:border-brand-400';
const button =
  'min-h-[44px] rounded-xl px-4 py-2.5 font-semibold bg-brand-400 text-black disabled:opacity-50';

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
  const [matchState, setMatchState] = useState({}); // index -> { status, confidence, score, ambiguous, reviewReason, selected, candidates, userSelected, skipped }
  const [expandedDetails, setExpandedDetails] = useState({});
  const [filter, setFilter] = useState('all');
  const [name, setName] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [auth, setAuth] = useState('');
  const [pin, setPin] = useState('');
  const [connected, setConnected] = useState(false);
  const [tamilOnly, setTamilOnly] = useState(false);

  // Manual search modal state
  const [searchIdx, setSearchIdx] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytNote, setYtNote] = useState('');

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

  async function enrichTracks(tracks) {
    const targets = tracks
      .map((t, idx) => ({ t, idx }))
      .filter(({ t }) => t.status === 'Unmatched' && !t.unavailable && t.title);
    if (targets.length === 0) return {};

    const next = {};
    for (let i = 0; i < targets.length; i += MATCH_BATCH_SIZE) {
      const chunk = targets.slice(i, i + MATCH_BATCH_SIZE);
      try {
        const data = await post('match', {
          items: chunk.map(({ t }) => ({
            title: t.rawTitle || t.title,
            artist: t.artist || '',
            album: t.album || '',
            channel: t.channel || '',
            language: t.language || '',
            duration: Number(t.duration) || 0,
            sourceUrl: t.url || null,
          })),
        });
        const results = data?.results || [];
        chunk.forEach(({ idx }, k) => {
          const r = results[k];
          if (!r) return;
          next[idx] = {
            status: r.status,
            confidence: r.confidence || r.selected?.confidence || null,
            score: typeof r.score === 'number' ? r.score : (r.selected?.score ?? null),
            ambiguous: typeof r.ambiguous === 'boolean' ? r.ambiguous : null,
            reviewReason: r.reviewReason || null,
            selected: r.selected || null,
            candidates: r.candidates || [],
            userSelected: false,
            skipped: false,
          };
        });
      } catch {
        // Leave unmatched tracks as metadata-only fallback if /match fails
      }
    }
    return next;
  }

  function preview() {
    run(
      'Reading ' + service + ' tracks and matching against TamilTune…',
      async () => {
        const data = await post('url', {
          url: url.trim(),
          connected: service === 'Spotify' && connected,
        });
        setPlaylistId('');
        setFilter('all');
        setExpandedDetails({});
        const enriched = await enrichTracks(data.tracks || []);
        setMatchState(enriched);
        setReview(data);
        setName((data.title || '').slice(0, 100));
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

  function selectCandidate(trackIdx, cand) {
    setMatchState((prev) => {
      const cur = prev[trackIdx] || { candidates: [] };
      const nextSelected = cur.selected?.id === cand.id ? null : cand;
      return {
        ...prev,
        [trackIdx]: {
          ...cur,
          selected: nextSelected,
          skipped: false,
          userSelected: true,
        },
      };
    });
  }

  function toggleSkip(trackIdx, track) {
    setMatchState((prev) => {
      const cur = prev[trackIdx] || {};
      const nextSkipped = !cur.skipped;
      return {
        ...prev,
        [trackIdx]: {
          ...cur,
          skipped: nextSkipped,
          userSelected: true,
          selected: cur.selected || (track.status === 'Matched' ? { id: track.songId, title: track.title } : null),
        },
      };
    });
  }

  function openManualSearch(trackIdx) {
    const t = review?.tracks?.[trackIdx];
    if (!t) return;
    setSearchIdx(trackIdx);
    const q = [t.title, t.artist].filter(Boolean).join(' ');
    setSearchQuery(q);
    setSearchResults([]);
    setYtNote('');
    runManualSearch(q);
  }

  async function runManualSearch(q) {
    if (!q?.trim()) return;
    setSearching(true);
    setYtNote('');
    try {
      const { data } = await api.get('/music/search', {
        params: { query: q.trim(), type: 'songs' },
      });
      setSearchResults((data?.data?.songs || data?.songs || []).slice(0, 8));
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function runYouTubeFallback() {
    const q = searchQuery.trim();
    if (!q || searchIdx === null) return;
    const t = review?.tracks?.[searchIdx];
    setYtLoading(true);
    setYtNote('');
    try {
      const { data } = await api.get('/music/youtube-fallback', {
        params: {
          query: q,
          artist: t?.artist || '',
          album: t?.album || '',
          duration: t?.duration || 0,
        },
      });
      const songs = data?.data?.songs || [];
      if (data?.data?.quotaExhausted) {
        setYtNote('YouTube search quota reached for today. Try again later.');
      } else if (songs.length === 0) {
        setYtNote('No embeddable official YouTube matches found.');
      }
      setSearchResults(songs.slice(0, 8));
    } catch {
      setYtNote('YouTube search failed. Please try again.');
    } finally {
      setYtLoading(false);
    }
  }

  function chooseSearchResult(song) {
    if (searchIdx === null) return;
    const formatted = {
      id: song.id,
      title: song.title,
      artist: song.artist || (Array.isArray(song.singers) ? song.singers.join(', ') : ''),
      album: song.album || song.movie || '',
      image: song.image || null,
      duration: song.duration || 0,
      canonicalId: song.canonicalId || song.id,
      provider: song.provider || song.source || 'jiosaavn',
      confidence: 'high',
      score: 1,
    };
    setMatchState((prev) => {
      const cur = prev[searchIdx] || {};
      const existing = cur.candidates || [];
      const merged = [formatted, ...existing.filter((c) => c.id !== formatted.id)];
      return {
        ...prev,
        [searchIdx]: {
          ...cur,
          status: 'matched',
          selected: formatted,
          candidates: merged,
          skipped: false,
          userSelected: true,
        },
      };
    });
    setSearchIdx(null);
  }

  const effectiveTracks = useMemo(() => {
    if (!review?.tracks) return [];
    const seenCanon = new Set();
    return review.tracks.map((t, i) => {
      const m = matchState[i];
      if (t.unavailable || t.status === 'Already added' || t.status === 'Duplicate') {
        if (t.songId && t.status === 'Already added') seenCanon.add(t.songId);
        return { ...t, index: i, effectiveStatus: t.status, m };
      }
      if (m?.skipped) {
        return { ...t, index: i, effectiveStatus: 'Skipped', m };
      }
      const chosen = m?.selected || (t.status === 'Matched' && t.songId ? { id: t.songId, canonicalId: t.songId } : null);
      if (chosen) {
        const canon = chosen.canonicalId || chosen.id;
        if (seenCanon.has(canon)) {
          return { ...t, index: i, effectiveStatus: 'Duplicate', m };
        }
        seenCanon.add(canon);
        return { ...t, index: i, effectiveStatus: 'Matched', chosen, m };
      }
      if (m?.status === 'uncertain' || (m?.candidates?.length > 0)) {
        return { ...t, index: i, effectiveStatus: 'Review', m };
      }
      return { ...t, index: i, effectiveStatus: t.status, m };
    });
  }, [review, matchState]);

  const counts = useMemo(() => {
    const c = { Matched: 0, Review: 0, Unmatched: 0, 'Already added': 0, Duplicate: 0, Unavailable: 0, Skipped: 0 };
    for (const row of effectiveTracks) {
      if (c[row.effectiveStatus] !== undefined) c[row.effectiveStatus]++;
    }
    return c;
  }, [effectiveTracks]);

  function buildOverrides() {
    const out = [];
    for (const [idxStr, m] of Object.entries(matchState)) {
      const idx = Number(idxStr);
      const t = review?.tracks?.[idx];
      if (!t || t.unavailable || t.status === 'Already added' || t.status === 'Duplicate') continue;
      if (m.skipped) {
        out.push({ index: idx, songId: null });
      } else if (m.selected?.id && m.selected.id !== t.songId) {
        out.push({ index: idx, songId: m.selected.id });
      }
    }
    return out;
  }

  function confirm() {
    run('Saving playlist…', async () => {
      const overrides = buildOverrides();
      const payload = {
        previewId: review.previewId,
        name: review.destination ? undefined : name.trim(),
        tamilOnly,
        ...(overrides.length > 0 ? { overrides } : {}),
      };
      const data = await post('confirm', payload);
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
          {result.skipped ?? result.duplicates + result.unavailable + (result.manuallySkipped || 0)} skipped ·{' '}
          {result.duplicates} duplicates · {result.unavailable} unavailable
          {result.rejectedLanguage ? ` · ${result.rejectedLanguage} non-Tamil rejected` : ''}
          {result.manuallySkipped ? ` · ${result.manuallySkipped} manually skipped` : ''}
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

  const count = (status) => counts[status] || 0;
  const importableCount = count('Matched') + count('Unmatched') + count('Review');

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
                type="button"
                className="min-h-[44px] bg-zinc-800 px-4 rounded-xl"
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
                  <button type="button" onClick={() => setConnected(false)}>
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
                        type="button"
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
                    <button type="button" onClick={() => setAuth('')}>
                      Restart authorization
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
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
              type="button"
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
                  className="size-14 rounded-lg object-cover flex-shrink-0"
                />
              )}
              <div className="min-w-0">
                <h3 className="text-base font-bold break-words">
                  <a href={review.playlistUrl} target="_blank" rel="noreferrer">
                    {review.title}
                  </a>
                </h3>
                <p className="text-zinc-400">
                  {service} · {review.tracks.length} tracks
                </p>
              </div>
            </div>
            {review.truncated && (
              <p role="status" className="text-amber-300">
                Only the first 500 tracks are included. Use a separate playlist
                for the rest.
              </p>
            )}
            <label className="block space-y-1.5">
              <span className="font-medium text-zinc-300">Destination</span>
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

            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tamilOnly}
                onChange={(e) => setTamilOnly(e.target.checked)}
                className="rounded accent-brand-500 w-4 h-4"
              />
              <span>Tamil-only playlist (reject confirmed non-Tamil songs)</span>
            </label>

            {/* Summary counts & filter bar */}
            <div className="sticky top-0 z-10 bg-[#09090B]/95 backdrop-blur py-2 space-y-2 border-y border-zinc-800">
              <p className="leading-5 text-zinc-300">
                {[
                  ['Matched', count('Matched')],
                  ['Need review', count('Review')],
                  ['Unmatched', count('Unmatched')],
                  ['Already added', count('Already added')],
                  ['Duplicate', count('Duplicate')],
                  ['Unavailable', count('Unavailable')],
                ]
                  .map(([label, n]) => `${label} ${n}`)
                  .join(' · ')}
              </p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter URL import tracks">
                {[
                  ['all', `All (${effectiveTracks.length})`],
                  ['Matched', `Matched (${count('Matched')})`],
                  ['Review', `Need review (${count('Review')})`],
                  ['Unmatched', `Unmatched (${count('Unmatched')})`],
                  ['Unavailable', `Unavailable (${count('Unavailable')})`],
                ]
                  .filter(([k]) => k === 'all' || count(k) > 0)
                  .map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                        filter === key ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
              </div>
              <p className="text-[11px] text-zinc-400">
                Playable catalog matches play in TamilTune. Unmatched tracks save as source links only.
              </p>
            </div>

            <ol className="space-y-2.5">
              {effectiveTracks
                .filter((row) => filter === 'all' || row.effectiveStatus === filter)
                .map((row) => {
                  const m = row.m;
                  const chosen = row.chosen || m?.selected;
                  const displayTitle = chosen?.title || row.title;
                  const displayArtist = chosen?.artist || row.artist || 'Artist unavailable';
                  const displayAlbum = chosen?.album || row.album || '';
                  const displayDur = formatDuration(chosen?.duration || row.duration);
                  const displayImage = chosen?.image || row.image;
                  const sourceLink = getSourceLinkMeta(row.url);
                  const candidates = dedupeCandidatesForDisplay(m?.candidates || []);
                  const showDetails = Boolean(expandedDetails[row.index]);
                  const canToggleSkip = !row.unavailable && row.status !== 'Already added' && row.status !== 'Duplicate';

                  return (
                    <li
                      key={row.index}
                      className={`p-3 rounded-xl border space-y-2 ${
                        row.effectiveStatus === 'Skipped'
                          ? 'bg-zinc-950/60 border-zinc-900 opacity-60'
                          : row.effectiveStatus === 'Review'
                            ? 'bg-[#181816] border-amber-900/50'
                            : 'bg-[#121215] border-zinc-800'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {canToggleSkip && (
                          <input
                            type="checkbox"
                            checked={!m?.skipped}
                            onChange={() => toggleSkip(row.index, row)}
                            aria-label={`Include ${displayTitle}`}
                            className="mt-1 w-5 h-5 accent-brand-500 flex-shrink-0 cursor-pointer"
                          />
                        )}
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-zinc-800 flex-shrink-0">
                          <SafeImage
                            src={getVerifiedSongArtwork({ ...row, image: displayImage, album: displayAlbum })}
                            alt={displayTitle}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="font-semibold text-white break-words">{displayTitle}</p>
                          <p className="text-[11px] text-zinc-400 break-words">
                            {displayArtist}
                            {displayAlbum ? ` · ${displayAlbum}` : ''}
                            {displayDur ? ` · ${displayDur}` : ''}
                          </p>
                          {m?.reviewReason && row.effectiveStatus === 'Review' && (
                            <p className="text-[11px] text-amber-300 break-words">{m.reviewReason}</p>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold flex-shrink-0 ${
                            row.effectiveStatus === 'Matched'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : row.effectiveStatus === 'Review'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {row.effectiveStatus === 'Review' ? 'Review match' : row.effectiveStatus}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        {row.rawTitle && (
                          <button
                            type="button"
                            onClick={() => setExpandedDetails((p) => ({ ...p, [row.index]: !p[row.index] }))}
                            className="min-h-[36px] text-[11px] text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1"
                          >
                            {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            <span>Source details</span>
                          </button>
                        )}
                        {sourceLink && (
                          <a
                            href={sourceLink.href}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[36px] text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-1"
                          >
                            <span>{sourceLink.label}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {canToggleSkip && (
                          <button
                            type="button"
                            onClick={() => openManualSearch(row.index)}
                            className="min-h-[36px] ml-auto px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1.5"
                          >
                            <Search className="w-3.5 h-3.5" />
                            <span>Search</span>
                          </button>
                        )}
                      </div>

                      {showDetails && (
                        <div className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-400 break-words">
                          Original title: <span className="text-zinc-200">{row.rawTitle}</span>
                        </div>
                      )}

                      {candidates.length > 0 && (row.effectiveStatus === 'Review' || candidates.length > 1 || m?.userSelected) && (
                        <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                          <p className="text-[10px] text-zinc-400 uppercase font-semibold">
                            Select recording ({candidates.length})
                          </p>
                          {candidates.map((cand) => {
                            const isChosen = m?.selected?.id === cand.id;
                            const cDur = formatDuration(cand.duration);
                            return (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() => selectCandidate(row.index, cand)}
                                className={`w-full min-h-[48px] p-2 rounded-xl border text-left flex items-center gap-2.5 ${
                                  isChosen
                                    ? 'bg-brand-500/15 border-brand-500/60 text-white'
                                    : 'bg-zinc-900 border-zinc-800 hover:border-zinc-600 text-zinc-200'
                                }`}
                              >
                                <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-800 flex-shrink-0">
                                  <CoverImage src={cand.image} alt={cand.title} className="w-full h-full object-cover" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold break-words">{cand.title}</p>
                                  <p className="text-[11px] text-zinc-400 break-words">
                                    {cand.artist || 'Artist unavailable'}
                                    {cand.album ? ` · ${cand.album}` : ''}
                                    {cDur ? ` · ${cDur}` : ''}
                                  </p>
                                </div>
                                <div className={`w-5 h-5 rounded-full border flex items-center justify-center flex-shrink-0 ${
                                  isChosen ? 'bg-brand-500 border-brand-500 text-black' : 'border-zinc-600'
                                }`}>
                                  {isChosen && <Check className="w-3.5 h-3.5" />}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
            </ol>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                className="min-h-[44px] px-4 rounded-xl bg-zinc-800 text-zinc-200 font-semibold"
                onClick={() => {
                  setReview(null);
                  setMatchState({});
                  setError('');
                }}
              >
                Back
              </button>
              <button
                type="button"
                disabled={(!review.destination && !name.trim()) || !importableCount}
                className={button}
                onClick={confirm}
              >
                Import Playlist
              </button>
            </div>
          </>
        )}
      </fieldset>

      {searchIdx !== null && (
        <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
          <div className="bg-[#121215] border border-zinc-800 rounded-t-2xl sm:rounded-2xl w-full max-w-md max-h-[85dvh] p-4 flex flex-col space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-white uppercase">Search Catalogue</h4>
              <button type="button" onClick={() => setSearchIdx(null)} aria-label="Close search" className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runManualSearch(searchQuery)}
                placeholder="Song title or artist..."
                className={field}
              />
              <button type="button" onClick={() => runManualSearch(searchQuery)} className={button}>
                Go
              </button>
            </div>
            <button
              type="button"
              disabled={ytLoading || !searchQuery.trim()}
              onClick={runYouTubeFallback}
              className="min-h-[40px] w-full py-1.5 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-semibold text-zinc-300"
            >
              {ytLoading ? 'Searching YouTube...' : 'Search YouTube (Fallback)'}
            </button>
            {ytNote && <p className="text-[11px] text-amber-300">{ytNote}</p>}
            <div className="overflow-y-auto space-y-1.5 flex-1">
              {searching && <p className="text-center text-zinc-400 py-3">Searching...</p>}
              {!searching && searchResults.map((song) => (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => chooseSearchResult(song)}
                  className="w-full min-h-[48px] p-2 rounded-xl bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800 text-left flex items-center gap-2.5"
                >
                  <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-800 flex-shrink-0">
                    <CoverImage src={song.image} alt={song.title} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white break-words">{song.title}</p>
                    <p className="text-[10px] text-zinc-400 break-words">
                      {song.artist || (Array.isArray(song.singers) ? song.singers.join(', ') : 'Artist unavailable')}
                    </p>
                  </div>
                </button>
              ))}
              {!searching && !ytLoading && searchResults.length === 0 && (
                <p className="text-center text-xs text-zinc-500 py-4">No matching songs found.</p>
              )}
            </div>
          </div>
        </div>
      )}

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
            type="button"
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
