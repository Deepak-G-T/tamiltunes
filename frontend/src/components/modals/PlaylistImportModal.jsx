import React, { useState, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Search,
  Download,
  ListMusic,
  Loader2,
  Globe,
  Lock,
  Check,
  Clipboard,
  RotateCcw,
} from 'lucide-react';
import api from '../../services/api';
import CoverImage from '../common/CoverImage';
import {
  parseImportPayload,
  detectExternalPlaylistLink,
  MAX_IMPORT_BYTES,
} from '../../lib/playlistParser';

const BATCH_SIZE = 20;

export default function PlaylistImportModal({ isOpen, onClose, onImported }) {
  const [step, setStep] = useState('input'); // 'input' | 'matching' | 'review' | 'success'
  const [sourceType, setSourceType] = useState('text'); // 'text' | 'file'
  const [textContent, setTextContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [fileType, setFileType] = useState('csv');

  // Playlist metadata & destination
  const [playlistName, setPlaylistName] = useState('Imported Playlist');
  const [isPublic, setIsPublic] = useState(false);
  const [destinationMode, setDestinationMode] = useState('new'); // 'new' | 'existing'
  const [destinationPlaylistId, setDestinationPlaylistId] = useState('');
  const [existingPlaylists, setExistingPlaylists] = useState([]);
  const [unavailableFromSource, setUnavailableFromSource] = useState(0);
  const [importProvider, setImportProvider] = useState('text');
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [urlFallbackHint, setUrlFallbackHint] = useState(false);

  // Matching state
  const [matchProgress, setMatchProgress] = useState(0);
  const [matchCount, setMatchCount] = useState(0);
  const [totalToMatch, setTotalToMatch] = useState(0);
  const abortRef = useRef(false);

  // Review state
  const [reviewedItems, setReviewedItems] = useState([]);
  const [reviewFilter, setReviewFilter] = useState('all'); // 'all' | 'matched' | 'uncertain' | 'not_found'
  const [manualSearchIdx, setManualSearchIdx] = useState(null);
  const [manualSearchQuery, setManualSearchQuery] = useState('');
  const [manualSearchResults, setManualSearchResults] = useState([]);
  const [isSearchingManual, setIsSearchingManual] = useState(false);
  const [ytFallbackLoading, setYtFallbackLoading] = useState(false);
  const [ytFallbackNote, setYtFallbackNote] = useState('');

  // Confirmation dialogs
  const [showAcceptAllModal, setShowAcceptAllModal] = useState(false);
  const [showConfirmCommitModal, setShowConfirmCommitModal] = useState(false);

  // Commit state
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitError, setCommitError] = useState('');
  const [duplicateConflict, setDuplicateConflict] = useState(null);
  const [createdPlaylist, setCreatedPlaylist] = useState(null);
  const [commitSummary, setCommitSummary] = useState(null);

  // Reset when closing
  const handleClose = () => {
    abortRef.current = true;
    setStep('input');
    setTextContent('');
    setFileName('');
    setFileContent('');
    setReviewedItems([]);
    setReviewFilter('all');
    setCommitError('');
    setDuplicateConflict(null);
    setUrlFallbackHint(false);
    setUnavailableFromSource(0);
    setDestinationMode('new');
    setDestinationPlaylistId('');
    setCommitSummary(null);
    setShowAcceptAllModal(false);
    setShowConfirmCommitModal(false);
    onClose();
  };

  const handlePasteClipboard = async () => {
    setCommitError('');
    try {
      if (!navigator?.clipboard?.readText) {
        setCommitError('Clipboard paste is unavailable here. Long-press the box to paste your playlist link or song list.');
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        setCommitError('Your clipboard is empty. Copy a Spotify/YouTube Music playlist link or song list first.');
        return;
      }
      setTextContent(clip.trim());
    } catch {
      setCommitError('Clipboard access was denied. Long-press inside the box to paste manually.');
    }
  };

  const loadExistingPlaylists = async () => {
    try {
      const { data } = await api.get('/playlists');
      const list = data?.playlists || data?.data?.playlists || data?.data || [];
      if (Array.isArray(list)) {
        setExistingPlaylists(list);
      }
    } catch {
      // Non-fatal: user can still create a new playlist
    }
  };

  // External playlist link detection (Spotify, YouTube Music, Apple Music)
  const detectedExternalLink = useMemo(() => {
    const raw = sourceType === 'text' ? textContent : fileContent;
    return detectExternalPlaylistLink(raw);
  }, [sourceType, textContent, fileContent]);

  // Handle file select
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      setCommitError(`File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 2 MB.`);
      return;
    }

    setFileName(file.name);
    const isJson = file.name.endsWith('.json');
    setFileType(isJson ? 'json' : 'csv');

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === 'string') {
        setFileContent(text);
      }
    };
    reader.readAsText(file);
  };

  const runBatchMatching = async (songsToMatch) => {
    setStep('matching');
    abortRef.current = false;
    setTotalToMatch(songsToMatch.length);
    setMatchCount(0);
    setMatchProgress(0);

    const allResults = [];
    for (let i = 0; i < songsToMatch.length; i += BATCH_SIZE) {
      if (abortRef.current) break;

      const batch = songsToMatch.slice(i, i + BATCH_SIZE);
      try {
        const { data } = await api.post('/playlists/import/match', { items: batch });
        if (data?.results) {
          allResults.push(...data.results);
        }
      } catch (err) {
        const msg = err.response?.status === 429
          ? 'Daily lookup limit reached'
          : "couldn't check - retry";
        for (const item of batch) {
          allResults.push({
            status: 'error',
            query: item,
            error: msg,
            selected: null,
            candidates: [],
          });
        }
      }

      const done = Math.min(i + batch.length, songsToMatch.length);
      setMatchCount(done);
      setMatchProgress(Math.round((done / songsToMatch.length) * 100));
    }

    if (abortRef.current) return;

    // Preserve original imported playlist order
    const reviewRows = allResults.map((r, idx) => ({
      index: idx,
      query: r.query,
      status: r.status, // 'matched' | 'uncertain' | 'not_found' | 'error'
      confidence: r.confidence || r.selected?.confidence || null,
      error: r.error,
      selected: r.selected, // null or candidate object
      candidates: r.candidates || [],
      skipped: r.status === 'not_found' || r.status === 'error',
    }));

    setReviewedItems(reviewRows);
    setReviewFilter('all');
    loadExistingPlaylists();
    setStep('review');
  };

  // Step 1: Parse input or fetch external URL and start matching
  const handleStartImport = async () => {
    setCommitError('');
    setUrlFallbackHint(false);
    const raw = sourceType === 'text' ? textContent : fileContent;
    const type = sourceType === 'text' ? 'text' : fileType;

    if (!raw.trim()) {
      setCommitError('Please paste a playlist URL, song titles, or upload a CSV file first.');
      return;
    }

    if (sourceType === 'text' && detectedExternalLink && (detectedExternalLink.service === 'spotify' || detectedExternalLink.service === 'youtube-music')) {
      setIsFetchingUrl(true);
      try {
        const { data } = await api.post('/playlists/import/url', { url: raw.trim() });
        if (!data?.success || !Array.isArray(data.songs) || data.songs.length === 0) {
          setCommitError(data?.message || 'No importable tracks were found in that playlist.');
          setUrlFallbackHint(true);
          return;
        }
        setImportProvider(data.provider || detectedExternalLink.service);
        setUnavailableFromSource(Number(data.unavailableCount || 0));
        setPlaylistName(data.name || 'Imported Playlist');
        await runBatchMatching(data.songs);
      } catch (err) {
        const msg = err.response?.data?.message || err.message || 'Could not import that playlist link.';
        setCommitError(msg);
        setUrlFallbackHint(true);
      } finally {
        setIsFetchingUrl(false);
      }
      return;
    }

    let parsed;
    try {
      parsed = parseImportPayload({ type, content: raw });
    } catch (err) {
      setCommitError(err.message);
      return;
    }

    if (parsed.isExternalLink || parsed.isSpotifyLink) {
      setCommitError(parsed.message || 'This playlist link cannot be read directly. Paste song titles or upload a CSV file.');
      setUrlFallbackHint(true);
      return;
    }

    if (parsed.songs.length === 0) {
      setCommitError('No songs could be found in the provided content.');
      return;
    }

    setImportProvider(type);
    setUnavailableFromSource(0);
    if (parsed.suggestedName) {
      setPlaylistName(parsed.suggestedName);
    } else {
      setPlaylistName(`Imported Playlist (${new Date().toLocaleDateString()})`);
    }

    await runBatchMatching(parsed.songs);
  };

  const handleRetryFailedMatches = async () => {
    const failedRows = reviewedItems.filter((r) => r.status === 'error');
    if (failedRows.length === 0) return;
    setCommitError('');
    setIsFetchingUrl(true);
    try {
      const updated = [...reviewedItems];
      for (let i = 0; i < failedRows.length; i += BATCH_SIZE) {
        const chunk = failedRows.slice(i, i + BATCH_SIZE);
        const { data } = await api.post('/playlists/import/match', { items: chunk.map((r) => r.query) });
        const results = data?.results || [];
        chunk.forEach((row, idx) => {
          const r = results[idx];
          if (r) {
            updated[row.index] = {
              ...row,
              status: r.status,
              confidence: r.confidence || r.selected?.confidence || null,
              error: r.error,
              selected: r.selected,
              candidates: r.candidates || [],
              skipped: r.status === 'not_found' || r.status === 'error',
            };
          }
        });
      }
      setReviewedItems(updated);
    } catch (err) {
      setCommitError(err.response?.data?.message || 'Retry failed. Please check your connection and try again.');
    } finally {
      setIsFetchingUrl(false);
    }
  };

  // Review calculations
  const stats = useMemo(() => {
    let matched = 0;
    let uncertain = 0;
    let notFound = 0;
    let errorCount = 0;
    let includedRaw = 0;
    const seenCanon = new Set();

    for (const item of reviewedItems) {
      if (item.status === 'matched') matched++;
      else if (item.status === 'uncertain') uncertain++;
      else {
        notFound++;
        if (item.status === 'error') errorCount++;
      }

      if (!item.skipped && item.selected) {
        includedRaw++;
        seenCanon.add(item.selected.canonicalId || item.selected.id);
      }
    }

    return {
      matched,
      uncertain,
      notFound,
      errorCount,
      included: seenCanon.size,
      duplicatesConsolidated: Math.max(0, includedRaw - seenCanon.size),
    };
  }, [reviewedItems]);

  // Accept all suggestions
  const handleAcceptAllSuggestions = () => {
    setReviewedItems((prev) =>
      prev.map((row) => {
        if (row.status === 'uncertain' && row.candidates.length > 0) {
          return {
            ...row,
            selected: row.candidates[0],
            skipped: false,
          };
        }
        return row;
      })
    );
    setShowAcceptAllModal(false);
  };

  // Change selected candidate for a row
  const handleSelectCandidate = (rowIdx, cand) => {
    setReviewedItems((prev) =>
      prev.map((row, i) => (i === rowIdx ? { ...row, selected: cand, skipped: false } : row))
    );
  };

  // Toggle skip/include
  const handleToggleSkip = (rowIdx) => {
    setReviewedItems((prev) =>
      prev.map((row, i) => (i === rowIdx ? { ...row, skipped: !row.skipped } : row))
    );
  };

  // Manual search
  const openManualSearch = (rowIdx) => {
    setManualSearchIdx(rowIdx);
    const item = reviewedItems[rowIdx];
    const initialQ = [item?.query?.title, item?.query?.artist].filter(Boolean).join(' ');
    setManualSearchQuery(initialQ);
    setManualSearchResults([]);
    runManualSearch(initialQ);
  };

  const runManualSearch = async (queryText) => {
    if (!queryText?.trim()) return;
    setIsSearchingManual(true);
    setYtFallbackNote('');
    try {
      const { data } = await api.get('/music/search', { params: { query: queryText.trim(), type: 'songs' } });
      const songs = data?.data?.songs || data?.songs || [];
      setManualSearchResults(songs.slice(0, 8));
    } catch {
      setManualSearchResults([]);
    } finally {
      setIsSearchingManual(false);
    }
  };

  const runYouTubeFallbackSearch = async () => {
    const q = manualSearchQuery.trim();
    if (!q) return;
    const item = manualSearchIdx !== null ? reviewedItems[manualSearchIdx]?.query : null;
    setYtFallbackLoading(true);
    setYtFallbackNote('');
    try {
      const { data } = await api.get('/music/youtube-fallback', {
        params: {
          query: q,
          artist: item?.artist || '',
          album: item?.album || '',
          composer: item?.composer || '',
          duration: item?.duration || 0,
        },
      });
      const songs = data?.data?.songs || [];
      if (data?.data?.quotaExhausted) {
        setYtFallbackNote('YouTube search quota reached for today. Try again later.');
      } else if (songs.length === 0) {
        setYtFallbackNote('No embeddable official YouTube matches found.');
      }
      setManualSearchResults(songs.slice(0, 8));
    } catch {
      setYtFallbackNote('YouTube search failed. Please try again.');
    } finally {
      setYtFallbackLoading(false);
    }
  };

  const selectManualSearchResult = (song) => {
    if (manualSearchIdx === null) return;
    const formatted = {
      id: song.id,
      title: song.title,
      artist: song.artist || (Array.isArray(song.singers) ? song.singers.join(', ') : ''),
      album: song.album || song.movie || '',
      image: song.image || null,
      duration: song.duration || 0,
      canonicalId: song.canonicalId || song.id,
      provider: song.provider || song.source || 'jiosaavn',
      videoId: song.videoId || song.youtubeId || null,
      confidence: song.confidence || 'high',
      score: 1.0,
    };
    handleSelectCandidate(manualSearchIdx, formatted);
    setManualSearchIdx(null);
  };

  // Download "not found" text file
  const handleDownloadNotFound = () => {
    const missing = reviewedItems
      .filter((r) => !r.selected || r.skipped || r.status === 'not_found' || r.status === 'error')
      .map((r) => r.query?.raw || [r.query?.title, r.query?.artist].filter(Boolean).join(' - '));

    if (missing.length === 0) return;

    const a = document.createElement('a');
    a.href = `data:text/plain;charset=utf-8,${encodeURIComponent(missing.join('\n'))}`;
    a.download = `not_found_songs_${Date.now()}.txt`;
    a.click();
  };

  // Step 4: Commit import
  const handleCommit = async ({ allowDuplicateName = false } = {}) => {
    setCommitError('');
    setDuplicateConflict(null);
    setIsCommitting(true);

    const seenCanonical = new Set();
    const chosenSongIds = [];
    for (const r of reviewedItems) {
      if (r.skipped || !r.selected?.id) continue;
      const canon = r.selected.canonicalId || r.selected.id;
      if (seenCanonical.has(canon)) continue;
      seenCanonical.add(canon);
      chosenSongIds.push(r.selected.id);
    }

    if (chosenSongIds.length === 0) {
      setCommitError('Please select at least one song to import.');
      setIsCommitting(false);
      setShowConfirmCommitModal(false);
      return;
    }

    if (destinationMode === 'existing' && !destinationPlaylistId) {
      setCommitError('Please choose an existing playlist destination.');
      setIsCommitting(false);
      setShowConfirmCommitModal(false);
      return;
    }

    try {
      const { data } = await api.post('/playlists/import/commit', {
        name: playlistName.trim() || 'Imported Playlist',
        isPublic,
        destinationPlaylistId: destinationMode === 'existing' ? destinationPlaylistId : null,
        allowDuplicateName,
        source: importProvider || (sourceType === 'text' ? 'text' : fileType),
        songIds: chosenSongIds,
        counts: {
          total: reviewedItems.length,
          matched: stats.matched,
          uncertain: stats.uncertain,
          notFound: stats.notFound,
        },
      });

      if (data?.success && Number(data.added || 0) > 0) {
        setCreatedPlaylist(data.playlist);
        setCommitSummary({
          added: data.added,
          duplicateSkipped: Number(data.duplicateSkipped || 0) + stats.duplicatesConsolidated,
          created: data.created !== false,
        });
        setStep('success');
        onImported?.(data.playlist);
      } else {
        setCommitError(data?.message || 'Import did not add any songs. Please review your selection.');
      }
    } catch (err) {
      const code = err.response?.data?.code;
      const msg = err.response?.data?.message || err.message || 'Failed to create playlist';
      if (code === 'DUPLICATE_PLAYLIST') {
        setDuplicateConflict({
          message: msg,
          existingPlaylistId: err.response?.data?.existingPlaylistId || null,
        });
      }
      setCommitError(msg);
    } finally {
      setIsCommitting(false);
      setShowConfirmCommitModal(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import playlist"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-[#09090B] border border-zinc-800 text-white rounded-2xl w-full max-w-xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800/80 bg-[#121215]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-brand-500/20 text-brand-400 flex items-center justify-center font-bold">
              <ListMusic className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Import Playlist</h2>
              <p className="text-xs text-zinc-400">Paste a Spotify / YouTube Music link, song list, or CSV</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-4">
          {commitError && (
            <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-400" />
                <span className="leading-relaxed">{commitError}</span>
              </div>
              {urlFallbackHint && step === 'input' && (
                <div className="flex flex-wrap gap-2 pl-6">
                  <button
                    type="button"
                    onClick={() => {
                      setSourceType('file');
                      setUrlFallbackHint(false);
                      setCommitError('');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] font-semibold"
                  >
                    Upload CSV / JSON Fallback
                  </button>
                </div>
              )}
              {duplicateConflict && step === 'review' && (
                <div className="flex flex-wrap gap-2 pl-6">
                  {duplicateConflict.existingPlaylistId && (
                    <button
                      type="button"
                      onClick={() => {
                        setDestinationMode('existing');
                        setDestinationPlaylistId(duplicateConflict.existingPlaylistId);
                        setDuplicateConflict(null);
                        setCommitError('');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-brand-500/20 hover:bg-brand-500/30 text-brand-300 text-[11px] font-semibold"
                    >
                      Add to existing playlist
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCommit({ allowDuplicateName: true })}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] font-semibold"
                  >
                    Create duplicate anyway
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STEP 1: INPUT SOURCE */}
          {step === 'input' && (
            <div className="space-y-4">
              {/* Source Tabs */}
              <div className="flex rounded-xl bg-zinc-900/80 p-1 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setSourceType('text')}
                  className={`flex-1 min-h-[40px] py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
                    sourceType === 'text' ? 'bg-zinc-800 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Paste URL or Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSourceType('file')}
                  className={`flex-1 min-h-[40px] py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
                    sourceType === 'file' ? 'bg-zinc-800 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  <span>CSV / JSON Fallback</span>
                </button>
              </div>

              {/* External Playlist Link Notice */}
              {detectedExternalLink && (
                <div className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  detectedExternalLink.service === 'apple-music'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    : 'bg-brand-500/10 border-brand-500/30 text-zinc-200'
                }`}>
                  <ListMusic className={`w-4 h-4 flex-shrink-0 mt-0.5 ${
                    detectedExternalLink.service === 'apple-music' ? 'text-amber-400' : 'text-brand-400'
                  }`} />
                  <div className="space-y-1">
                    <p className="font-semibold text-white">{detectedExternalLink.label}</p>
                    <p className="text-[11px] leading-relaxed text-zinc-300">
                      {detectedExternalLink.service === 'apple-music'
                        ? detectedExternalLink.message
                        : 'Public playlist link ready. Tap Import below to fetch tracks and match them against TamilTunes.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Text Input Tab */}
              {sourceType === 'text' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-zinc-300">
                      Playlist URL or Song List
                    </label>
                    <button
                      type="button"
                      onClick={handlePasteClipboard}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold transition-colors"
                    >
                      <Clipboard className="w-3.5 h-3.5" />
                      <span>Paste</span>
                    </button>
                  </div>
                  <textarea
                    rows={7}
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    placeholder={`https://open.spotify.com/playlist/...\nhttps://music.youtube.com/playlist?list=...\n\nOr paste songs (one per line):\nNaa Ready - Anirudh\nKaavaalaa, Anirudh`}
                    className="w-full p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-brand-500 font-mono resize-none"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Paste a public Spotify or YouTube Music link, or one song per line (<code className="text-zinc-400">Title - Artist</code>). Max 500 songs · 2 MB.
                  </p>
                </div>
              )}

              {/* File Upload Tab */}
              {sourceType === 'file' && (
                <div className="space-y-3">
                  <label className="text-xs font-semibold text-zinc-300">
                    Upload CSV or Spotify Data Export (Playlist1.json)
                  </label>
                  <div className="border-2 border-dashed border-zinc-800 hover:border-zinc-700 rounded-2xl p-6 text-center cursor-pointer bg-zinc-950 transition-colors relative">
                    <input
                      type="file"
                      accept=".csv,.json"
                      onChange={handleFileChange}
                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    />
                    <Upload className="w-8 h-8 text-zinc-500 mx-auto mb-2" />
                    {fileName ? (
                      <p className="text-xs font-semibold text-brand-400">{fileName}</p>
                    ) : (
                      <>
                        <p className="text-xs font-semibold text-zinc-300">Click or drag & drop a file here</p>
                        <p className="text-[11px] text-zinc-500 mt-1">Supports CSV with Track & Artist columns, or Spotify JSON export (max 2 MB)</p>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: MATCHING PROGRESS */}
          {step === 'matching' && (
            <div className="py-10 text-center space-y-4">
              <Loader2 className="w-10 h-10 text-brand-400 animate-spin mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-white">Matching against TamilTunes catalogue...</h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Checked {matchCount} of {totalToMatch} songs ({matchProgress}%)
                </p>
              </div>

              {/* Progress bar */}
              <div className="w-full max-w-md mx-auto bg-zinc-800 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-brand-500 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${matchProgress}%` }}
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  abortRef.current = true;
                  setStep('input');
                }}
                className="text-xs text-zinc-400 hover:text-white underline mt-2"
              >
                Cancel matching
              </button>
            </div>
          )}

          {/* STEP 3: REVIEW SCREEN */}
          {step === 'review' && (
            <div className="space-y-4">
              {/* Settings & Destination bar */}
              <div className="space-y-3 p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs">
                <div className="flex rounded-lg bg-zinc-950 p-1 border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setDestinationMode('new')}
                    className={`flex-1 py-1.5 rounded-md text-[11px] font-semibold transition-colors ${
                      destinationMode === 'new' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    New playlist
                  </button>
                  <button
                    type="button"
                    onClick={() => setDestinationMode('existing')}
                    className={`flex-1 py-1.5 rounded-md text-[11px] font-semibold transition-colors ${
                      destinationMode === 'existing' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Existing playlist
                  </button>
                </div>

                {destinationMode === 'new' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-zinc-400 font-medium block mb-1">Playlist Name</label>
                      <input
                        type="text"
                        value={playlistName}
                        maxLength={100}
                        onChange={(e) => setPlaylistName(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-xs focus:outline-none focus:border-brand-500 font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 font-medium block mb-1">Visibility</label>
                      <button
                        type="button"
                        onClick={() => setIsPublic(!isPublic)}
                        className={`w-full py-1.5 px-3 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                          isPublic
                            ? 'bg-brand-500/10 border-brand-500/40 text-brand-400'
                            : 'bg-zinc-950 border-zinc-700 text-zinc-300'
                        }`}
                      >
                        {isPublic ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        <span>{isPublic ? 'Public' : 'Private'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="text-[11px] text-zinc-400 font-medium block mb-1">Destination Playlist</label>
                    <select
                      value={destinationPlaylistId}
                      onChange={(e) => setDestinationPlaylistId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-xs focus:outline-none focus:border-brand-500"
                    >
                      <option value="">Select a playlist...</option>
                      {existingPlaylists.map((pl) => (
                        <option key={pl.id} value={pl.id}>{pl.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Summary Stats & Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 text-xs">
                <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter import review songs">
                  <button
                    type="button"
                    onClick={() => setReviewFilter('all')}
                    aria-pressed={reviewFilter === 'all'}
                    className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-colors ${
                      reviewFilter === 'all' ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    All ({reviewedItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewFilter('matched')}
                    aria-pressed={reviewFilter === 'matched'}
                    className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-colors ${
                      reviewFilter === 'matched'
                        ? 'bg-emerald-500 text-black'
                        : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                    }`}
                  >
                    {stats.matched} matched
                  </button>
                  {stats.uncertain > 0 && (
                    <button
                      type="button"
                      onClick={() => setReviewFilter('uncertain')}
                      aria-pressed={reviewFilter === 'uncertain'}
                      className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-colors ${
                        reviewFilter === 'uncertain'
                          ? 'bg-amber-400 text-black'
                          : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                      }`}
                    >
                      {stats.uncertain} need review
                    </button>
                  )}
                  {stats.notFound > 0 && (
                    <button
                      type="button"
                      onClick={() => setReviewFilter('not_found')}
                      aria-pressed={reviewFilter === 'not_found'}
                      className={`px-2.5 py-1 rounded-md font-semibold text-[11px] transition-colors ${
                        reviewFilter === 'not_found'
                          ? 'bg-zinc-200 text-black'
                          : 'bg-zinc-700/60 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      {stats.notFound} not found
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {stats.duplicatesConsolidated > 0 && (
                    <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[10px] font-semibold">
                      {stats.duplicatesConsolidated} duplicate{stats.duplicatesConsolidated === 1 ? '' : 's'} merged
                    </span>
                  )}
                  {unavailableFromSource > 0 && (
                    <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 text-[10px] font-semibold">
                      {unavailableFromSource} unavailable
                    </span>
                  )}
                  {stats.errorCount > 0 && (
                    <button
                      type="button"
                      onClick={handleRetryFailedMatches}
                      disabled={isFetchingUrl}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry {stats.errorCount} failed</span>
                    </button>
                  )}
                  {stats.uncertain > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAcceptAllModal(true)}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-bold transition-colors"
                    >
                      Accept all suggestions
                    </button>
                  )}
                  {stats.notFound > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadNotFound}
                      title="Download unmerged songs list"
                      className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      <span>Not found</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Rows List */}
              <div className="space-y-2 max-h-[46dvh] overflow-y-auto pr-1">
                {reviewedItems
                  .filter((item) => {
                    if (reviewFilter === 'all') return true;
                    if (reviewFilter === 'not_found') return item.status === 'not_found' || item.status === 'error';
                    return item.status === reviewFilter;
                  })
                  .map((item) => (
                  <div
                    key={item.index}
                    className={`p-3 rounded-xl border transition-colors ${
                      item.skipped
                        ? 'bg-zinc-950/60 border-zinc-900 opacity-60'
                        : item.status === 'matched'
                        ? 'bg-[#121215] border-zinc-800/80 hover:border-zinc-700'
                        : item.status === 'uncertain'
                        ? 'bg-[#181816] border-amber-900/40 hover:border-amber-700/50'
                        : 'bg-[#141214] border-zinc-800'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {/* Checkbox / include toggle */}
                      <input
                        type="checkbox"
                        checked={!item.skipped && Boolean(item.selected)}
                        onChange={() => handleToggleSkip(item.index)}
                        disabled={!item.selected}
                        className="mt-1 rounded accent-brand-500 w-4 h-4 cursor-pointer"
                        title={item.skipped ? 'Include in playlist' : 'Exclude from playlist'}
                      />

                      {/* Song Details */}
                      <div className="flex-1 min-w-0">
                        {item.selected ? (
                          <div className="flex items-center gap-2.5">
                            <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 bg-zinc-800">
                              <CoverImage
                                src={item.selected.image}
                                alt={item.selected.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                                {item.selected.title}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {item.selected.artist} {item.selected.album ? `· ${item.selected.album}` : ''}
                                {item.selected.provider === 'youtube' ? ' · YouTube' : ''}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <p className="text-xs sm:text-sm font-semibold text-zinc-300 truncate">
                              {item.query.title}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate">
                              {item.query.artist || 'No artist specified'}
                            </p>
                          </div>
                        )}

                        {/* Query mismatch label if title differs */}
                        {item.selected && item.query.title.toLowerCase() !== item.selected.title.toLowerCase() && (
                          <p className="text-[10px] text-zinc-500 mt-1 truncate">
                            Matched for query: <span className="text-zinc-400">"{item.query.raw || item.query.title}"</span>
                          </p>
                        )}

                        {/* Candidates picker for uncertain rows */}
                        {item.candidates && item.candidates.length > 1 && (
                          <div className="mt-2 pt-2 border-t border-zinc-800/60 flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] text-zinc-500 uppercase font-semibold">Options:</span>
                            {item.candidates.map((cand) => (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() => handleSelectCandidate(item.index, cand)}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors truncate max-w-[140px] ${
                                  item.selected?.id === cand.id
                                    ? 'bg-brand-500/20 text-brand-300 border border-brand-500/40'
                                    : 'bg-zinc-800/80 text-zinc-400 hover:text-white'
                                }`}
                              >
                                {cand.title} ({cand.artist.split(',')[0]})
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Right Column: Status Badge & Manual Search Button */}
                      <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                        {item.status === 'matched' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400">
                            High match
                          </span>
                        )}
                        {item.status === 'uncertain' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400">
                            Review match
                          </span>
                        )}
                        {item.status === 'not_found' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-zinc-800 text-zinc-400">
                            Not found
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-300">
                            {item.error || 'Retry'}
                          </span>
                        )}

                        {item.query?.sourceUrl && (
                          <a
                            href={item.query.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-emerald-400 hover:underline inline-block mt-0.5"
                          >
                            Open in Spotify
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => openManualSearch(item.index)}
                          className="text-[11px] text-zinc-400 hover:text-brand-400 font-semibold inline-flex items-center gap-1 transition-colors"
                        >
                          <Search className="w-3 h-3" />
                          <span>Search</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 4: SUCCESS SCREEN */}
          {step === 'success' && createdPlaylist && (
            <div className="py-8 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-brand-400 mx-auto" />
              <div>
                <h3 className="text-base font-bold text-white">
                  {commitSummary?.created === false ? 'Songs Added to Playlist!' : 'Playlist Created!'}
                </h3>
                <p className="text-xs text-zinc-400 mt-1 break-words">
                  "{createdPlaylist.name}" — {commitSummary?.added ?? stats.included} song{(commitSummary?.added ?? stats.included) === 1 ? '' : 's'} imported
                  {commitSummary?.duplicateSkipped ? ` · ${commitSummary.duplicateSkipped} duplicate${commitSummary.duplicateSkipped === 1 ? '' : 's'} skipped` : ''}
                  {unavailableFromSource > 0 ? ` · ${unavailableFromSource} unavailable` : ''}.
                </p>
              </div>

              <div className="flex justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-400 text-black font-bold text-xs transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        {step === 'input' && (
          <div className="px-4 sm:px-5 py-3.5 border-t border-zinc-800/80 bg-[#121215] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleStartImport}
              disabled={isFetchingUrl || detectedExternalLink?.service === 'apple-music'}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-xs transition-colors inline-flex items-center gap-1.5"
            >
              {isFetchingUrl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {isFetchingUrl
                  ? 'Loading Playlist...'
                  : sourceType === 'text' && detectedExternalLink?.service === 'spotify'
                    ? 'Import from Spotify'
                    : sourceType === 'text' && detectedExternalLink?.service === 'youtube-music'
                      ? 'Import from YouTube Music'
                      : 'Match Songs'}
              </span>
            </button>
          </div>
        )}

        {step === 'review' && (
          <div className="px-4 sm:px-5 py-3.5 border-t border-zinc-800/80 bg-[#121215] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('input')}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            >
              Back to Input
            </button>
            <button
              type="button"
              onClick={() => {
                if (destinationMode === 'existing' && !destinationPlaylistId) {
                  setCommitError('Please select an existing playlist destination.');
                  return;
                }
                setShowConfirmCommitModal(true);
              }}
              disabled={stats.included === 0 || isCommitting}
              className="min-h-[44px] px-4 sm:px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-xs transition-colors inline-flex items-center gap-1.5"
            >
              {isCommitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ListMusic className="w-3.5 h-3.5" />}
              <span>
                {destinationMode === 'existing'
                  ? `Add ${stats.included} songs`
                  : `Create playlist (${stats.included} songs)`}
              </span>
            </button>
          </div>
        )}

        {/* Manual Search Modal */}
        {manualSearchIdx !== null && (
          <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#121215] border border-zinc-800 rounded-2xl w-full max-w-md p-4 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">Search Catalogue</h4>
                <button
                  type="button"
                  onClick={() => setManualSearchIdx(null)}
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  autoFocus
                  value={manualSearchQuery}
                  onChange={(e) => setManualSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runManualSearch(manualSearchQuery)}
                  placeholder="Search song or artist..."
                  className="flex-1 px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 text-white text-xs focus:outline-none focus:border-brand-500"
                />
                <button
                  type="button"
                  onClick={() => runManualSearch(manualSearchQuery)}
                  disabled={isSearchingManual}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold"
                >
                  {isSearchingManual ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
                </button>
              </div>

              {/* Results */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400">Can't find in audio catalogue?</span>
                <button
                  type="button"
                  onClick={runYouTubeFallbackSearch}
                  disabled={ytFallbackLoading || !manualSearchQuery.trim()}
                  className="px-2.5 py-1 rounded-lg bg-brand-500/15 hover:bg-brand-500/25 border border-brand-500/30 text-brand-300 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                >
                  {ytFallbackLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                  <span>Search on YouTube</span>
                </button>
              </div>
              {ytFallbackNote && (
                <p className="text-[11px] text-amber-300">{ytFallbackNote}</p>
              )}
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {manualSearchResults.map((song) => (
                  <button
                    key={song.id}
                    type="button"
                    onClick={() => selectManualSearchResult(song)}
                    className="w-full text-left p-2 rounded-xl bg-zinc-900/70 hover:bg-zinc-800/80 border border-zinc-800 flex items-center gap-2.5 transition-colors"
                  >
                    <div className="w-8 h-8 rounded bg-zinc-800 overflow-hidden flex-shrink-0">
                      <CoverImage src={song.image} alt={song.title} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">{song.title}</p>
                      <p className="text-[10px] text-zinc-400 truncate">
                        {song.artist || (Array.isArray(song.singers) ? song.singers.join(', ') : '')}
                        {song.provider === 'youtube' ? ' · YouTube' : ''}
                      </p>
                    </div>
                  </button>
                ))}
                {!isSearchingManual && !ytFallbackLoading && manualSearchResults.length === 0 && (
                  <p className="text-center text-xs text-zinc-500 py-4">No matching songs found.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Accept All Suggestions Confirmation Modal */}
        {showAcceptAllModal && (
          <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#121215] border border-zinc-800 rounded-2xl w-full max-w-sm p-5 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Accept All Suggestions?</h4>
                  <p className="text-xs text-zinc-400">Add {stats.uncertain} songs we're not sure about?</p>
                </div>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                These tracks matched with moderate confidence. Accepting will select the top suggested candidate for all {stats.uncertain} uncertain tracks.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAcceptAllModal(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAcceptAllSuggestions}
                  className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold"
                >
                  Accept Suggestions
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirm Commit Modal */}
        {showConfirmCommitModal && (
          <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#121215] border border-zinc-800 rounded-2xl w-full max-w-sm p-5 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-brand-500/20 text-brand-400 flex items-center justify-center font-bold">
                  <Check className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Create "{playlistName}"?</h4>
                  <p className="text-xs text-zinc-400">{stats.included} songs will be imported</p>
                </div>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                The playlist will be saved to your library in the exact specified order. Any duplicate versions of the same song will be consolidated.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConfirmCommitModal(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isCommitting}
                  onClick={handleCommit}
                  className="px-4 py-1.5 rounded-xl bg-brand-500 hover:bg-brand-400 text-black text-xs font-bold disabled:opacity-50"
                >
                  {isCommitting ? 'Creating...' : 'Confirm & Create'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
