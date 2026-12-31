import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  Search,
  Upload,
  Music2,
  Check,
  X,
} from 'lucide-react';
import api from '../../services/api';
import { parseImportPayload, MAX_IMPORT_BYTES, MAX_IMPORT_SONGS } from '../../lib/playlistParser';
import {
  SPOTIFY_MATCH_BATCH_SIZE,
  initSpotifyImportState,
  markDuplicatesInOrder,
  summarizeSpotifyRows,
  runResumableMatching,
  getOrderedSelectedSongIds,
} from '../../lib/spotifyImportBatch';

const FALLBACK_COVER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#27272a"/><circle cx="40" cy="40" r="16" fill="#52525b"/></svg>'
);

export default function SpotifyPublicImportTab({ onImported, onClose }) {
  const [url, setUrl] = useState('');
  const [loadingSource, setLoadingSource] = useState(false);
  const [error, setError] = useState('');

  const [meta, setMeta] = useState(null); // { title, artwork, extractedCount, reportedTotal, truncated, complete, warnings, source }
  const [rows, setRows] = useState([]);
  const [nextIndex, setNextIndex] = useState(0);
  const [matching, setMatching] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const [filter, setFilter] = useState('all'); // all | matched | unmatched | duplicate
  const [playlistName, setPlaylistName] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedPlaylist, setSavedPlaylist] = useState(null);

  const [manualIdx, setManualIdx] = useState(null);
  const [manualQuery, setManualQuery] = useState('');
  const [manualResults, setManualResults] = useState([]);
  const [searchingManual, setSearchingManual] = useState(false);

  const abortRef = useRef(false);
  const summary = useMemo(() => summarizeSpotifyRows(rows), [rows]);

  const startOrResumeMatching = async (initialRows = rows, startAt = nextIndex) => {
    abortRef.current = false;
    setMatching(true);
    setInterrupted(false);
    setError('');
    try {
      const res = await runResumableMatching({
        rows: initialRows,
        batchSize: SPOTIFY_MATCH_BATCH_SIZE,
        startIndex: startAt,
        isAborted: () => abortRef.current,
        matchBatchFn: async (items) => {
          const { data } = await api.post('/playlists/import/match', {
            items: items.map((t) => ({
              title: t.title,
              artist: t.artist || '',
              album: t.album || '',
              duration: Number(t.duration) || 0,
              sourceUrl: t.sourceUrl || null,
              raw: t.raw || t.title,
            })),
          });
          return data?.results || [];
        },
        onProgress: ({ done, rows: updated }) => {
          setNextIndex(done);
          setRows(markDuplicatesInOrder(updated));
        },
      });
      setRows(res.rows);
      setNextIndex(res.nextIndex);
      setInterrupted(res.interrupted);
    } catch (err) {
      setInterrupted(true);
      setError(err.response?.data?.message || 'Matching paused due to an error. Tap Resume to continue without losing progress.');
    } finally {
      setMatching(false);
    }
  };

  const handleLoadPublicUrl = async () => {
    setError('');
    setSavedPlaylist(null);
    if (!url.trim()) {
      setError('Please paste a public Spotify playlist URL.');
      return;
    }
    setLoadingSource(true);
    try {
      const { data } = await api.post('/playlists/import/spotify-public', { url: url.trim() });
      const initial = initSpotifyImportState(data.tracks || []);
      setMeta({
        source: 'spotify-public-embed',
        title: data.title || 'Spotify Playlist',
        artwork: data.artwork || null,
        extractedCount: data.extractedCount ?? initial.length,
        reportedTotal: data.reportedTotal ?? null,
        truncated: Boolean(data.truncated),
        complete: Boolean(data.complete),
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      });
      setPlaylistName((data.title || 'Spotify Playlist').slice(0, 100));
      setRows(initial);
      setNextIndex(0);
      if (initial.length > 0) {
        await startOrResumeMatching(initial, 0);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load this public Spotify playlist. Try uploading a CSV or JSON export.');
    } finally {
      setLoadingSource(false);
    }
  };

  const handleUploadFile = async (e) => {
    setError('');
    setSavedPlaylist(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setError(`File exceeds ${Math.round(MAX_IMPORT_BYTES / (1024 * 1024))} MB limit.`);
      e.target.value = '';
      return;
    }
    const isJson = /\.json$/i.test(file.name);
    const isCsv = /\.csv$/i.test(file.name);
    if (!isJson && !isCsv) {
      setError('Please upload a .csv or .json playlist export file.');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseImportPayload({ type: isJson ? 'json' : 'csv', content: text });
      const songs = parsed?.songs || [];
      if (songs.length === 0) {
        setError('No tracks found in the uploaded file.');
        return;
      }
      if (songs.length > MAX_IMPORT_SONGS) {
        setError(`Too many tracks (${songs.length}). Maximum is ${MAX_IMPORT_SONGS}.`);
        return;
      }
      const initial = initSpotifyImportState(songs);
      const cleanName = file.name.replace(/\.(csv|json)$/i, '').slice(0, 100) || 'Imported Spotify Playlist';
      setMeta({
        source: isJson ? 'json' : 'csv',
        title: cleanName,
        artwork: null,
        extractedCount: initial.length,
        reportedTotal: initial.length,
        truncated: false,
        complete: true,
        warnings: [],
      });
      setPlaylistName(cleanName);
      setRows(initial);
      setNextIndex(0);
      await startOrResumeMatching(initial, 0);
    } catch (err) {
      setError(err.message || 'Could not parse uploaded CSV/JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleManualSearch = async () => {
    if (!manualQuery.trim()) return;
    setSearchingManual(true);
    try {
      const { data } = await api.get('/music/search', { params: { query: manualQuery.trim(), type: 'songs' } });
      setManualResults(data?.data?.songs || []);
    } catch {
      setManualResults([]);
    } finally {
      setSearchingManual(false);
    }
  };

  const handlePickManual = (song) => {
    if (manualIdx === null) return;
    setRows((prev) => markDuplicatesInOrder(prev.map((r, i) => (
      i === manualIdx
        ? {
            ...r,
            status: 'matched',
            skipped: false,
            manual: true,
            selected: {
              id: song.id,
              canonicalId: song.canonicalId || song.id,
              title: song.title,
              artist: song.artist || '',
              album: song.album || '',
              image: song.image || null,
            },
          }
        : r
    ))));
    setManualIdx(null);
    setManualResults([]);
  };

  const handleSave = async () => {
    setError('');
    const songIds = getOrderedSelectedSongIds(rows);
    if (songIds.length === 0) {
      setError('Select at least one matched song to save.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post('/playlists/import/commit', {
        name: playlistName.trim() || meta?.title || 'Spotify Playlist',
        description: `Imported from Spotify (${meta?.source || 'public'})`,
        isPublic: false,
        source: meta?.source || 'spotify-public-embed',
        songIds,
        counts: {
          total: summary.total,
          matched: summary.matched,
          uncertain: 0,
          notFound: summary.unmatched,
        },
      });
      if (data?.success) {
        setSavedPlaylist(data.playlist);
        onImported?.(data.playlist);
      } else {
        setError(data?.message || 'Could not save playlist.');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save playlist.');
    } finally {
      setSaving(false);
    }
  };

  const visibleRows = useMemo(() => {
    return rows.map((r, idx) => ({ ...r, idx })).filter((r) => {
      if (filter === 'matched') return !r.duplicate && (r.status === 'matched' || Boolean(r.selected));
      if (filter === 'unmatched') return !r.selected && r.status !== 'pending';
      if (filter === 'duplicate') return r.duplicate;
      return true;
    });
  }, [rows, filter]);

  const progressPct = summary.total > 0 ? Math.round((nextIndex / summary.total) * 100) : 0;

  return (
    <div className="space-y-4" data-testid="spotify-public-tab">
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Credential-free URL input + CSV/JSON upload */}
      <div className="space-y-3 rounded-xl bg-zinc-900/70 border border-zinc-800 p-3.5">
        <label className="block text-xs font-semibold text-zinc-200">
          Public Spotify Playlist URL (no API key or login needed)
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            data-testid="spotify-url-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://open.spotify.com/playlist/..."
            className="flex-1 min-h-[44px] rounded-xl bg-zinc-950 border border-zinc-700 px-3 text-sm text-white placeholder-zinc-500"
          />
          <button
            type="button"
            data-testid="spotify-load-btn"
            disabled={loadingSource || matching}
            onClick={handleLoadPublicUrl}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-bold text-xs inline-flex items-center justify-center gap-1.5"
          >
            {loadingSource ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Load Playlist
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/80">
          <span className="text-[11px] text-zinc-400">
            For 300–{MAX_IMPORT_SONGS.toLocaleString()} tracks (no 100-track embed limit):
          </span>
          <label className="min-h-[44px] px-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Upload CSV / JSON
            <input type="file" accept=".csv,.json,text/csv,application/json" onChange={handleUploadFile} className="sr-only" />
          </label>
        </div>
      </div>

      {/* Playlist header + completeness warnings */}
      {meta && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-3 p-3 rounded-xl bg-zinc-900 border border-zinc-800">
            {meta.artwork ? (
              <img
                src={meta.artwork}
                alt=""
                referrerPolicy="no-referrer"
                onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_COVER; }}
                className="w-14 h-14 rounded-lg object-cover bg-zinc-800 flex-shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-lg bg-zinc-800 flex items-center justify-center flex-shrink-0">
                <Music2 className="w-6 h-6 text-zinc-500" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white truncate">{meta.title}</p>
              <p className="text-xs text-zinc-400">
                {meta.extractedCount} track{meta.extractedCount === 1 ? '' : 's'} loaded
                {meta.reportedTotal !== null ? ` of ${meta.reportedTotal}` : ''}
                {meta.complete ? ' · Complete' : ' · Incomplete'}
              </p>
            </div>
          </div>

          {meta.warnings?.map((w, i) => (
            <div
              key={i}
              role="alert"
              data-testid="spotify-completeness-warning"
              className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Progress bar & pause/resume */}
      {rows.length > 0 && (matching || interrupted || summary.pending > 0) && (
        <div className="space-y-2 p-3 rounded-xl bg-zinc-900 border border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-300">
            <span>{matching ? `Matching batches of ${SPOTIFY_MATCH_BATCH_SIZE}...` : 'Matching paused'}</span>
            <span>{nextIndex} / {summary.total} ({progressPct}%)</span>
          </div>
          <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${progressPct}%` }} />
          </div>
          <div className="flex gap-2">
            {matching ? (
              <button
                type="button"
                onClick={() => { abortRef.current = true; }}
                className="min-h-[44px] px-3 rounded-lg bg-zinc-800 text-xs text-white inline-flex items-center gap-1.5"
              >
                <Pause className="w-3.5 h-3.5" /> Pause
              </button>
            ) : summary.pending > 0 ? (
              <button
                type="button"
                onClick={() => startOrResumeMatching(rows, nextIndex)}
                className="min-h-[44px] px-3 rounded-lg bg-emerald-500 text-black font-bold text-xs inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" /> Resume ({summary.pending} left)
              </button>
            ) : null}
          </div>
        </div>
      )}

      {/* Counts, Filters & Review List */}
      {rows.length > 0 && !savedPlaylist && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: `All (${summary.total})` },
              { id: 'matched', label: `Matched (${summary.matched})` },
              { id: 'unmatched', label: `Unmatched (${summary.unmatched})` },
              { id: 'duplicate', label: `Duplicates (${summary.duplicates})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`min-h-[36px] px-3 rounded-full text-xs font-semibold ${
                  filter === t.id ? 'bg-brand-500 text-black' : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {visibleRows.slice(0, 200).map((r) => (
              <div key={r.position} className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center gap-2.5 text-xs">
                <span className="text-zinc-500 w-7 text-right tabular-nums flex-shrink-0">{r.position + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-white truncate">{r.selected?.title || r.query.title}</p>
                  <p className="text-zinc-400 truncate">{r.selected?.artist || r.query.artist}</p>
                </div>
                {r.duplicate ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-semibold">Duplicate</span>
                ) : r.selected ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold">Matched</span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 text-[10px] font-semibold">{r.status === 'pending' ? 'Pending' : 'Unmatched'}</span>
                )}
                <button
                  type="button"
                  aria-label={`Search match for ${r.query.title}`}
                  onClick={() => { setManualIdx(r.idx); setManualQuery(`${r.query.title} ${r.query.artist}`.trim()); setManualResults([]); }}
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-200 inline-flex items-center justify-center"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={r.skipped ? `Include ${r.query.title}` : `Skip ${r.query.title}`}
                  onClick={() => setRows((prev) => markDuplicatesInOrder(prev.map((it, i) => (i === r.idx ? { ...it, skipped: !it.skipped } : it))))}
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-zinc-800 text-zinc-300 inline-flex items-center justify-center"
                >
                  {r.skipped ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <X className="w-3.5 h-3.5" />}
                </button>
              </div>
            ))}
            {visibleRows.length > 200 && (
              <p className="text-[11px] text-zinc-400 text-center py-1">
                Showing first 200 of {visibleRows.length} rows in preview (all {summary.selected} selected tracks will be saved in original order).
              </p>
            )}
          </div>

          {manualIdx !== null && (
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-700 space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualQuery}
                  onChange={(e) => setManualQuery(e.target.value)}
                  className="flex-1 min-h-[40px] rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 text-xs text-white"
                />
                <button type="button" onClick={handleManualSearch} className="min-h-[40px] px-3 rounded-lg bg-brand-500 text-black font-bold text-xs">
                  {searchingManual ? 'Searching...' : 'Search'}
                </button>
                <button type="button" onClick={() => setManualIdx(null)} className="min-h-[40px] px-2.5 rounded-lg bg-zinc-800 text-xs text-zinc-300">
                  Close
                </button>
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {manualResults.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handlePickManual(s)}
                    className="w-full text-left p-2 rounded-lg hover:bg-zinc-800 text-xs text-zinc-200 truncate"
                  >
                    {s.title} — <span className="text-zinc-400">{s.artist}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Save */}
          <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-zinc-800">
            <input
              type="text"
              value={playlistName}
              maxLength={100}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="Playlist name"
              className="flex-1 min-h-[44px] rounded-xl bg-zinc-950 border border-zinc-700 px-3 text-sm text-white"
            />
            <button
              type="button"
              data-testid="spotify-save-btn"
              disabled={saving || matching || summary.selected === 0}
              onClick={handleSave}
              className="min-h-[44px] px-5 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-xs inline-flex items-center justify-center gap-1.5"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Save {summary.selected} Songs
            </button>
          </div>
        </div>
      )}

      {savedPlaylist && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 space-y-2 text-sm">
          <p className="font-bold">Saved &quot;{savedPlaylist.name}&quot;!</p>
          <button type="button" onClick={onClose} className="min-h-[44px] px-4 rounded-xl bg-emerald-500 text-black font-bold text-xs">
            Done
          </button>
        </div>
      )}
    </div>
  );
}
