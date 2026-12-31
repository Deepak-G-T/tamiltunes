import React, { useState, useMemo, useRef, useEffect } from 'react';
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
  ChevronDown,
  ChevronUp,
  ExternalLink,
} from 'lucide-react';
import { provider } from '../../lib/playlistProvider';
import DirectImport from './DirectImport';
import SpotifyPublicImportTab from './SpotifyPublicImportTab';
import api from '../../services/api';
import CoverImage from '../common/CoverImage';
import SafeImage from '../common/SafeImage';
import { getVerifiedSongArtwork } from '../../lib/artworkResolver';
import {
  parseImportPayload,
  detectExternalPlaylistLink,
  MAX_IMPORT_BYTES,
} from '../../lib/playlistParser';

const BATCH_SIZE = 20;

export function getSourceLinkMeta(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase();
    if (host === 'music.youtube.com') return { label: 'Open in YouTube Music', href: u.toString() };
    if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'youtu.be') {
      return { label: 'Open in YouTube', href: u.toString() };
    }
    if (host === 'open.spotify.com') return { label: 'Open in Spotify', href: u.toString() };
    return null;
  } catch {
    return null;
  }
}

export function formatDuration(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (s <= 0) return null;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function isConfidentSuggestion(row) {
  if (
    !row ||
    row.status !== 'uncertain' ||
    row.ambiguous !== false ||
    row.selected ||
    row.skipped ||
    row.userSelected ||
    !Array.isArray(row.candidates) ||
    row.candidates.length !== 1
  ) {
    return false;
  }
  const cand = row.candidates[0];
  if (!cand) return false;
  return cand.confidence === 'high' || (typeof cand.score === 'number' && cand.score >= 0.85);
}

export function dedupeCandidatesForDisplay(candidates = []) {
  const seen = new Set();
  const out = [];
  for (const cand of candidates) {
    if (!cand) continue;
    const key = cand.canonicalId || cand.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cand);
  }
  return out;
}

export default function PlaylistImportModal({ isOpen, onClose, onImported }) {
  const [step, setStep] = useState('input'); // 'input' | 'matching' | 'review' | 'success'
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [sourceType, setSourceType] = useState('url');
  const [textContent, setTextContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [fileType, setFileType] = useState('csv');

  // Playlist metadata
  const [playlistName, setPlaylistName] = useState('Imported Playlist');
  const [playlistDescription, setPlaylistDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [tamilOnly, setTamilOnly] = useState(false);
  const [preserveDuplicates, setPreserveDuplicates] = useState(false);
  const [commitSummary, setCommitSummary] = useState(null);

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

  // Confirmation dialogs & responsive UI state
  const [showAcceptAllModal, setShowAcceptAllModal] = useState(false);
  const [showConfirmCommitModal, setShowConfirmCommitModal] = useState(false);
  const [showSettingsMobile, setShowSettingsMobile] = useState(false);
  const [expandedDetails, setExpandedDetails] = useState({});

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Commit state
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitError, setCommitError] = useState('');
  const [createdPlaylist, setCreatedPlaylist] = useState(null);

  // Reset when closing
  const handleClose = () => {
    abortRef.current = true;
    setPlaylistUrl('');
    setSourceType('url');
    setStep('input');
    setTextContent('');
    setFileName('');
    setFileContent('');
    setReviewedItems([]);
    setReviewFilter('all');
    setCommitError('');
    setPlaylistDescription('');
    setCommitSummary(null);
    setShowAcceptAllModal(false);
    setShowConfirmCommitModal(false);
    onClose();
  };

  // External playlist link detection (Spotify, YouTube Music, Apple Music)
  const detectedExternalLink = useMemo(() => {
    if (sourceType !== 'text') return null;
    return detectExternalPlaylistLink(textContent);
  }, [sourceType, textContent]);

  // Handle file select
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      alert(`File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 2 MB.`);
      e.target.value = '';
      return;
    }

    setCommitError('');
    setFileName(file.name);
    const isJson = file.name.toLowerCase().endsWith('.json');
    setFileType(isJson ? 'json' : 'csv');

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === 'string') {
        setFileContent(text);
      }
    };
    reader.onerror = () => {
      setCommitError('Could not read the selected file. Please try another CSV or JSON file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Step 1: Parse input and start matching
  const handleStartImport = async () => {
    setCommitError('');
    const raw = sourceType === 'text' ? textContent : fileContent;
    const type = sourceType === 'text' ? 'text' : fileType;

    if (!raw.trim()) {
      setCommitError('Please provide song titles or upload a file first.');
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
      return;
    }

    if (parsed.songs.length === 0) {
      setCommitError('No songs could be found in the provided content.');
      return;
    }

    if (parsed.suggestedName) {
      setPlaylistName(parsed.suggestedName);
    } else {
      setPlaylistName(`Imported Playlist (${new Date().toLocaleDateString()})`);
    }

    // Begin matching in batches
    setStep('matching');
    abortRef.current = false;
    setTotalToMatch(parsed.songs.length);
    setMatchCount(0);
    setMatchProgress(0);

    const allResults = [];
    for (let i = 0; i < parsed.songs.length; i += BATCH_SIZE) {
      if (abortRef.current) break;

      const batch = parsed.songs.slice(i, i + BATCH_SIZE);
      try {
        const { data } = await api.post('/playlists/import/match', { items: batch, tamilOnly });
        if (data?.results) {
          allResults.push(...data.results);
        }
      } catch {
        // Fallback for failed batch: mark each item as error retry
        for (const item of batch) {
          allResults.push({
            status: 'error',
            query: item,
            error: "couldn't check - retry",
            selected: null,
            candidates: [],
          });
        }
      }

      const done = Math.min(i + batch.length, parsed.songs.length);
      setMatchCount(done);
      setMatchProgress(Math.round((done / parsed.songs.length) * 100));
    }

    if (abortRef.current) return;

    // Preserve original imported playlist order and all backend matching metadata
    const reviewRows = allResults.map((r, idx) => ({
      index: idx,
      query: r.query,
      status: r.status, // 'matched' | 'uncertain' | 'not_found' | 'error'
      confidence: r.confidence || r.selected?.confidence || null,
      score: typeof r.score === 'number' ? r.score : (r.selected?.score ?? null),
      ambiguous: typeof r.ambiguous === 'boolean' ? r.ambiguous : null,
      reviewReason: r.reviewReason || null,
      error: r.error,
      selected: r.selected, // null or candidate object
      candidates: r.candidates || [],
      userSelected: false,
      skipped: r.status === 'not_found' || r.status === 'error',
    }));

    setReviewedItems(reviewRows);
    setReviewFilter('all');
    setStep('review');
  };

  // Retry only failed/error rows without losing already matched rows
  const handleRetryFailed = async () => {
    const failedRows = reviewedItems.filter((r) => r.status === 'error');
    if (failedRows.length === 0) return;
    setCommitError('');
    const updates = new Map();
    for (let i = 0; i < failedRows.length; i += BATCH_SIZE) {
      const chunk = failedRows.slice(i, i + BATCH_SIZE);
      try {
        const { data } = await api.post('/playlists/import/match', {
          items: chunk.map((r) => r.query),
          tamilOnly,
        });
        const results = data?.results || [];
        chunk.forEach((row, k) => {
          if (results[k]) updates.set(row.index, results[k]);
        });
      } catch {
        // Keep failed status so user can retry again
      }
    }
    if (updates.size > 0) {
      setReviewedItems((prev) =>
        prev.map((row) => {
          const r = updates.get(row.index);
          if (!r) return row;
          return {
            ...row,
            status: r.status,
            confidence: r.confidence || r.selected?.confidence || null,
            score: typeof r.score === 'number' ? r.score : (r.selected?.score ?? null),
            ambiguous: typeof r.ambiguous === 'boolean' ? r.ambiguous : null,
            reviewReason: r.reviewReason || null,
            error: r.error,
            selected: r.selected,
            candidates: r.candidates || [],
            skipped: r.status === 'not_found' || r.status === 'error' || r.status === 'rejected_language',
          };
        })
      );
    }
  };

  // Review calculations
  const stats = useMemo(() => {
    let matched = 0;
    let manual = 0;
    let uncertain = 0;
    let notFound = 0;
    let confidentSuggestions = 0;
    let rawIncluded = 0;
    const seenCanon = new Set();

    for (const item of reviewedItems) {
      if (item.status === 'matched') matched++;
      else if (item.status === 'uncertain' && !item.selected) uncertain++;
      else if (item.status === 'not_found' || item.status === 'error') {
        if (!item.selected) notFound++;
      }

      if (item.status !== 'matched' && item.selected && !item.skipped) manual++;
      if (isConfidentSuggestion(item)) confidentSuggestions++;

      if (!item.skipped && item.selected) {
        rawIncluded++;
        seenCanon.add(item.selected.canonicalId || item.selected.id);
      }
    }

    return {
      total: reviewedItems.length,
      matched,
      manual,
      uncertain,
      notFound,
      confidentSuggestions,
      duplicates: Math.max(0, rawIncluded - seenCanon.size),
      included: seenCanon.size,
    };
  }, [reviewedItems]);

  // Accept only confident non-ambiguous suggestions without overriding user selections, skips, or duplicates
  const handleAcceptConfidentSuggestions = () => {
    setReviewedItems((prev) => {
      const seenCanon = new Set();
      for (const r of prev) {
        if (!r.skipped && r.selected) {
          seenCanon.add(r.selected.canonicalId || r.selected.id);
        }
      }
      return prev.map((row) => {
        if (!isConfidentSuggestion(row)) return row;
        const cand = row.candidates[0];
        const canon = cand.canonicalId || cand.id;
        if (seenCanon.has(canon)) return row;
        seenCanon.add(canon);
        return {
          ...row,
          selected: cand,
          skipped: false,
        };
      });
    });
    setShowAcceptAllModal(false);
  };

  // Change selected candidate for a row
  const handleSelectCandidate = (rowIdx, cand) => {
    setReviewedItems((prev) =>
      prev.map((row, i) =>
        i === rowIdx
          ? {
              ...row,
              selected: row.selected?.id === cand.id ? null : cand,
              skipped: false,
              userSelected: true,
            }
          : row
      )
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
  const handleCommit = async () => {
    setCommitError('');
    setIsCommitting(true);

    const seenCanonical = new Set();
    const chosenSongIds = [];
    for (const r of reviewedItems) {
      if (r.skipped || !r.selected?.id) continue;
      if (!preserveDuplicates) {
        const canon = r.selected.canonicalId || r.selected.id;
        if (seenCanonical.has(canon)) continue;
        seenCanonical.add(canon);
      }
      chosenSongIds.push(r.selected.id);
    }

    if (chosenSongIds.length === 0) {
      setCommitError('Please select at least one song to import.');
      setIsCommitting(false);
      setShowConfirmCommitModal(false);
      return;
    }

    try {
      const { data } = await api.post('/playlists/import/commit', {
        name: playlistName.trim() || 'Imported Playlist',
        description: playlistDescription.trim(),
        isPublic,
        tamilOnly,
        preserveDuplicates,
        source: sourceType === 'text' ? 'text' : fileType,
        songIds: chosenSongIds,
        counts: {
          total: reviewedItems.length,
          matched: stats.matched,
          uncertain: stats.uncertain,
          notFound: stats.notFound,
        },
      });

      if (data?.success) {
        setCreatedPlaylist(data.playlist);
        setCommitSummary({
          added: data.added ?? chosenSongIds.length,
          skipped: data.skipped ?? 0,
          duplicateSkipped: data.duplicateSkipped ?? 0,
          rejectedLanguage: data.rejectedLanguage ?? 0,
          unavailable: data.unavailable ?? 0,
        });
        setStep('success');
        onImported?.(data.playlist);
      } else {
        setCommitError(data?.message || 'Failed to create playlist');
      }
    } catch (err) {
      setCommitError(err.response?.data?.message || err.message || 'Failed to create playlist');
    } finally {
      setIsCommitting(false);
      setShowConfirmCommitModal(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      data-playlist-import=""
      role="dialog"
      aria-modal="true"
      aria-label="Import playlist"
      className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm flex items-stretch sm:items-center justify-center sm:p-4"
    >
      <div className="bg-[#09090B] sm:border sm:border-zinc-800 text-white rounded-none sm:rounded-2xl w-full sm:max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[92dvh] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-zinc-800/80 bg-[#121215] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-500/20 text-brand-400 flex items-center justify-center font-bold flex-shrink-0">
              <ListMusic className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white leading-tight truncate">Import Playlist</h2>
              <p className="text-xs text-zinc-400 truncate">From Spotify, YouTube Music, text or a file</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors flex-shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {commitError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{commitError}</span>
            </div>
          )}

          {/* STEP 1: INPUT SOURCE */}
          {step === 'input' && (
            <div className="space-y-4">
              {/* Source Tabs */}
              <div className="flex rounded-xl bg-zinc-900/80 p-1 border border-zinc-800 overflow-x-auto gap-0.5">
                <button type="button" onClick={() => setSourceType('spotify')} className={`flex-1 py-2 px-2 text-xs font-semibold rounded-lg whitespace-nowrap ${sourceType === 'spotify' ? 'bg-emerald-500/20 text-emerald-300' : 'text-zinc-400'}`}>Spotify</button>
                <button type="button" onClick={() => setSourceType('url')} className={`flex-1 py-2 px-2 text-xs font-semibold rounded-lg whitespace-nowrap ${sourceType === 'url' ? 'bg-zinc-800 text-white' : 'text-zinc-400'}`}>Playlist URL</button>
                <button
                  type="button"
                  onClick={() => setSourceType('text')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
                    sourceType === 'text' ? 'bg-zinc-800 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Paste Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSourceType('file')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
                    sourceType === 'file' ? 'bg-zinc-800 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  <span>CSV / JSON fallback</span>
                </button>
              </div>

              {/* Credential-free Spotify Public Import Tab */}
              {sourceType === 'spotify' && (
                <SpotifyPublicImportTab onImported={onImported} onClose={handleClose} />
              )}

              {/* Neutral External Playlist Link Warning */}
              <div hidden={sourceType !== 'url'}>
                <DirectImport onClose={handleClose} url={playlistUrl} setUrl={setPlaylistUrl} onFallback={() => setSourceType('file')} />
              </div>
              {sourceType !== 'url' && sourceType !== 'spotify' && detectedExternalLink && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-amber-200">{detectedExternalLink.label}</p>
                    {sourceType === 'text' && provider(textContent) ? (
                      <button className="underline" onClick={() => {
                        setPlaylistUrl(textContent.trim());
                        setSourceType('url');
                      }}>Use the Playlist URL tab for this link</button>
                    ) : <p className="text-[11px] leading-relaxed text-amber-300/90">{detectedExternalLink.message}</p>}
                  </div>
                </div>
              )}

              {/* Text Input Tab */}
              {sourceType === 'text' && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-zinc-300 flex justify-between">
                    <span>Song List (one per line)</span>
                    <span className="text-zinc-500 font-normal">Max 500 songs · 2 MB</span>
                  </label>
                  <textarea
                    rows={8}
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    placeholder={`Naa Ready - Anirudh\nKaavaalaa, Anirudh\nHukum\nPudhu Vellai Mazhai - A.R. Rahman\nVaseegara`}
                    className="w-full p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-brand-500 font-mono resize-none"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Format: <code className="text-zinc-400">Title - Artist</code>, <code className="text-zinc-400">Title, Artist</code>, or just the title. Track numbers like <code className="text-zinc-400">1.</code> are automatically ignored.
                  </p>
                </div>
              )}

              {/* File Upload Tab */}
              {sourceType === 'file' && (
                <div className="space-y-3">
                  <label className="text-xs font-semibold text-zinc-300">
                    {provider(playlistUrl) ? provider(playlistUrl) + ' fallback · ' : ''}Upload CSV or Spotify JSON
                  </label>
                  <div className="border-2 border-dashed border-zinc-800 hover:border-zinc-700 rounded-2xl p-6 text-center cursor-pointer bg-zinc-950 transition-colors relative">
                    <input
                      type="file"
                      accept=".csv,.json,.txt,text/csv,text/comma-separated-values,application/csv,application/vnd.ms-excel,text/plain,application/json"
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
            <div className="space-y-3">
              {/* Collapsible Settings bar on mobile, expanded on desktop */}
              <div className="rounded-xl bg-zinc-900 border border-zinc-800 text-xs overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSettingsMobile((s) => !s)}
                  className="sm:hidden w-full min-h-[44px] px-3 py-2 flex items-center justify-between text-left font-semibold text-zinc-200"
                >
                  <span className="truncate">Playlist: {playlistName || 'Imported Playlist'} · {isPublic ? 'Public' : 'Private'}</span>
                  {showSettingsMobile ? <ChevronUp className="w-4 h-4 flex-shrink-0" /> : <ChevronDown className="w-4 h-4 flex-shrink-0" />}
                </button>
                <div className={`${showSettingsMobile ? 'grid' : 'hidden sm:grid'} grid-cols-1 sm:grid-cols-3 gap-3 p-3 border-t sm:border-t-0 border-zinc-800`}>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] text-zinc-400 font-medium block mb-1">Playlist Name</label>
                    <input
                      type="text"
                      value={playlistName}
                      maxLength={100}
                      onChange={(e) => setPlaylistName(e.target.value)}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-xs focus:outline-none focus:border-brand-500 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400 font-medium block mb-1">Visibility</label>
                    <button
                      type="button"
                      onClick={() => setIsPublic(!isPublic)}
                      className={`w-full min-h-[44px] sm:min-h-0 py-1.5 px-3 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                        isPublic
                          ? 'bg-brand-500/10 border-brand-500/40 text-brand-400'
                          : 'bg-zinc-950 border-zinc-700 text-zinc-300'
                      }`}
                    >
                      {isPublic ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      <span>{isPublic ? 'Public' : 'Private'}</span>
                    </button>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[11px] text-zinc-400 font-medium block mb-1">Description (optional)</label>
                    <input
                      type="text"
                      value={playlistDescription}
                      maxLength={500}
                      placeholder="Add notes about this playlist..."
                      onChange={(e) => setPlaylistDescription(e.target.value)}
                      className="w-full min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-xs focus:outline-none focus:border-brand-500"
                    />
                  </div>
                  <div className="sm:col-span-3 flex flex-wrap items-center gap-4 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tamilOnly}
                        onChange={(e) => setTamilOnly(e.target.checked)}
                        className="rounded accent-brand-500 w-4 h-4"
                      />
                      <span>Tamil-only playlist (reject confirmed non-Tamil songs)</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={preserveDuplicates}
                        onChange={(e) => setPreserveDuplicates(e.target.checked)}
                        className="rounded accent-brand-500 w-4 h-4"
                      />
                      <span>Keep repeated tracks</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Sticky Summary Stats & Filter Tabs */}
              <div className="sticky top-0 z-10 space-y-2 p-2.5 rounded-xl bg-[#09090B]/95 backdrop-blur border border-zinc-800 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400">
                  <span>Total: <strong className="text-white">{stats.total}</strong></span>
                  <span>Auto-matched: <strong className="text-emerald-400">{stats.matched}</strong></span>
                  {stats.manual > 0 && <span>Manual: <strong className="text-brand-300">{stats.manual}</strong></span>}
                  <span>Need review: <strong className="text-amber-300">{stats.uncertain}</strong></span>
                  <span>Not found: <strong className="text-zinc-300">{stats.notFound}</strong></span>
                  {stats.duplicates > 0 && <span>Duplicates: <strong className="text-zinc-300">{stats.duplicates}</strong></span>}
                  <span>Ready: <strong className="text-brand-400">{stats.included}</strong></span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter import review songs">
                    <button
                      type="button"
                      onClick={() => setReviewFilter('all')}
                      aria-pressed={reviewFilter === 'all'}
                      className={`min-h-[36px] px-2.5 py-1 rounded-md font-bold text-[11px] transition-colors ${
                        reviewFilter === 'all' ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      All ({stats.total})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewFilter('matched')}
                      aria-pressed={reviewFilter === 'matched'}
                      className={`min-h-[36px] px-2.5 py-1 rounded-md font-bold text-[11px] transition-colors ${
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
                        className={`min-h-[36px] px-2.5 py-1 rounded-md font-bold text-[11px] transition-colors ${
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
                        className={`min-h-[36px] px-2.5 py-1 rounded-md font-semibold text-[11px] transition-colors ${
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
                    {stats.confidentSuggestions > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAcceptAllModal(true)}
                        className="min-h-[36px] px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[11px] font-bold transition-colors"
                      >
                        Accept confident suggestions ({stats.confidentSuggestions})
                      </button>
                    )}
                    {stats.notFound > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadNotFound}
                        title="Download unmerged songs list"
                        className="min-h-[36px] px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        <span>Not found</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Single main scrollable Rows List */}
              <div className="space-y-2.5 pb-2">
                {reviewedItems
                  .filter((item) => {
                    if (reviewFilter === 'all') return true;
                    if (reviewFilter === 'not_found') return item.status === 'not_found' || item.status === 'error';
                    return item.status === reviewFilter;
                  })
                  .map((item) => {
                    const sourceLink = getSourceLinkMeta(item.query?.sourceUrl);
                    const displayCandidates = dedupeCandidatesForDisplay(item.candidates);
                    const selectedDur = formatDuration(item.selected?.duration);
                    const showDetails = Boolean(expandedDetails[item.index]);

                    return (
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
                            aria-label={`Include ${item.selected?.title || item.query.title}`}
                            className="mt-1 rounded accent-brand-500 w-5 h-5 cursor-pointer flex-shrink-0"
                            title={item.skipped ? 'Include in playlist' : 'Exclude from playlist'}
                          />

                          {/* Song Details */}
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              {item.selected ? (
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <div className="w-11 h-11 rounded-lg overflow-hidden flex-shrink-0 bg-zinc-800">
                                    <SafeImage
                                      src={getVerifiedSongArtwork(item.selected)}
                                      alt={item.selected.title}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs sm:text-sm font-semibold text-white break-words">
                                      {item.selected.title}
                                    </p>
                                    <p className="text-[11px] text-zinc-400 break-words">
                                      {item.selected.artist || 'Artist unavailable'}
                                      {item.selected.album ? ` · ${item.selected.album}` : ''}
                                      {selectedDur ? ` · ${selectedDur}` : ''}
                                      {item.selected.provider === 'youtube' ? ' · YouTube' : ''}
                                    </p>
                                  </div>
                                </div>
                              ) : (
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs sm:text-sm font-semibold text-zinc-200 break-words">
                                    {item.query.title}
                                  </p>
                                  <p className="text-[11px] text-zinc-400 break-words">
                                    {item.query.artist || 'Artist unavailable'}
                                    {item.query.album ? ` · ${item.query.album}` : ''}
                                  </p>
                                </div>
                              )}

                              <div className="flex flex-col items-end gap-1 flex-shrink-0">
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
                              </div>
                            </div>

                            {item.reviewReason && item.status === 'uncertain' && (
                              <p className="text-[11px] text-amber-300/90 break-words">
                                {item.reviewReason}
                              </p>
                            )}

                            {/* Expandable original YouTube / source details */}
                            <div className="flex flex-wrap items-center gap-3 pt-0.5">
                              <button
                                type="button"
                                onClick={() => setExpandedDetails((prev) => ({ ...prev, [item.index]: !prev[item.index] }))}
                                className="min-h-[36px] text-[11px] text-zinc-400 hover:text-zinc-200 font-medium inline-flex items-center gap-1"
                              >
                                {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                <span>{showDetails ? 'Hide source title' : 'Source details'}</span>
                              </button>

                              {sourceLink && (
                                <a
                                  href={sourceLink.href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[36px] text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-1"
                                >
                                  <span>{sourceLink.label}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}

                              <button
                                type="button"
                                onClick={() => openManualSearch(item.index)}
                                className="min-h-[36px] ml-auto px-2.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-[11px] text-zinc-200 hover:text-white font-semibold inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Search className="w-3.5 h-3.5" />
                                <span>Search</span>
                              </button>
                            </div>

                            {showDetails && (
                              <div className="p-2 rounded-lg bg-zinc-950/90 border border-zinc-800 text-[11px] text-zinc-400 break-words">
                                Original title: <span className="text-zinc-200">{item.query.rawTitle || item.query.raw || item.query.title}</span>
                              </div>
                            )}

                            {/* Full-width candidate cards for review (works even for 1 candidate) */}
                            {displayCandidates.length > 0 && (item.status === 'uncertain' || displayCandidates.length > 1) && (
                              <div className="mt-2 pt-2 border-t border-zinc-800/70 space-y-1.5">
                                <p className="text-[10px] text-zinc-400 uppercase font-semibold tracking-wide">
                                  Select recording ({displayCandidates.length})
                                </p>
                                <div className="space-y-1.5">
                                  {displayCandidates.map((cand) => {
                                    const isChosen = item.selected?.id === cand.id;
                                    const candDur = formatDuration(cand.duration);
                                    return (
                                      <button
                                        key={cand.id}
                                        type="button"
                                        onClick={() => handleSelectCandidate(item.index, cand)}
                                        className={`w-full min-h-[48px] p-2 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                                          isChosen
                                            ? 'bg-brand-500/15 border-brand-500/60 text-white'
                                            : 'bg-zinc-900/80 border-zinc-800 hover:border-zinc-600 text-zinc-200'
                                        }`}
                                      >
                                        <div className="w-9 h-9 rounded-lg overflow-hidden flex-shrink-0 bg-zinc-800">
                                          <SafeImage
                                            src={getVerifiedSongArtwork(cand)}
                                            alt={cand.title}
                                            className="w-full h-full object-cover"
                                          />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                          <p className="text-xs font-semibold break-words">{cand.title}</p>
                                          <p className="text-[11px] text-zinc-400 break-words">
                                            {cand.artist || 'Artist unavailable'}
                                            {cand.album ? ` · ${cand.album}` : ''}
                                            {candDur ? ` · ${candDur}` : ''}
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
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* STEP 4: SUCCESS SCREEN */}
          {step === 'success' && createdPlaylist && (
            <div className="py-8 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-brand-400 mx-auto" />
              <div>
                <h3 className="text-base font-bold text-white">Playlist Created!</h3>
                <p className="text-xs text-zinc-400 mt-1">
                  "{createdPlaylist.name}" is ready in your Library.
                </p>
                {commitSummary && (
                  <div className="mt-3 flex flex-wrap justify-center gap-2 text-[11px]">
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-semibold">
                      Imported: {commitSummary.added}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-300">
                      Skipped: {commitSummary.skipped}
                    </span>
                    {commitSummary.duplicateSkipped > 0 && (
                      <span className="px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-300">
                        Duplicates: {commitSummary.duplicateSkipped}
                      </span>
                    )}
                    {commitSummary.rejectedLanguage > 0 && (
                      <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300">
                        Non-Tamil rejected: {commitSummary.rejectedLanguage}
                      </span>
                    )}
                    {commitSummary.unavailable > 0 && (
                      <span className="px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-300">
                        Failed/Unavailable: {commitSummary.unavailable}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-400 text-black font-bold text-xs transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        {step === 'input' && sourceType !== 'url' && sourceType !== 'spotify' && (
          <div className="px-5 py-3.5 border-t border-zinc-800/80 bg-[#121215] flex items-center justify-between">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleStartImport}
              disabled={Boolean(detectedExternalLink)}
              className="px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-xs transition-colors inline-flex items-center gap-1.5"
            >
              <span>Match Songs</span>
            </button>
          </div>
        )}

        {step === 'review' && (
          <div className="px-4 sm:px-5 py-3 border-t border-zinc-800/80 bg-[#121215] flex items-center justify-between gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => setStep('input')}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
            >
              Back to Input
            </button>
            <div className="flex items-center gap-2">
              {reviewedItems.some((r) => r.status === 'error') && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 transition-colors"
                >
                  Retry failed
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowConfirmCommitModal(true)}
                disabled={stats.included === 0 || isCommitting}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-400 disabled:opacity-50 text-black font-bold text-xs transition-colors inline-flex items-center gap-1.5"
              >
                {isCommitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ListMusic className="w-3.5 h-3.5" />}
                <span>Create playlist ({stats.included} {stats.included === 1 ? 'song' : 'songs'})</span>
              </button>
            </div>
          </div>
        )}

        {/* Manual Search Modal */}
        {manualSearchIdx !== null && (
          <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
            <div className="bg-[#121215] border border-zinc-800 rounded-t-2xl sm:rounded-2xl w-full max-w-md max-h-[85dvh] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] flex flex-col space-y-3 shadow-2xl">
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
                      <SafeImage src={getVerifiedSongArtwork(song)} alt={song.title} className="w-full h-full object-cover" />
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

        {/* Accept Confident Suggestions Confirmation Modal */}
        {showAcceptAllModal && (
          <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#121215] border border-zinc-800 rounded-2xl w-full max-w-sm p-5 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Accept Confident Suggestions?</h4>
                  <p className="text-xs text-zinc-400">Select {stats.confidentSuggestions} non-ambiguous tracks?</p>
                </div>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                This selects the suggested recording for {stats.confidentSuggestions} single-candidate track{stats.confidentSuggestions === 1 ? '' : 's'}. Ambiguous multi-candidate tracks, skipped rows, and your manual selections remain untouched.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAcceptAllModal(false)}
                  className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAcceptConfidentSuggestions}
                  className="min-h-[44px] px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold"
                >
                  Accept Confident
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirm Commit Modal */}
        {showConfirmCommitModal && (
          <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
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
