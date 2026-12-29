import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageSquare, Play, Plus, Loader2, Send, Sparkles, RotateCcw } from 'lucide-react';
import { discoveryApi } from '../services/discoveryApi';
import api from '../services/api';
import { useAudio } from '../context/AudioContext';
import SafeImage from '../components/common/SafeImage';
import { getVerifiedSongArtwork } from '../lib/artworkResolver';
import { normalizeSongMetadata } from '../lib/songMetadata';

const SUGGESTED_PROMPTS = [
  'Play Vijay songs',
  'Play songs composed by A.R. Rahman',
  'Play songs sung by Sid Sriram',
  'Play romantic songs from Vijay movies',
  'Play songs from Ghilli',
  'Play songs featuring both Vijay and Trisha',
];

const AssistantSongCard = ({ song, onPlay, onQueue }) => {
  const meta = normalizeSongMetadata(song);
  const albumOrMovie = meta.movie || meta.album || '';
  const actor = Array.isArray(song.actors) && song.actors.length
    ? song.actors.join(', ')
    : (song.actor ? String(song.actor).trim() : '');
  const composer = meta.composer || '';
  const singers = meta.singers || meta.primaryArtist || '';

  return (
    <div
      data-testid={`assistant-song-${song.id}`}
      className="flex flex-wrap sm:flex-nowrap items-center gap-3 p-3 rounded-xl bg-surface-2 hover:bg-surface-3 border border-white/5 transition-colors"
    >
      <SafeImage
        src={getVerifiedSongArtwork(song)}
        alt=""
        className="w-14 h-14 rounded-lg object-cover bg-surface-4 flex-shrink-0"
      />
      <div className="min-w-0 flex-1 basis-[calc(100%-4.5rem)] sm:basis-auto space-y-0.5">
        <p dir="auto" className="text-sm font-semibold text-white truncate">{meta.title || song.title}</p>
        {albumOrMovie && (
          <p dir="auto" className="text-xs text-zinc-300 truncate">
            Album / Movie: {albumOrMovie}
          </p>
        )}
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-400">
          {actor && <span data-testid="meta-actor">Actor: {actor}</span>}
          {composer && <span data-testid="meta-composer">Composer: {composer}</span>}
          {singers && <span data-testid="meta-singers">Singers: {singers}</span>}
        </div>
      </div>
      <div className="flex items-center gap-1.5 flex-shrink-0 ml-auto">
        <button
          type="button"
          onClick={() => onQueue(song)}
          aria-label={`Add ${meta.title || song.title} to queue`}
          data-testid={`assistant-queue-${song.id}`}
          className="press min-w-10 min-h-10 inline-flex items-center justify-center rounded-full bg-white/10 hover:bg-white/15 text-zinc-200 flex-shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onPlay(song)}
          aria-label={`Play ${meta.title || song.title}`}
          data-testid={`assistant-play-${song.id}`}
          className="press min-w-10 min-h-10 inline-flex items-center justify-center rounded-full bg-[#e11d48] text-white flex-shrink-0"
        >
          <Play className="w-4 h-4 fill-white ml-0.5" />
        </button>
      </div>
    </div>
  );
};

const Discovery = () => {
  const { currentSong, playSong, addToQueue, showToast, playbackError } = useAudio();
  const [searchParams] = useSearchParams();
  const initialQueryRef = useRef(searchParams.get('q') || '');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState([]);
  const [activeFilters, setActiveFilters] = useState(null);
  const sessionIdRef = useRef(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `sess_${Math.random().toString(36).slice(2, 12)}`
  );
  const reqSeqRef = useRef(0);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const playAssistantTrack = useCallback(
    async (song, list = []) => {
      if (!song?.id) return;
      const tracks = (Array.isArray(list) && list.length ? list : [song]).filter((t) => t?.id);
      const playOpts = { type: 'discovery', label: 'AI Assistant', strictLanguage: 'tamil' };
      if (!song.streamUrl && !song.videoId && !song.youtubeId) {
        try {
          const { data } = await api.get(`/music/song/${encodeURIComponent(song.id)}`);
          const resolved = data?.data;
          if (!resolved || (!resolved.streamUrl && !resolved.videoId && !resolved.youtubeId)) {
            showToast?.('This track does not have a playable stream right now.');
            return;
          }
          const updatedList = tracks.map((t) => (t.id === resolved.id ? { ...t, ...resolved } : t));
          playSong(resolved, updatedList, playOpts);
          return;
        } catch {
          showToast?.('Unable to load playable stream for this track.');
          return;
        }
      }
      playSong(song, tracks, playOpts);
    },
    [playSong, showToast]
  );

  const handleReset = useCallback(async () => {
    reqSeqRef.current += 1;
    setMessages([]);
    setActiveFilters(null);
    setError('');
    setLoading(false);
    try {
      await discoveryApi.resetAssistantSession?.(sessionIdRef.current);
    } catch {
      // Local state cleared even if offline
    }
  }, []);

  const ask = useCallback(
    async (override, filterPatch = null) => {
      const q = String(override ?? prompt).trim();
      if (!q || loading) return;

      const userMsg = { id: `u_${Date.now()}`, role: 'user', text: q };
      setMessages((prev) => [...prev, userMsg]);
      if (override === undefined) setPrompt('');
      setError('');
      setLoading(true);
      const seq = ++reqSeqRef.current;

      try {
        const res = await discoveryApi.askAssistant(q, currentSong?.id || null, {
          sessionId: sessionIdRef.current,
          filterPatch,
        });
        if (seq !== reqSeqRef.current) return;
        if (res?.activeFilters) setActiveFilters(res.activeFilters);

        // Execute verified backend-approved playback/queue actions via AudioContext only
        if (res?.clientAction?.type === 'queue_tracks' && Array.isArray(res.clientAction.tracks)) {
          for (const t of res.clientAction.tracks) {
            addToQueue?.(t);
          }
          const addedCount = res.clientAction.tracks.length;
          const requestedCount = res.clientAction.requestedCount || addedCount;
          showToast?.(
            addedCount < requestedCount
              ? `Added ${addedCount} of ${requestedCount} verified tracks to queue.`
              : `Added ${addedCount} verified ${addedCount === 1 ? 'track' : 'tracks'} to queue.`
          );
        } else if (res?.clientAction?.type === 'play_track' && res.clientAction.track) {
          await playAssistantTrack(res.clientAction.track, res.clientAction.list || res.tracks || []);
        }

        const assistantMsg = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res?.reply || 'Here are your Tamil music results.',
          clarification: res?.clarification || null,
          broadenOptions: Array.isArray(res?.broadenOptions) ? res.broadenOptions : [],
          stateSummary: res?.stateSummary || null,
          tracks: Array.isArray(res?.tracks) ? res.tracks : [],
        };
        setMessages((prev) => [...prev, assistantMsg]);
      } catch (e) {
        if (seq !== reqSeqRef.current) return;
        const msg = e?.response?.data?.message || 'AI Assistant could not respond right now.';
        setError(msg);
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    },
    [prompt, loading, currentSong?.id, addToQueue, showToast, playAssistantTrack]
  );

  useEffect(() => {
    const q = initialQueryRef.current.trim();
    if (!q) return;
    initialQueryRef.current = '';
    ask(q);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="max-w-4xl mx-auto pb-28 space-y-5" data-testid="discovery-page">
      <header className="rounded-2xl bg-gradient-to-br from-rose-950/60 via-surface-2 to-black border border-white/10 p-5 sm:p-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-[#e11d48]">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>TamilTune AI Assistant</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
            Ask for Any Tamil Song, Actor, Composer, or Movie
          </h1>
          <p className="text-sm text-zinc-300 mt-1">
            Search naturally in Tamil, English, or Tanglish using verified Tamil music metadata.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          data-testid="assistant-reset"
          className="press min-h-10 px-3.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Chat</span>
        </button>
      </header>
      {activeFilters && (activeFilters.actors?.length > 0 || activeFilters.composer || activeFilters.singer || activeFilters.movie || activeFilters.mood || activeFilters.yearFrom) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="active-filters">
          {activeFilters.actors?.map((a) => (
            <button
              key={a}
              type="button"
              disabled={loading}
              data-testid="remove-filter-actors"
              onClick={() => ask(`Remove actor filter`, { removeField: 'actors' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#e11d48]/15 border border-[#e11d48]/30 text-rose-200 hover:bg-[#e11d48]/25 disabled:opacity-50"
            >
              <span>Actor: {a}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
          {activeFilters.composer && (
            <button
              type="button"
              disabled={loading}
              data-testid="remove-filter-composer"
              onClick={() => ask(`Remove composer filter`, { removeField: 'composer' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-zinc-200 hover:bg-white/20 disabled:opacity-50"
            >
              <span>Composer: {activeFilters.composer}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          {activeFilters.singer && (
            <button
              type="button"
              disabled={loading}
              data-testid="remove-filter-singer"
              onClick={() => ask(`Remove singer filter`, { removeField: 'singer' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-zinc-200 hover:bg-white/20 disabled:opacity-50"
            >
              <span>Singer: {activeFilters.singer}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          {activeFilters.movie && (
            <button
              type="button"
              disabled={loading}
              data-testid="remove-filter-movie"
              onClick={() => ask(`Remove movie filter`, { removeField: 'movie' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-zinc-200 hover:bg-white/20 disabled:opacity-50"
            >
              <span>Movie: {activeFilters.movie}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          {activeFilters.moodLabel && (
            <button
              type="button"
              disabled={loading}
              data-testid="remove-filter-mood"
              onClick={() => ask(`Remove mood filter`, { removeField: 'mood' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-zinc-200 hover:bg-white/20 disabled:opacity-50"
            >
              <span>Mood: {activeFilters.moodLabel}</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          {activeFilters.yearFrom && (
            <button
              type="button"
              disabled={loading}
              data-testid="remove-filter-year"
              onClick={() => ask(`Remove year filter`, { removeField: 'year' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-zinc-200 hover:bg-white/20 disabled:opacity-50"
            >
              <span>From {activeFilters.yearFrom}+</span>
              <span aria-hidden="true">×</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            data-testid="assistant-reset-filters"
            onClick={handleReset}
            className="px-2.5 py-1 rounded-full border border-white/15 text-zinc-400 hover:text-white hover:border-white/30 disabled:opacity-50"
          >
            Reset all
          </button>
        </div>
      )}

      <section className="space-y-4" data-testid="ai-assistant-panel">
        <div className="flex flex-wrap gap-2" data-testid="suggested-prompts">
          {SUGGESTED_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setPrompt(q);
                ask(q);
              }}
              disabled={loading}
              className="min-h-10 px-3.5 rounded-full bg-white/10 hover:bg-[#e11d48]/20 border border-white/10 hover:border-[#e11d48]/40 text-xs font-medium text-zinc-200 transition-colors disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        {(error || playbackError) && (
          <div role="alert" className="rounded-xl bg-rose-950/60 border border-[#e11d48]/40 px-4 py-3 text-sm text-rose-200">
            {error || playbackError}
          </div>
        )}

        <div className="space-y-4 min-h-[220px]" data-testid="assistant-conversation">
          {messages.length === 0 && !loading && (
            <div className="rounded-2xl bg-surface-2/60 border border-white/5 p-6 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-[#e11d48] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-white">Start a conversation with TamilTune AI</p>
              <p className="text-xs text-zinc-400 max-w-md mx-auto">
                Try asking for an actor like Vijay, a composer like A. R. Rahman, a singer like Sid Sriram, or a film like Ghilli.
              </p>
            </div>
          )}

          {messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] sm:max-w-md rounded-2xl rounded-br-sm bg-[#e11d48] text-white px-4 py-2.5 text-sm font-medium shadow">
                  {msg.text}
                </div>
              </div>
            ) : (
              <div key={msg.id} className="space-y-3">
                <div className="max-w-[92%] sm:max-w-xl rounded-2xl rounded-bl-sm bg-surface-2 border border-white/10 px-4 py-3 space-y-1.5">
                  <p className="text-sm text-zinc-100" data-testid="assistant-reply">{msg.text}</p>
                  {msg.stateSummary && (
                    <div className="rounded-xl bg-black/30 border border-white/10 p-2.5 text-[11px] text-zinc-300 space-y-1" data-testid="assistant-state-summary">
                      <div className="flex flex-wrap gap-1.5">
                        {msg.stateSummary.constraints?.map((c) => (
                          <span key={c} className="px-2 py-0.5 rounded-full bg-white/10 text-zinc-200">{c}</span>
                        ))}
                      </div>
                      {msg.stateSummary.previousRequest && (
                        <p className="text-zinc-400">
                          Previous request: &ldquo;{msg.stateSummary.previousRequest}&rdquo;
                          {typeof msg.stateSummary.resultCount === 'number' ? ` · Preserved results: ${msg.stateSummary.resultCount}` : ''}
                        </p>
                      )}
                    </div>
                  )}
                  {msg.clarification && (
                    <p className="text-xs text-amber-300/90" data-testid="assistant-clarification">
                      {msg.clarification}
                    </p>
                  )}
                  {msg.broadenOptions?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1" data-testid="broaden-options">
                      {msg.broadenOptions.map((opt) => (
                        <button
                          key={opt.field}
                          type="button"
                          disabled={loading}
                          onClick={() => ask(opt.label, { removeField: opt.field })}
                          className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-[#e11d48]/20 border border-white/15 text-[11px] text-zinc-200 disabled:opacity-50"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {msg.tracks?.length > 0 && (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {msg.tracks.map((t) => (
                      <AssistantSongCard
                        key={t.id}
                        song={t}
                        onPlay={(s) => playAssistantTrack(s, msg.tracks)}
                        onQueue={addToQueue}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          )}

          {loading && (
            <div data-testid="assistant-loading" className="flex items-center gap-2 text-sm text-zinc-300 px-2 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#e11d48]" />
              <span>Searching verified Tamil music catalogue...</span>
            </div>
          )}
          <div ref={endRef} className="h-20 md:h-12" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
          className="sticky bottom-20 md:bottom-4 z-10 flex gap-2 bg-black/85 backdrop-blur-md p-2 rounded-full border border-white/10 shadow-xl"
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask TamilTune AI (e.g. Play Vijay songs, songs from Ghilli)..."
            aria-label="Ask TamilTune AI Assistant"
            data-testid="assistant-input"
            className="flex-1 min-h-11 px-4 rounded-full bg-surface-2 border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#e11d48]"
          />
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            data-testid="assistant-send"
            className="press min-h-11 px-5 rounded-full bg-[#e11d48] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>
      </section>
    </div>
  );
};

export default Discovery;
