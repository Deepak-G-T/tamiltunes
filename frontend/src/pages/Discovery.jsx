import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  GitBranch,
  History,
  Clock,
  ListMusic,
  MessageSquare,
  Play,
  Plus,
  Trash2,
  ShieldCheck,
  Loader2,
  Send,
  ThumbsUp,
  ThumbsDown,
  RefreshCw,
  X,
} from 'lucide-react';
import { discoveryApi } from '../services/discoveryApi';
import api from '../services/api';
import { useAudio } from '../context/AudioContext';
import SafeImage from '../components/common/SafeImage';
import { getVerifiedSongArtwork } from '../lib/artworkResolver';

const TABS = [
  { id: 'moods', label: 'Mood Universe', Icon: Sparkles },
  { id: 'dna', label: 'Song DNA', Icon: GitBranch },
  { id: 'memory', label: 'Music Memory', Icon: History },
  { id: 'time-machine', label: 'Time Machine', Icon: Clock },
  { id: 'living', label: 'Living Mix', Icon: ListMusic },
  { id: 'assistant', label: 'AI Assistant', Icon: MessageSquare },
];

const DECADES = ['1990s', '2000s', '2010s', '2020s'];
const QUICK_PROMPTS = [
  'Play peaceful Tamil songs',
  'Give me a 2000s melody playlist',
  'Play something suitable for a rainy night',
  'Show songs I have forgotten',
];

const PRESET_MOODS = ['romantic', 'rainy-night', 'peaceful-morning', 'motivation', 'heartbreak'];

const TrackRow = ({ song, onPlay, onQueue, subtitle, onFeedback, feedback, feedbackBusy }) => (
  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 p-2.5 rounded-xl bg-surface-2 hover:bg-surface-3 border border-white/5 transition-colors">
    <SafeImage src={getVerifiedSongArtwork(song)} alt="" className="w-12 h-12 rounded-lg object-cover bg-surface-4 flex-shrink-0" />
    <div className="min-w-0 flex-1 basis-[calc(100%-4rem)] sm:basis-auto">
      <p dir="auto" className="text-sm font-semibold text-white truncate">{song.title}</p>
      <p dir="auto" className="text-xs text-zinc-400 truncate">{song.artist || (song.singers || []).join(', ')}</p>
      {(subtitle || song.explanation) && (
        <p className="text-[11px] text-rose-400 truncate mt-0.5">{subtitle || song.explanation}</p>
      )}
    </div>
    <div className="flex items-center gap-1.5 flex-shrink-0 ml-auto">
      {onFeedback && (
        <>
          <button
            type="button"
            onClick={() => onFeedback(song, 'like')}
            disabled={feedbackBusy}
            aria-label={`${feedback === 'like' ? 'Unlike' : 'Like'} ${song.title}`}
            aria-pressed={feedback === 'like'}
            className={`press min-w-10 min-h-10 inline-flex items-center justify-center rounded-full transition-colors ${
              feedback === 'like'
                ? 'bg-[#e11d48] text-white'
                : 'bg-white/10 hover:bg-white/15 text-zinc-200 disabled:opacity-50'
            }`}
          >
            <ThumbsUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onFeedback(song, 'skip')}
            disabled={feedbackBusy || feedback === 'skip'}
            aria-label={`Skip ${song.title}`}
            aria-pressed={feedback === 'skip'}
            className={`press min-w-10 min-h-10 inline-flex items-center justify-center rounded-full transition-colors ${
              feedback === 'skip'
                ? 'bg-zinc-600 text-white'
                : 'bg-white/10 hover:bg-white/15 text-zinc-200 disabled:opacity-50'
            }`}
          >
            <ThumbsDown className="w-3.5 h-3.5" />
          </button>
        </>
      )}
      <button
        type="button"
        onClick={() => onQueue(song)}
        aria-label={`Add ${song.title} to queue`}
        className="press min-w-10 min-h-10 inline-flex items-center justify-center rounded-full bg-white/10 hover:bg-white/15 text-zinc-200 flex-shrink-0"
      >
        <Plus className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => onPlay(song)}
        aria-label={`Play ${song.title}`}
        className="press min-w-10 min-h-10 inline-flex items-center justify-center rounded-full bg-[#e11d48] text-white flex-shrink-0"
      >
        <Play className="w-4 h-4 fill-white ml-0.5" />
      </button>
    </div>
  </div>
);

const Discovery = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || 'moods';
  const [tab, setTab] = useState(TABS.some((t) => t.id === initialTab) ? initialTab : 'moods');
  const { currentSong, playSong, updateDiscoveryQueue, addToQueue, showToast, playbackError } = useAudio();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [homeError, setHomeError] = useState('');
  const [homeData, setHomeData] = useState(null);
  const [feedbackState, setFeedbackState] = useState({});
  const [feedbackPending, setFeedbackPending] = useState({});

  // Mood Universe
  const [selectedMood, setSelectedMood] = useState('romantic');
  const [intensity, setIntensity] = useState(0.7);
  const [moodResult, setMoodResult] = useState(null);
  const excludedByMoodRef = useRef({});
  const moodReqSeqRef = useRef(0);

  // Song DNA
  const [dnaData, setDnaData] = useState(null);

  // Music Memory & Preferences
  const [memoryData, setMemoryData] = useState(null);
  const [memoryQuery, setMemoryQuery] = useState('');
  const [consent, setConsent] = useState(true);
  const [preferredArtists, setPreferredArtists] = useState([]);
  const [preferredGenres, setPreferredGenres] = useState([]);
  const [preferredMoods, setPreferredMoods] = useState([]);
  const [artistInput, setArtistInput] = useState('');
  const [genreInput, setGenreInput] = useState('');
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefStatus, setPrefStatus] = useState('');

  // Time Machine
  const [decade, setDecade] = useState('2000s');
  const [composerFilter, setComposerFilter] = useState('');
  const [timeData, setTimeData] = useState(null);

  // Living Playlist
  const [livingData, setLivingData] = useState(null);

  // AI Assistant
  const [prompt, setPrompt] = useState('');
  const [assistantRes, setAssistantRes] = useState(null);

  const switchTab = (id) => {
    setTab(id);
    setSearchParams({ tab: id });
  };

  const loadHome = useCallback(async () => {
    setHomeError('');
    try {
      const res = await discoveryApi.getHome();
      setHomeData(res);
      if (res?.userFeedback && typeof res.userFeedback === 'object') {
        setFeedbackState((prev) => ({ ...res.userFeedback, ...prev }));
      }
    } catch (e) {
      setHomeError(e?.response?.data?.message || 'Could not load AI Discovery home.');
    }
  }, []);

  useEffect(() => {
    loadHome();
    discoveryApi.getFeedback?.().then((res) => {
      if (res?.feedback && typeof res.feedback === 'object') {
        setFeedbackState((prev) => ({ ...res.feedback, ...prev }));
      }
    }).catch(() => {});
    discoveryApi.getPreferences().then((p) => {
      if (typeof p?.personalizationConsent === 'boolean') setConsent(p.personalizationConsent);
      if (Array.isArray(p?.preferredArtists)) setPreferredArtists(p.preferredArtists);
      if (Array.isArray(p?.preferredGenres)) setPreferredGenres(p.preferredGenres);
      if (Array.isArray(p?.preferredMoods)) setPreferredMoods(p.preferredMoods);
    }).catch(() => {});
  }, [loadHome]);

  const handleFeedback = useCallback(async (song, feedbackType) => {
    if (!song?.id) return;
    if (feedbackPending[song.id]) return;
    const isUnlike = feedbackType === 'like' && feedbackState[song.id] === 'like';
    if (!isUnlike && feedbackState[song.id] === feedbackType) return;
    const actionType = isUnlike ? 'unlike' : feedbackType;
    setFeedbackPending((prev) => ({ ...prev, [song.id]: true }));
    setError('');
    try {
      await discoveryApi.sendFeedback(song.id, actionType);
      setFeedbackState((prev) => {
        const next = { ...prev };
        if (isUnlike) delete next[song.id];
        else next[song.id] = feedbackType;
        return next;
      });
      showToast(
        isUnlike
          ? 'Removed from your AI likes.'
          : feedbackType === 'like'
            ? 'Saved to your AI taste.'
            : 'Got it — we will tune this down.'
      );
    } catch (e) {
      const msg = e?.response?.data?.message || 'Could not save feedback right now.';
      setError(msg);
      showToast(msg);
    } finally {
      setFeedbackPending((prev) => ({ ...prev, [song.id]: false }));
    }
  }, [feedbackPending, feedbackState, showToast]);

  const loadMood = useCallback(async (moodId, nextIntensity, excludeIds = [], { syncQueue = false } = {}) => {
    const seq = ++moodReqSeqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await discoveryApi.startMoodSession(moodId, nextIntensity, null, excludeIds);
      if (seq !== moodReqSeqRef.current) return;
      setMoodResult(res);
      if (syncQueue && res?.tracks?.length) {
        updateDiscoveryQueue?.(res.tracks, `${res?.mood?.label || 'Mood'} Mix`);
      }
    } catch (e) {
      if (seq !== moodReqSeqRef.current) return;
      setError(e?.response?.data?.message || 'Could not load mood recommendations.');
    } finally {
      if (seq === moodReqSeqRef.current) setLoading(false);
    }
  }, [updateDiscoveryQueue]);

  useEffect(() => {
    if (tab === 'moods') {
      excludedByMoodRef.current[selectedMood] = [];
      setMoodResult(null);
      loadMood(selectedMood, intensity, []);
    }
  }, [tab, selectedMood, intensity, loadMood]);

  useEffect(() => {
    if (tab !== 'dna') return;
    const targetId = currentSong?.id || homeData?.recommendedForYou?.[0]?.id;
    if (!targetId) return;
    setLoading(true);
    setError('');
    discoveryApi.getSongDna(targetId)
      .then(setDnaData)
      .catch(() => setError('Could not load Song DNA relationships.'))
      .finally(() => setLoading(false));
  }, [tab, currentSong?.id, homeData?.recommendedForYou]);

  const loadMemory = useCallback(async (q = '') => {
    setLoading(true);
    setError('');
    try {
      const res = await discoveryApi.getMemories(q);
      setMemoryData(res);
    } catch {
      setError('Sign in to view your Music Memory timeline.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'memory') loadMemory(memoryQuery);
  }, [tab, memoryQuery, loadMemory]);

  useEffect(() => {
    if (tab !== 'time-machine') return;
    setLoading(true);
    setError('');
    discoveryApi.getTimeMachine({ decade, composer: composerFilter })
      .then(setTimeData)
      .catch(() => setError('Could not load Time Machine catalogue.'))
      .finally(() => setLoading(false));
  }, [tab, decade, composerFilter]);

  useEffect(() => {
    if (tab !== 'living') return;
    setLoading(true);
    setError('');
    discoveryApi.getLivingPlaylist(selectedMood)
      .then(setLivingData)
      .catch(() => setError('Could not load Living Playlist.'))
      .finally(() => setLoading(false));
  }, [tab, selectedMood]);

  const ask = async (text) => {
    const q = String(text ?? prompt).trim();
    if (!q) return;
    setLoading(true);
    setError('');
    try {
      const res = await discoveryApi.askAssistant(q, currentSong?.id || null);
      setAssistantRes(res);
    } catch {
      setError('Assistant could not reach the discovery service.');
    } finally {
      setLoading(false);
    }
  };

  const toggleConsent = async () => {
    const next = !consent;
    setConsent(next);
    try {
      await discoveryApi.updatePreferences({
        preferredArtists,
        preferredGenres,
        preferredMoods,
        personalizationConsent: next,
      });
      showToast(next ? 'Personalisation enabled.' : 'Personalisation paused.');
    } catch {
      setConsent(!next);
    }
  };

  const addTag = (value, list, setter, clearInput) => {
    const clean = String(value || '').trim().slice(0, 60);
    if (!clean) return;
    if (!list.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      setter([...list, clean].slice(0, 20));
    }
    clearInput('');
  };

  const toggleMoodPref = (moodId) => {
    setPreferredMoods((prev) =>
      prev.includes(moodId) ? prev.filter((m) => m !== moodId) : [...prev, moodId].slice(0, 20)
    );
  };

  const savePreferences = async () => {
    if (savingPrefs) return;
    setSavingPrefs(true);
    setPrefStatus('');
    setError('');
    try {
      const saved = await discoveryApi.updatePreferences({
        preferredArtists,
        preferredGenres,
        preferredMoods,
        personalizationConsent: consent,
      });
      if (Array.isArray(saved?.preferredArtists)) setPreferredArtists(saved.preferredArtists);
      if (Array.isArray(saved?.preferredGenres)) setPreferredGenres(saved.preferredGenres);
      if (Array.isArray(saved?.preferredMoods)) setPreferredMoods(saved.preferredMoods);
      setPrefStatus('Preferences saved.');
      showToast('Preferences saved.');
    } catch (e) {
      const msg = e?.response?.data?.message || 'Could not save preferences.';
      setPrefStatus(msg);
      setError(msg);
    } finally {
      setSavingPrefs(false);
    }
  };

  const clearHistory = async () => {
    try {
      await discoveryApi.clearHistory();
      showToast('Listening history cleared.');
      loadMemory('');
    } catch {
      showToast('Sign in to manage listening history.');
    }
  };

  const hasPlayableSource = (s) => Boolean(s && (s.streamUrl || s.videoId || s.youtubeId) && s.isPlayable !== false);

  const playRecommendedTrack = useCallback(async (song, list = [], label = 'AI Discovery') => {
    if (!song?.id) {
      const msg = 'Cannot play this recommendation: missing track ID.';
      setError(msg);
      showToast(msg);
      return;
    }
    setError('');
    let playable = song;
    if (!hasPlayableSource(playable)) {
      try {
        const { data } = await api.get(`/music/song/${encodeURIComponent(song.id)}?fresh=1`);
        const resolved = data?.data || data;
        if (resolved?.id && hasPlayableSource(resolved)) {
          playable = { ...song, ...resolved };
        }
      } catch {
        // Handled cleanly below without inventing stream URLs
      }
    }
    if (!hasPlayableSource(playable)) {
      const msg = `Could not play "${song.title || 'this track'}": no playable audio or video source available.`;
      setError(msg);
      showToast(msg);
      return;
    }
    const updatedList = Array.isArray(list) && list.length
      ? list.map((item) => (item?.id === playable.id ? playable : item))
      : [playable];
    return playSong(playable, updatedList, { type: 'discovery', label });
  }, [playSong, showToast]);

  const playList = (tracks, label = 'AI Discovery') => {
    if (!tracks?.length) return;
    const firstPlayable = tracks.find(hasPlayableSource) || tracks[0];
    return playRecommendedTrack(firstPlayable, tracks, label);
  };

  const handleRefreshMoodMix = () => {
    const prevList = excludedByMoodRef.current[selectedMood] || [];
    const currentIds = (moodResult?.tracks || []).map((t) => t.id).filter(Boolean);
    const merged = [...new Set([...prevList, ...currentIds])].slice(-100);
    excludedByMoodRef.current[selectedMood] = merged;
    loadMood(selectedMood, intensity, merged, { syncQueue: true });
  };

  return (
    <div className="max-w-5xl mx-auto pb-28 space-y-6" data-testid="discovery-page">
      <header className="rounded-2xl bg-gradient-to-br from-rose-950/60 via-surface-2 to-black border border-white/10 p-5 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-widest text-rose-400">TamilTune AI Discovery</p>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
          Discover Tamil Music Intelligently
        </h1>
        <p className="text-sm text-zinc-300 mt-1">
          Explore Mood Universe, Song DNA relationships, Music Memory, Time Machine, Living Mixes, and the AI Assistant.
        </p>
      </header>

      <div role="tablist" aria-label="Discovery sections" className="flex flex-wrap gap-2">
        {TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`discovery-tab-${id}`}
              onClick={() => switchTab(id)}
              className={`press min-h-11 px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-2 transition-colors ${
                active ? 'bg-brand-500 text-black' : 'bg-white/10 text-zinc-200 hover:bg-white/15'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {homeError && (
        <div role="alert" data-testid="home-error-alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-950/60 border border-[#e11d48]/40 px-4 py-3 text-sm text-rose-200">
          <span>{homeError}</span>
          <button
            type="button"
            onClick={loadHome}
            className="press min-h-9 px-3 rounded-full bg-[#e11d48] text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {(error || playbackError) && (
        <div role="alert" className="rounded-xl bg-rose-950/60 border border-rose-500/30 px-4 py-3 text-sm text-rose-200">
          {error || playbackError}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-zinc-400 py-4">
          <Loader2 className="w-4 h-4 animate-spin text-brand-400" />
          <span>Analysing Tamil catalogue...</span>
        </div>
      )}

      {tab === 'moods' && (
        <section className="space-y-4" data-testid="mood-universe-panel">
          <div className="flex flex-wrap gap-2">
            {(homeData?.moods || []).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedMood(m.id)}
                data-testid={`mood-chip-${m.id}`}
                style={selectedMood === m.id ? { backgroundColor: m.accent, color: '#000' } : undefined}
                className={`min-h-11 px-3.5 rounded-full text-xs font-bold transition-colors ${
                  selectedMood === m.id ? '' : 'bg-white/10 text-zinc-200 hover:bg-white/15'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-4 bg-surface-2 rounded-xl p-3 border border-white/5">
            <label htmlFor="mood-intensity" className="text-xs font-semibold text-zinc-300">
              Mood intensity: {Math.round(intensity * 100)}%
            </label>
            <input
              id="mood-intensity"
              type="range"
              min="0.2"
              max="1"
              step="0.1"
              value={intensity}
              onChange={(e) => setIntensity(Number(e.target.value))}
              className="flex-1 accent-rose-500"
            />
            {moodResult?.tracks?.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRefreshMoodMix}
                  data-testid="refresh-mood-mix"
                  className="press min-h-11 px-3.5 rounded-full bg-white/10 hover:bg-white/15 text-zinc-200 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh Mix
                </button>
                <button
                  type="button"
                  onClick={() => playList(moodResult.tracks, `${moodResult?.mood?.label || 'Mood'} Mix`)}
                  className="press min-h-11 px-4 rounded-full bg-brand-500 text-black text-xs font-bold"
                >
                  Play Mood Mix
                </button>
              </div>
            )}
          </div>
          {(moodResult?.notice || moodResult?.lowConfidenceNotice) && (
            <p data-testid="mood-confidence-notice" className="text-xs text-amber-300/90 bg-amber-950/30 border border-amber-500/20 rounded-lg px-3 py-2">
              {moodResult.notice || moodResult.lowConfidenceNotice}
            </p>
          )}
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(moodResult?.tracks || []).map((t) => (
              <TrackRow
                key={t.id}
                song={t}
                onPlay={(s) => playRecommendedTrack(s, moodResult.tracks, `${moodResult?.mood?.label || 'Mood'} Mix`)}
                onQueue={addToQueue}
                onFeedback={handleFeedback}
                feedback={feedbackState[t.id]}
                feedbackBusy={Boolean(feedbackPending[t.id])}
              />
            ))}
          </div>
          {!loading && moodResult && (moodResult.tracks || []).length === 0 && !moodResult.notice && (
            <p className="text-sm text-zinc-400 py-4">
              No verified Tamil songs matched this mood closely enough yet. Try another mood or adjust intensity.
            </p>
          )}
        </section>
      )}

      {tab === 'dna' && (
        <section className="space-y-4" data-testid="song-dna-panel">
          {dnaData ? (
            <>
              <div className="rounded-xl bg-surface-2 border border-white/10 p-4 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-rose-400">Verified Metadata</p>
                <h2 className="text-lg font-bold text-white">{dnaData.track.title}</h2>
                <div className="flex flex-wrap gap-2 text-xs text-zinc-300">
                  {dnaData.factualMetadata.composer && <span className="px-2.5 py-1 rounded-full bg-white/10">Composer: {dnaData.factualMetadata.composer}</span>}
                  {dnaData.factualMetadata.movie && <span className="px-2.5 py-1 rounded-full bg-white/10">Movie: {dnaData.factualMetadata.movie}</span>}
                  {dnaData.factualMetadata.singers.map((s) => (
                    <span key={s} className="px-2.5 py-1 rounded-full bg-white/10">Singer: {s}</span>
                  ))}
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {dnaData.relatedTracks.map((rel, i) => {
                  const edge = dnaData.edges.find((e) => e.target === `track:${rel.id}`);
                  const badge = edge?.kind === 'factual' ? 'Verified link' : 'Inferred similarity';
                  return (
                    <TrackRow
                      key={rel.id || i}
                      song={rel}
                      subtitle={`${badge} · ${edge?.label || rel.explanation}`}
                      onPlay={(s) => playRecommendedTrack(s, dnaData.relatedTracks, 'Song DNA')}
                      onQueue={addToQueue}
                      onFeedback={handleFeedback}
                      feedback={feedbackState[rel.id]}
                      feedbackBusy={Boolean(feedbackPending[rel.id])}
                    />
                  );
                })}
              </div>
            </>
          ) : (
            <p className="text-sm text-zinc-400">Play or select a song to inspect its Song DNA.</p>
          )}
        </section>
      )}

      {tab === 'memory' && (
        <section className="space-y-4" data-testid="music-memory-panel">
          <div className="flex flex-wrap items-center gap-2 justify-between bg-surface-2 rounded-xl p-3 border border-white/5">
            <input
              type="search"
              value={memoryQuery}
              onChange={(e) => setMemoryQuery(e.target.value)}
              placeholder="Search your listening memory..."
              aria-label="Search listening memory"
              className="flex-1 min-w-[200px] min-h-11 px-3 rounded-lg bg-black/50 border border-white/10 text-sm text-white"
            />
            <button
              type="button"
              onClick={toggleConsent}
              className="min-h-11 px-3 rounded-full bg-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Personalisation: {consent ? 'On' : 'Paused'}
            </button>
            <button
              type="button"
              onClick={clearHistory}
              className="min-h-11 px-3 rounded-full bg-rose-500/20 text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" />
              Clear history
            </button>
          </div>
          <div className="rounded-xl bg-surface-2 border border-white/10 p-4 space-y-4" data-testid="preferences-editor">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">AI Taste Preferences</h2>
                <p className="text-xs text-zinc-400">Choose favourite artists, genres, and moods to personalise recommendations.</p>
              </div>
              <button
                type="button"
                onClick={savePreferences}
                disabled={savingPrefs}
                className="press min-h-10 px-4 rounded-full bg-[#e11d48] text-white text-xs font-bold disabled:opacity-60"
              >
                {savingPrefs ? 'Saving...' : 'Save Preferences'}
              </button>
            </div>
            {prefStatus && <p className="text-xs text-emerald-400" role="status">{prefStatus}</p>}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="pref-artist-input" className="text-xs font-semibold text-zinc-300">Preferred Artists</label>
                <div className="flex gap-2">
                  <input
                    id="pref-artist-input"
                    type="text"
                    value={artistInput}
                    onChange={(e) => setArtistInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(artistInput, preferredArtists, setPreferredArtists, setArtistInput); } }}
                    placeholder="e.g. A. R. Rahman"
                    className="flex-1 min-h-10 px-3 rounded-lg bg-black/50 border border-white/10 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => addTag(artistInput, preferredArtists, setPreferredArtists, setArtistInput)}
                    className="min-h-10 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {preferredArtists.map((a) => (
                    <span key={a} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-xs text-zinc-200">
                      {a}
                      <button type="button" aria-label={`Remove artist ${a}`} onClick={() => setPreferredArtists((prev) => prev.filter((x) => x !== a))} className="text-zinc-400 hover:text-white">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="pref-genre-input" className="text-xs font-semibold text-zinc-300">Preferred Genres</label>
                <div className="flex gap-2">
                  <input
                    id="pref-genre-input"
                    type="text"
                    value={genreInput}
                    onChange={(e) => setGenreInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(genreInput, preferredGenres, setPreferredGenres, setGenreInput); } }}
                    placeholder="e.g. Melody, Folk"
                    className="flex-1 min-h-10 px-3 rounded-lg bg-black/50 border border-white/10 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => addTag(genreInput, preferredGenres, setPreferredGenres, setGenreInput)}
                    className="min-h-10 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {preferredGenres.map((g) => (
                    <span key={g} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-xs text-zinc-200">
                      {g}
                      <button type="button" aria-label={`Remove genre ${g}`} onClick={() => setPreferredGenres((prev) => prev.filter((x) => x !== g))} className="text-zinc-400 hover:text-white">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-zinc-300">Preferred Moods</p>
              <div className="flex flex-wrap gap-1.5">
                {(homeData?.moods?.length ? homeData.moods.map((m) => m.id) : PRESET_MOODS).map((mId) => {
                  const active = preferredMoods.includes(mId);
                  return (
                    <button
                      key={mId}
                      type="button"
                      onClick={() => toggleMoodPref(mId)}
                      aria-pressed={active}
                      className={`min-h-9 px-3 rounded-full text-xs font-semibold transition-colors ${
                        active ? 'bg-[#e11d48] text-white' : 'bg-white/10 text-zinc-300 hover:bg-white/15'
                      }`}
                    >
                      {mId}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {memoryData && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  ['Today', memoryData.periods?.daily ?? 0],
                  ['This week', memoryData.periods?.weekly ?? 0],
                  ['This month', memoryData.periods?.monthly ?? 0],
                  ['This year', memoryData.periods?.yearly ?? 0],
                ].map(([label, val]) => (
                  <div key={label} className="rounded-xl bg-surface-2 p-3 border border-white/5">
                    <p className="text-xs text-zinc-400">{label}</p>
                    <p className="text-xl font-extrabold text-white">{val}</p>
                  </div>
                ))}
              </div>
              {memoryData.forgottenSongs?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-white">Forgotten Favourites</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {memoryData.forgottenSongs.map((s) => (
                      <TrackRow
                        key={s.id}
                        song={s}
                        onPlay={(x) => playSong(x, memoryData.forgottenSongs)}
                        onQueue={addToQueue}
                        onFeedback={handleFeedback}
                        feedback={feedbackState[s.id]}
                        feedbackBusy={Boolean(feedbackPending[s.id])}
                      />
                    ))}
                  </div>
                </div>
              )}
              {memoryData.mostReplayed?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-white">Most Replayed</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {memoryData.mostReplayed.map((s) => (
                      <TrackRow
                        key={s.id}
                        song={s}
                        subtitle={`Played ${s.playCount} times`}
                        onPlay={(x) => playRecommendedTrack(x, memoryData.mostReplayed, 'Most Replayed')}
                        onQueue={addToQueue}
                        onFeedback={handleFeedback}
                        feedback={feedbackState[s.id]}
                        feedbackBusy={Boolean(feedbackPending[s.id])}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {tab === 'time-machine' && (
        <section className="space-y-4" data-testid="time-machine-panel">
          <div className="flex flex-wrap gap-2 items-center">
            {DECADES.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDecade(d)}
                className={`min-h-11 px-4 rounded-full text-xs font-bold ${
                  decade === d ? 'bg-brand-500 text-black' : 'bg-white/10 text-zinc-200'
                }`}
              >
                {d}
              </button>
            ))}
            <input
              type="text"
              value={composerFilter}
              onChange={(e) => setComposerFilter(e.target.value)}
              placeholder="Filter by composer (e.g. Rahman)..."
              aria-label="Filter by composer"
              className="min-h-11 px-3 rounded-lg bg-surface-2 border border-white/10 text-sm text-white flex-1 min-w-[180px]"
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(timeData?.tracks || []).map((t) => (
              <TrackRow
                key={t.id}
                song={t}
                onPlay={(s) => playRecommendedTrack(s, timeData.tracks, `${decade} Time Machine`)}
                onQueue={addToQueue}
                onFeedback={handleFeedback}
                feedback={feedbackState[t.id]}
                feedbackBusy={Boolean(feedbackPending[t.id])}
              />
            ))}
          </div>
        </section>
      )}

      {tab === 'living' && (
        <section className="space-y-4" data-testid="living-playlist-panel">
          <div className="flex items-center justify-between gap-3 bg-surface-2 rounded-xl p-4 border border-white/5">
            <div>
              <h2 className="text-base font-bold text-white">{livingData?.name || 'TamilTune Living Mix'}</h2>
              <p className="text-xs text-zinc-400">{livingData?.description}</p>
            </div>
            {livingData?.tracks?.length > 0 && (
              <button
                type="button"
                onClick={() => playList(livingData.tracks)}
                className="press min-h-11 px-4 rounded-full bg-brand-500 text-black text-xs font-bold"
              >
                Play Mix
              </button>
            )}
          </div>
          {(moodResult?.notice || moodResult?.lowConfidenceNotice) && (
            <p data-testid="mood-confidence-notice" className="text-xs text-amber-300/90 bg-amber-950/30 border border-amber-500/20 rounded-lg px-3 py-2">
              {moodResult.notice || moodResult.lowConfidenceNotice}
            </p>
          )}
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(livingData?.tracks || []).map((t) => (
              <TrackRow
                key={t.id}
                song={t}
                onPlay={(s) => playRecommendedTrack(s, livingData.tracks, livingData?.name || 'Living Mix')}
                onQueue={addToQueue}
                onFeedback={handleFeedback}
                feedback={feedbackState[t.id]}
                feedbackBusy={Boolean(feedbackPending[t.id])}
              />
            ))}
          </div>
        </section>
      )}

      {tab === 'assistant' && (
        <section className="space-y-4" data-testid="ai-assistant-panel">
          <form
            onSubmit={(e) => { e.preventDefault(); ask(); }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask TamilTune AI (e.g. Play peaceful Tamil songs)..."
              aria-label="Ask TamilTune AI Assistant"
              className="flex-1 min-h-11 px-4 rounded-full bg-surface-2 border border-white/10 text-sm text-white"
            />
            <button
              type="submit"
              className="press min-h-11 px-5 rounded-full bg-brand-500 text-black text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Send className="w-4 h-4" />
              Ask
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => { setPrompt(q); ask(q); }}
                className="min-h-11 px-3 rounded-full bg-white/10 hover:bg-white/15 text-xs text-zinc-200"
              >
                {q}
              </button>
            ))}
          </div>
          {assistantRes && (
            <div className="space-y-3">
              <p className="text-sm font-medium text-zinc-200" data-testid="assistant-reply">{assistantRes.reply}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(assistantRes.tracks || []).map((t) => (
                  <TrackRow
                    key={t.id}
                    song={t}
                    onPlay={(s) => playRecommendedTrack(s, assistantRes.tracks, 'AI Assistant')}
                    onQueue={addToQueue}
                    onFeedback={handleFeedback}
                    feedback={feedbackState[t.id]}
                    feedbackBusy={Boolean(feedbackPending[t.id])}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default Discovery;
