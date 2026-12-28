import React, { useEffect, useState, useCallback } from 'react';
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
} from 'lucide-react';
import { discoveryApi } from '../services/discoveryApi';
import { useAudio } from '../context/AudioContext';
import SafeImage from '../components/common/SafeImage';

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

const TrackRow = ({ song, onPlay, onQueue, subtitle }) => (
  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-surface-2 hover:bg-surface-3 border border-white/5 transition-colors">
    <SafeImage src={song.image} alt="" className="w-12 h-12 rounded-lg object-cover bg-surface-4 flex-shrink-0" />
    <div className="min-w-0 flex-1">
      <p dir="auto" className="text-sm font-semibold text-white truncate">{song.title}</p>
      <p dir="auto" className="text-xs text-zinc-400 truncate">{song.artist || (song.singers || []).join(', ')}</p>
      {(subtitle || song.explanation) && (
        <p className="text-[11px] text-rose-400 truncate mt-0.5">{subtitle || song.explanation}</p>
      )}
    </div>
    <button
      type="button"
      onClick={() => onQueue(song)}
      aria-label={`Add ${song.title} to queue`}
      className="press min-w-11 min-h-11 inline-flex items-center justify-center rounded-full bg-white/10 hover:bg-white/15 text-zinc-200 flex-shrink-0"
    >
      <Plus className="w-4 h-4" />
    </button>
    <button
      type="button"
      onClick={() => onPlay(song)}
      aria-label={`Play ${song.title}`}
      className="press min-w-11 min-h-11 inline-flex items-center justify-center rounded-full bg-brand-500 text-black flex-shrink-0"
    >
      <Play className="w-4 h-4 fill-black ml-0.5" />
    </button>
  </div>
);

const Discovery = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || 'moods';
  const [tab, setTab] = useState(TABS.some((t) => t.id === initialTab) ? initialTab : 'moods');
  const { currentSong, playSong, addToQueue, showToast } = useAudio();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [homeData, setHomeData] = useState(null);

  // Mood Universe
  const [selectedMood, setSelectedMood] = useState('romantic');
  const [intensity, setIntensity] = useState(0.7);
  const [moodResult, setMoodResult] = useState(null);

  // Song DNA
  const [dnaData, setDnaData] = useState(null);

  // Music Memory & Privacy
  const [memoryData, setMemoryData] = useState(null);
  const [memoryQuery, setMemoryQuery] = useState('');
  const [consent, setConsent] = useState(true);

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

  useEffect(() => {
    discoveryApi.getHome().then(setHomeData).catch(() => {});
    discoveryApi.getPreferences().then((p) => {
      if (typeof p?.personalizationConsent === 'boolean') setConsent(p.personalizationConsent);
    }).catch(() => {});
  }, []);

  const loadMood = useCallback(async (moodId, nextIntensity) => {
    setLoading(true);
    setError('');
    try {
      const res = await discoveryApi.startMoodSession(moodId, nextIntensity);
      setMoodResult(res);
    } catch (e) {
      setError(e?.response?.data?.message || 'Could not load mood recommendations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'moods') loadMood(selectedMood, intensity);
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
      await discoveryApi.updatePreferences({ personalizationConsent: next });
      showToast(next ? 'Personalisation enabled.' : 'Personalisation paused.');
    } catch {
      setConsent(!next);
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

  const playList = (tracks) => {
    if (!tracks?.length) return;
    playSong(tracks[0], tracks, { type: 'discovery', label: 'AI Discovery' });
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

      {error && (
        <div role="alert" className="rounded-xl bg-rose-950/60 border border-rose-500/30 px-4 py-3 text-sm text-rose-200">
          {error}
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
              <button
                type="button"
                onClick={() => playList(moodResult.tracks)}
                className="press min-h-11 px-4 rounded-full bg-brand-500 text-black text-xs font-bold"
              >
                Play Mood Mix
              </button>
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(moodResult?.tracks || []).map((t) => (
              <TrackRow key={t.id} song={t} onPlay={(s) => playSong(s, moodResult.tracks)} onQueue={addToQueue} />
            ))}
          </div>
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
                      onPlay={(s) => playSong(s, dnaData.relatedTracks)}
                      onQueue={addToQueue}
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
                      <TrackRow key={s.id} song={s} onPlay={(x) => playSong(x, memoryData.forgottenSongs)} onQueue={addToQueue} />
                    ))}
                  </div>
                </div>
              )}
              {memoryData.mostReplayed?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-white">Most Replayed</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {memoryData.mostReplayed.map((s) => (
                      <TrackRow key={s.id} song={s} subtitle={`Played ${s.playCount} times`} onPlay={(x) => playSong(x, memoryData.mostReplayed)} onQueue={addToQueue} />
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
              <TrackRow key={t.id} song={t} onPlay={(s) => playSong(s, timeData.tracks)} onQueue={addToQueue} />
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
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(livingData?.tracks || []).map((t) => (
              <TrackRow key={t.id} song={t} onPlay={(s) => playSong(s, livingData.tracks)} onQueue={addToQueue} />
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
                  <TrackRow key={t.id} song={t} onPlay={(s) => playSong(s, assistantRes.tracks)} onQueue={addToQueue} />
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
