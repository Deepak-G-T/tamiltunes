import React, { useState } from 'react';
import { Upload, CheckCircle2, AlertTriangle, XCircle, Download, Loader2, Music2, ArrowRight, ArrowLeft, Check } from 'lucide-react';
import api from '../../services/api';
import {
  validateImportFile,
  parseImportInput,
  chunkRows,
  IMPORT_BATCH_SIZE,
  MAX_IMPORT_ROWS,
} from '../../lib/importParsers';
import {
  buildReviewItems,
  acceptItem,
  skipItem,
  pickAlternative,
  acceptAllMatched,
  dedupeAcceptedBySongGroup,
  exportUnmatchedCsv,
  markImportedDescription,
} from '../../lib/importReviewState';

const FALLBACK_ART = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#27272a"/><circle cx="40" cy="40" r="16" fill="#52525b"/></svg>'
);

const ConfidenceBadge = ({ status, confidence }) => {
  const pct = Math.round((confidence || 0) * 100);
  if (status === 'matched') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Matched {pct}%
      </span>
    );
  }
  if (status === 'ambiguous') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
        <AlertTriangle className="w-3 h-3" aria-hidden="true" /> Ambiguous {pct}%
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
      <XCircle className="w-3 h-3" aria-hidden="true" /> Not found
    </span>
  );
};

const ImportFlow = ({ onSaved }) => {
  const [step, setStep] = useState(1); // 1 Add list, 2 Review matches, 3 Save
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [matching, setMatching] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [reviewItems, setReviewItems] = useState([]);
  const [playlistName, setPlaylistName] = useState('Imported Tamil Playlist');
  const [saving, setSaving] = useState(false);
  const [saveSummary, setSaveSummary] = useState(null);

  const handleFileChange = async (e) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    const valid = validateImportFile(file);
    if (!valid.ok) {
      setError(valid.error);
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      setRawText(text);
    } catch {
      setError('Could not read the selected file.');
    }
  };

  const handleMatch = async () => {
    setError('');
    const parsed = parseImportInput(rawText, fileName);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (parsed.rows.length === 0) {
      setError('No valid song rows found.');
      return;
    }

    const batches = chunkRows(parsed.rows, IMPORT_BATCH_SIZE);
    setMatching(true);
    setProgress({ done: 0, total: parsed.rows.length });
    const allResults = [];

    try {
      for (const batch of batches) {
        const { data } = await api.post('/import/match', { rows: batch });
        if (data?.success && Array.isArray(data.results)) {
          allResults.push(...data.results);
        }
        setProgress({ done: allResults.length, total: parsed.rows.length });
      }
      setReviewItems(buildReviewItems(allResults));
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to match songs. Please try again.');
    } finally {
      setMatching(false);
    }
  };

  const handleDownloadUnmatched = () => {
    const csv = exportUnmatchedCsv(reviewItems);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'unmatched-songs.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSavePlaylist = async () => {
    setError('');
    const name = playlistName.trim();
    if (!name) {
      setError('Please enter a playlist name.');
      return;
    }
    const { songs, duplicatesSkipped } = dedupeAcceptedBySongGroup(reviewItems);
    if (songs.length === 0) {
      setError('Accept at least one song before saving.');
      return;
    }
    setSaving(true);
    try {
      const { data: created } = await api.post('/playlists', {
        name,
        description: markImportedDescription(`Imported ${songs.length} songs`),
      });
      const playlistId = created?.playlist?.id;
      const batches = chunkRows(songs, 100);
      let added = 0;
      let serverSkipped = 0;
      for (const batch of batches) {
        const { data: bulkRes } = await api.post(`/playlists/${playlistId}/songs/bulk`, {
          songs: batch.map((song) => ({
            songId: song.id,
            title: song.title,
            artist: song.artist || undefined,
            album: song.albumDisplay || undefined, // fail-closed: never send raw unverified album
            image: song.image || undefined,
            duration: song.duration || undefined,
            streamUrl: song.streamUrl || undefined,
          })),
        });
        added += Number(bulkRes?.added || 0);
        serverSkipped += Number(bulkRes?.skipped || 0);
      }
      const summary = { playlistId, name, added, duplicatesSkipped: duplicatesSkipped + serverSkipped };
      setSaveSummary(summary);
      if (onSaved) onSaved(summary);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save playlist.');
    } finally {
      setSaving(false);
    }
  };

  const acceptedCount = reviewItems.filter((i) => i.action === 'accept' && i.selectedSong).length;
  const matchedCount = reviewItems.filter((i) => i.status === 'matched').length;
  const unmatchedCount = reviewItems.filter((i) => i.status === 'not_found' || i.action === 'skip').length;
  const progressPct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="space-y-5" data-testid="import-flow">
      {/* Step indicator */}
      <ol className="flex items-center gap-2 text-xs sm:text-sm" aria-label="Import steps">
        {[
          { id: 1, label: '1. Add list' },
          { id: 2, label: '2. Review matches' },
          { id: 3, label: '3. Save' },
        ].map((s) => (
          <li
            key={s.id}
            className={`px-3 py-1.5 rounded-full font-semibold ${
              step === s.id
                ? 'bg-brand-500 text-black'
                : step > s.id
                  ? 'bg-white/15 text-white'
                  : 'bg-white/5 text-zinc-500'
            }`}
          >
            {s.label}
          </li>
        ))}
      </ol>

      {error && (
        <div role="alert" className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-sm">
          {error}
        </div>
      )}

      {/* STEP 1: Add list */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-surface-2 p-4 space-y-3">
            <label htmlFor="import-file" className="inline-flex items-center gap-2 min-h-11 px-4 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-white cursor-pointer">
              <Upload className="w-4 h-4" aria-hidden="true" />
              Choose .txt or .csv (max 1 MB, {MAX_IMPORT_ROWS} songs)
              <input
                id="import-file"
                type="file"
                accept=".txt,.csv,text/plain,text/csv"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            {fileName && <p className="text-xs text-zinc-400">Selected: {fileName}</p>}
            <div>
              <label htmlFor="import-textarea" className="block text-xs text-zinc-400 mb-1.5">
                Or paste songs (&quot;Title - Artist&quot; per line, or Spotify export CSV):
              </label>
              <textarea
                id="import-textarea"
                data-testid="import-textarea"
                rows={7}
                value={rawText}
                onChange={(e) => { setRawText(e.target.value); setFileName(''); }}
                placeholder={'Munbe Vaa - Shreya Ghoshal\nRowdy Baby - Dhanush\nVaseegara - Bombay Jayashri'}
                className="w-full rounded-lg bg-zinc-950 border border-white/10 p-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {matching && (
            <div className="space-y-1.5" role="status" aria-live="polite">
              <div className="flex justify-between text-xs text-zinc-400">
                <span>Matching songs...</span>
                <span>{progress.done} / {progress.total} ({progressPct}%)</span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-brand-500 transition-all" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}

          <button
            type="button"
            data-testid="import-match-btn"
            disabled={matching || !rawText.trim()}
            onClick={handleMatch}
            className="min-h-11 px-5 rounded-full bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-sm inline-flex items-center gap-2"
          >
            {matching ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            Find matches
          </button>
        </div>
      )}

      {/* STEP 2: Review matches (mandatory, no auto-save) */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="import-accept-all"
              onClick={() => setReviewItems((prev) => acceptAllMatched(prev))}
              disabled={matchedCount === 0}
              className="min-h-11 px-4 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold disabled:opacity-40"
            >
              Accept all matched ({matchedCount})
            </button>
            <button
              type="button"
              data-testid="import-download-unmatched"
              onClick={handleDownloadUnmatched}
              disabled={unmatchedCount === 0}
              className="min-h-11 px-4 rounded-full bg-white/10 hover:bg-white/15 text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Unmatched CSV ({unmatchedCount})
            </button>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-11 px-4 rounded-full bg-white/5 hover:bg-white/10 text-zinc-300 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Back
            </button>
          </div>

          <div className="space-y-3">
            {reviewItems.map((item) => {
              const shown = item.selectedSong || item.best;
              return (
                <div
                  key={item.key}
                  data-testid="import-review-row"
                  className="rounded-xl border border-white/10 bg-surface-2 p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {shown ? (
                      <img
                        src={shown.image || FALLBACK_ART}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_ART; }}
                        className="w-12 h-12 rounded-md object-cover bg-zinc-800 flex-shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-md bg-zinc-800 flex items-center justify-center flex-shrink-0">
                        <Music2 className="w-5 h-5 text-zinc-500" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-zinc-400 truncate">Input: {item.row.title}{item.row.artist ? ` — ${item.row.artist}` : ''}</p>
                      {shown ? (
                        <>
                          <p className="text-sm font-semibold text-white truncate">{shown.title}</p>
                          <p className="text-xs text-zinc-300 truncate">
                            {shown.artist}
                            {/* Fail-closed: show albumDisplay only, blank when unverified */}
                            {shown.albumDisplay ? ` · ${shown.albumDisplay}` : ''}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-zinc-500">No match found</p>
                      )}
                      <div className="mt-1">
                        <ConfidenceBadge status={item.status} confidence={item.confidence} />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {shown && (
                      <button
                        type="button"
                        aria-label={`Accept ${shown.title}`}
                        onClick={() => setReviewItems((prev) => acceptItem(prev, item.key))}
                        className={`min-h-11 px-3 rounded-lg text-xs font-semibold ${
                          item.action === 'accept' ? 'bg-emerald-500 text-black' : 'bg-white/10 text-white hover:bg-white/20'
                        }`}
                      >
                        {item.action === 'accept' ? 'Accepted' : 'Accept'}
                      </button>
                    )}
                    {item.alternatives.length > 0 && (
                      <select
                        aria-label={`Pick alternative for ${item.row.title}`}
                        value=""
                        onChange={(e) => {
                          const picked = item.alternatives.find((a) => a.id === e.target.value);
                          if (picked) setReviewItems((prev) => pickAlternative(prev, item.key, picked));
                        }}
                        className="min-h-11 px-2.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-200 max-w-[180px]"
                      >
                        <option value="">Alternatives ({item.alternatives.length})</option>
                        {item.alternatives.map((alt) => (
                          <option key={alt.id} value={alt.id}>
                            {alt.title} — {alt.artist}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      aria-label={`Skip ${item.row.title}`}
                      onClick={() => setReviewItems((prev) => skipItem(prev, item.key))}
                      className={`min-h-11 px-3 rounded-lg text-xs font-semibold ${
                        item.action === 'skip' ? 'bg-zinc-700 text-zinc-200' : 'bg-white/5 text-zinc-300 hover:bg-white/15'
                      }`}
                    >
                      Skip
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="import-continue-save"
            disabled={acceptedCount === 0}
            onClick={() => setStep(3)}
            className="min-h-11 px-5 rounded-full bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-sm inline-flex items-center gap-2"
          >
            Continue to save ({acceptedCount}) <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* STEP 3: Save */}
      {step === 3 && (
        <div className="rounded-xl border border-white/10 bg-surface-2 p-5 space-y-4">
          {saveSummary ? (
            <div className="space-y-3" data-testid="import-save-success">
              <div className="inline-flex items-center gap-2 text-emerald-300 font-semibold">
                <Check className="w-5 h-5" aria-hidden="true" />
                Saved &quot;{saveSummary.name}&quot; ({saveSummary.added} songs added
                {saveSummary.duplicatesSkipped > 0 ? `, ${saveSummary.duplicatesSkipped} duplicate(s) skipped` : ''})
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => { setStep(1); setRawText(''); setReviewItems([]); setSaveSummary(null); }}
                  className="min-h-11 px-4 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-white"
                >
                  Import another list
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="import-playlist-name" className="block text-xs text-zinc-400 mb-1.5">
                  Playlist name
                </label>
                <input
                  id="import-playlist-name"
                  data-testid="import-playlist-name"
                  type="text"
                  maxLength={100}
                  value={playlistName}
                  onChange={(e) => setPlaylistName(e.target.value)}
                  className="w-full max-w-md min-h-11 rounded-lg bg-zinc-950 border border-white/10 px-3 text-sm text-white focus:outline-none focus:border-brand-500"
                />
              </div>
              <p className="text-sm text-zinc-300">
                Ready to save <strong>{dedupeAcceptedBySongGroup(reviewItems).songs.length}</strong> unique song(s)
                (duplicates are skipped automatically by song group).
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="min-h-11 px-4 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-zinc-200 inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to review
                </button>
                <button
                  type="button"
                  data-testid="import-save-btn"
                  disabled={saving}
                  onClick={handleSavePlaylist}
                  className="min-h-11 px-5 rounded-full bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-sm inline-flex items-center gap-2"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
                  Save playlist
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ImportFlow;
