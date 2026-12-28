import React, { useState, useId, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Trash2, Loader2, Copy, Check } from 'lucide-react';
import BottomSheet from '../common/BottomSheet';
import { profileApi } from '../../lib/communityApi';
import { useAuth } from '../../context/AuthContext';
import { useAudio } from '../../context/AudioContext';
import { useTheme } from '../../context/ThemeContext';
import { isNativeApp } from '../../lib/platform';
import VideoSettings from '../player/VideoSettings';
import BlockedSongs from './BlockedSongs';
import { sameText } from '../../lib/lastSeen';
import { formatPlaybackLog, getPlaybackLog } from '../../lib/playbackLog';
import { LANGUAGE_CHOICES, PLAYER_STYLE_CHOICES, getPreferredLanguages, setPreferredLanguages } from '../../lib/taste';
import { MOOD_THEMES } from '../../lib/themeMoodEngine';
import { CROSSFADE_OPTIONS } from '../../lib/crossfade';
import { QUALITY_OPTIONS, isRequestedQualityAvailable } from '../../lib/streamQuality';
import {
  EMBEDDED_PLAYER_ID,
  EXTERNAL_PREFS_EVENT,
  detectInstalledExternalPlayers,
  getSelectedYouTubeProvider,
  readExternalPlayerPrefs,
  setSelectedYouTubeProvider,
  writeExternalPlayerPrefs,
} from '../../lib/externalPlayer';
import { loadTaste, saveTaste } from '../../lib/tasteApi';

const Toggle = ({ label, hint, checked, onChange, disabled }) => {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <label id={`${id}-l`} className="block text-sm font-semibold text-white">{label}</label>
        <p className="text-xs text-zinc-400">{hint}</p>
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={`${id}-l`} disabled={disabled} onClick={() => onChange(!checked)}
        className={`relative w-12 h-7 rounded-full flex-shrink-0 transition-colors disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 ${checked ? 'bg-brand-500' : 'bg-zinc-600'}`}>
        <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
};

/**
 * Privacy toggles, sign out and account deletion.
 * @param {{ profile: object, open: boolean, onClose: () => void, onChange: (patch: object) => void }} props
 */
const SettingsSheet = ({ profile, open, onClose, onChange }) => {
  const { logout, user } = useAuth();
  const { autoplay, setAutoplay, crossfadeSec, setCrossfadeSec, streamQuality, setStreamQuality, dataSaver, setDataSaver, dataSaverActive, currentSong } = useAudio();
  const { reduceEffects, setReduceEffects, playerStyle, setPlayerStyle, themeMode, setThemeMode, manualMood, setManualMood, themeIntensity, setThemeIntensity, bgAnimation, setBgAnimation } = useTheme();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logCopied, setLogCopied] = useState(false);
  const [languages, setLanguages] = useState(() => getPreferredLanguages());
  const [tasteSnapshot, setTasteSnapshot] = useState(null);
  const [savingLangs, setSavingLangs] = useState(false);
  const [extPrefs, setExtPrefs] = useState(() => readExternalPlayerPrefs(typeof window !== 'undefined' ? window.localStorage : null));
  const [installedExtPlayers, setInstalledExtPlayers] = useState([]);
  const [detectingPlayers, setDetectingPlayers] = useState(false);
  const pid = useId();

  useEffect(() => {
    if (!open || !isNativeApp()) return undefined;
    let active = true;
    setDetectingPlayers(true);
    detectInstalledExternalPlayers()
      .then((list) => {
        if (!active) return;
        setInstalledExtPlayers(list);
      })
      .finally(() => {
        if (active) setDetectingPlayers(false);
      });
    return () => { active = false; };
  }, [open]);

  useEffect(() => {
    const onExt = (e) => { if (e?.detail) setExtPrefs(e.detail); };
    window.addEventListener(EXTERNAL_PREFS_EVENT, onExt);
    return () => window.removeEventListener(EXTERNAL_PREFS_EVENT, onExt);
  }, []);

  const updateExtPrefs = (patch) => {
    const next = writeExternalPlayerPrefs(typeof window !== 'undefined' ? window.localStorage : null, patch);
    setExtPrefs(next);
  };

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    loadTaste()
      .then((d) => {
        if (!active) return;
        setTasteSnapshot(d.taste || { artists: [], composers: [], eras: [], skipped: false });
        if (d.taste?.languages?.length) {
          setLanguages(d.taste.languages);
          setPreferredLanguages(d.taste.languages);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [open, user]);

  const toggleLanguage = async (langId) => {
    const has = languages.includes(langId);
    const rawNext = has ? languages.filter((l) => l !== langId) : [...languages, langId];
    const next = rawNext.length ? rawNext : ['tamil']; // optional: clearing falls back to Tamil default
    setLanguages(next);
    setPreferredLanguages(next);
    if (!user) return;
    setSavingLangs(true);
    setError('');
    try {
      const base = tasteSnapshot || { artists: [], composers: [], eras: [], skipped: false };
      const saved = await saveTaste({
        artists: base.artists || [],
        composers: base.composers || [],
        eras: base.eras || [],
        languages: next,
        skipped: base.skipped,
      });
      setTasteSnapshot(saved);
    } catch (e) {
      setError(e?.message || 'Could not save languages.');
    } finally {
      setSavingLangs(false);
    }
  };

  const copyPlaybackLog = async () => {
    try {
      const text = formatPlaybackLog();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setLogCopied(true);
      setTimeout(() => setLogCopied(false), 2500);
    } catch {
      setError('Could not copy playback log.');
    }
  };

  const update = async (patch) => {
    setError('');
    const prev = { isPublicProfile: profile.isPublicProfile, showHistory: profile.showHistory };
    onChange(patch); // optimistic
    try {
      await profileApi.update(patch);
    } catch (e) {
      onChange(prev);
      setError(e.message);
    }
  };

  const signOut = () => { onClose(); logout(); navigate('/'); };

  const openNotificationSettings = async () => {
    try {
      const { CapacitorMusicControls } = await import('capacitor-music-controls-plugin');
      if (typeof CapacitorMusicControls?.openNotificationSettings === 'function') {
        await CapacitorMusicControls.openNotificationSettings();
      }
    } catch (e) {
      console.warn('Failed to open notification settings:', e?.message || e);
    }
  };

  const openBattery = async () => {
    try {
      const { CapacitorMusicControls } = await import('capacitor-music-controls-plugin');
      if (typeof CapacitorMusicControls?.openBatterySettings === 'function') {
        await CapacitorMusicControls.openBatterySettings();
      }
    } catch (e) {
      console.warn('Failed to open battery settings:', e?.message || e);
    }
  };

  const destroy = async (e) => {
    e.preventDefault();
    if (!confirmed || !sameText(password, user?.email)) return;
    setBusy(true);
    setError('');
    try {
      await profileApi.deleteAccount(password.trim());
      onClose();
      logout();
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Settings" subtitle="Privacy and account">
      <div className="py-2 divide-y divide-white/10">
        <Toggle label="Public profile" hint="Anyone with your link can see your profile. Off shows only your name and photo." checked={profile.isPublicProfile} onChange={(v) => update({ isPublicProfile: v })} />
        <Toggle label="Show listening history" hint="Let visitors see your recently played songs." checked={profile.showHistory} disabled={!profile.isPublicProfile} onChange={(v) => update({ showHistory: v })} />
        <Toggle label="Autoplay similar songs" hint="When your songs run out, keep playing songs like them. Also in the play queue." checked={autoplay} onChange={setAutoplay} />
        <Toggle label="Reduce effects" hint="Turn off visualizer motion and ambient blur to save battery." checked={reduceEffects} onChange={setReduceEffects} />
        <Toggle label="Background animation" hint="Animate subtle mood atmosphere behind Now Playing." checked={bgAnimation} onChange={setBgAnimation} />
        <div className="py-3 space-y-2.5" data-testid="settings-dynamic-theme">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-white">Dynamic theme</span>
              <p className="text-xs text-zinc-400">Auto-adapt player colors from song artwork & mood</p>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0" role="group" aria-label="Dynamic theme mode">
              {[
                { id: 'auto', label: 'Auto' },
                { id: 'artwork', label: 'Artwork' },
                { id: 'manual', label: 'Manual' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setThemeMode(m.id)}
                  aria-pressed={themeMode === m.id}
                  data-testid={`theme-mode-${m.id}`}
                  style={themeMode === m.id ? { backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' } : undefined}
                  className={`min-h-11 px-3 rounded-full text-xs font-semibold transition-colors ${
                    themeMode === m.id ? '' : 'bg-white/10 text-zinc-300 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          {themeMode === 'manual' && (
            <div className="flex flex-wrap gap-1.5 pt-1" role="group" aria-label="Manual mood theme">
              {MOOD_THEMES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setManualMood(m.id)}
                  aria-pressed={manualMood === m.id}
                  data-testid={`manual-mood-${m.id}`}
                  style={manualMood === m.id ? { backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' } : undefined}
                  className={`min-h-9 px-3 rounded-full text-xs font-semibold transition-colors ${
                    manualMood === m.id ? '' : 'bg-white/10 text-zinc-300 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-4 pt-1">
            <label htmlFor="theme-intensity-range" className="text-xs text-zinc-400">
              Theme intensity ({Math.round(themeIntensity * 100)}%)
            </label>
            <input
              id="theme-intensity-range"
              type="range"
              min="0.4"
              max="1"
              step="0.05"
              value={themeIntensity}
              onChange={(e) => setThemeIntensity(parseFloat(e.target.value))}
              className="w-36 accent-white"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 py-3" data-testid="settings-player-style">
          <div className="min-w-0">
            <span className="block text-sm font-semibold text-white">Player style</span>
            <p className="text-xs text-zinc-400">Choose how Now Playing looks in audio mode</p>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap justify-end" role="group" aria-label="Player style">
            {PLAYER_STYLE_CHOICES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={async () => {
                  setPlayerStyle(opt.id);
                  if (!user) return;
                  try {
                    const base = tasteSnapshot || { artists: [], composers: [], eras: [], languages, skipped: false };
                    const saved = await saveTaste({
                      artists: base.artists || [],
                      composers: base.composers || [],
                      eras: base.eras || [],
                      languages: base.languages || languages,
                      playerStyle: opt.id,
                      skipped: base.skipped,
                    });
                    setTasteSnapshot(saved);
                  } catch {
                    // Local preference already updated
                  }
                }}
                aria-pressed={playerStyle === opt.id}
                data-testid={`player-style-${opt.id}`}
                style={playerStyle === opt.id ? { backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' } : undefined}
                className={`min-h-11 px-3 rounded-full text-xs font-semibold transition-colors ${
                  playerStyle === opt.id ? '' : 'bg-white/10 text-zinc-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                {opt.label.replace(' Stage', '').replace(' Deck', '')}
              </button>
            ))}
          </div>
        </div>
        <div className="py-3 space-y-2.5" data-testid="settings-stream-quality">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-white">Audio stream quality</span>
              <p className="text-xs text-zinc-400">
                {QUALITY_OPTIONS.find((o) => o.id === streamQuality)?.hint || 'Select preferred streaming quality'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0" role="group" aria-label="Audio stream quality">
              {QUALITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStreamQuality(opt.id)}
                  aria-pressed={streamQuality === opt.id}
                  data-testid={`quality-${opt.id}`}
                  className={`min-h-11 px-3 rounded-full text-xs font-semibold transition-colors ${
                    streamQuality === opt.id
                      ? 'bg-brand-500 text-white'
                      : 'bg-white/10 text-zinc-300 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          {currentSong && !isRequestedQualityAvailable(currentSong, streamQuality) && (
            <p className="text-xs text-amber-300" data-testid="quality-unavailable-note">
              This song does not offer {QUALITY_OPTIONS.find((o) => o.id === streamQuality)?.label} quality; playing the closest available stream.
            </p>
          )}
        </div>
        <Toggle
          label="Data Saver on mobile data"
          hint={
            dataSaverActive
              ? 'Active on cellular: using Low quality and pausing next-track preloading'
              : 'Uses Low quality and avoids next-track preloading on cellular connections'
          }
          checked={dataSaver}
          onChange={setDataSaver}
        />
        <div className="flex items-center justify-between gap-4 py-3" data-testid="settings-crossfade">
          <div className="min-w-0">
            <span className="block text-sm font-semibold text-white">Crossfade</span>
            <p className="text-xs text-zinc-400">Smoothly blend into the next audio track (bypassed on YouTube & iOS)</p>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0" role="group" aria-label="Crossfade duration">
            {CROSSFADE_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setCrossfadeSec(sec)}
                aria-pressed={crossfadeSec === sec}
                data-testid={`crossfade-${sec}`}
                className={`min-h-11 px-3 rounded-full text-xs font-semibold transition-colors ${
                  crossfadeSec === sec ? 'bg-brand-500 text-black' : 'bg-white/10 text-zinc-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                {sec === 0 ? 'Off' : `${sec}s`}
              </button>
            ))}
          </div>
        </div>
        <div className="py-3 border-t border-white/5" data-testid="settings-external-player">
          <div className="mb-2">
            <span className="block text-sm font-semibold text-white">YouTube playback provider</span>
            <p className="text-xs text-zinc-400">
              Play YouTube inside TamilTune by default, or hand off to an installed external app
            </p>
          </div>
          {isNativeApp() && (
            <div className="flex flex-wrap gap-2 mb-2.5" role="group" aria-label="YouTube playback provider">
              <button
                type="button"
                onClick={() => setExtPrefs(setSelectedYouTubeProvider(typeof window !== 'undefined' ? window.localStorage : null, EMBEDDED_PLAYER_ID))}
                aria-pressed={getSelectedYouTubeProvider(extPrefs) === EMBEDDED_PLAYER_ID}
                data-testid="external-player-embedded"
                className={`min-h-11 px-3 rounded-full text-xs font-semibold transition-colors ${
                  getSelectedYouTubeProvider(extPrefs) === EMBEDDED_PLAYER_ID
                    ? 'bg-brand-500 text-black'
                    : 'bg-white/10 text-zinc-200 hover:bg-white/15 hover:text-white'
                }`}
              >
                TamilTune Embedded
              </button>
              {installedExtPlayers.map((player) => {
                const selected = getSelectedYouTubeProvider(extPrefs) === player.id;
                return (
                  <button
                    key={player.id}
                    type="button"
                    onClick={() => setExtPrefs(setSelectedYouTubeProvider(typeof window !== 'undefined' ? window.localStorage : null, player.id))}
                    aria-pressed={selected}
                    data-testid={`external-player-${player.id}`}
                    className={`min-h-11 px-3 rounded-full text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-brand-500 text-black'
                        : 'bg-white/10 text-zinc-200 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {player.label}
                  </button>
                );
              })}
            </div>
          )}
          <Toggle
            label="External YouTube playback"
            hint="Open verified YouTube songs in ReVanced YouTube, ReVanced Music, or YouTube while keeping your TamilTune queue"
            checked={Boolean(extPrefs.enabled)}
            onChange={(v) => updateExtPrefs({ enabled: v })}
          />
          {extPrefs.enabled && (
            <div className="mt-2 space-y-2.5 pl-1">
              {!isNativeApp() ? (
                <p className="text-xs text-zinc-400">
                  External app selection is available in the TamilTune Android app.
                </p>
              ) : detectingPlayers ? (
                <p className="text-xs text-zinc-400">Checking installed playback apps...</p>
              ) : installedExtPlayers.length === 0 ? (
                <p className="text-xs text-amber-300" data-testid="external-players-empty">
                  No supported YouTube or ReVanced app is installed on this device.
                </p>
              ) : (
                <>
                  <div>
                    <span className="block text-xs font-semibold text-zinc-300 mb-1.5">
                      Installed playback app
                    </span>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Preferred external player">
                      {installedExtPlayers.map((player) => {
                        const activeId = installedExtPlayers.some((p) => p.id === extPrefs.preferredPlayer)
                          ? extPrefs.preferredPlayer
                          : installedExtPlayers[0]?.id;
                        const selected = activeId === player.id;
                        return (
                          <button
                            key={player.id}
                            type="button"
                            onClick={() => updateExtPrefs({ preferredPlayer: player.id })}
                            aria-pressed={selected}
                            data-testid={`external-player-${player.id}`}
                            className={`min-h-11 px-3 rounded-full text-xs font-semibold transition-colors ${
                              selected
                                ? 'bg-brand-500 text-black'
                                : 'bg-white/10 text-zinc-200 hover:bg-white/15 hover:text-white'
                            }`}
                          >
                            {player.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <Toggle
                    label="Fallback to standard YouTube"
                    hint="Use standard YouTube if the preferred ReVanced app is unavailable"
                    checked={extPrefs.allowFallback !== false}
                    onChange={(v) => updateExtPrefs({ allowFallback: v })}
                  />
                </>
              )}
            </div>
          )}
        </div>
        {isNativeApp() && (
          <>
            <div className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-white">Lock-screen notifications</span>
                <p className="text-xs text-zinc-400">Allow notifications to control playback from the lock screen</p>
              </div>
              <button
                type="button"
                onClick={openNotificationSettings}
                className="press min-h-11 px-3 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex-shrink-0"
              >
                Notification settings
              </button>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-white">Background playback</span>
                <p className="text-xs text-zinc-400">Set battery to Unrestricted if playback stops with the screen off</p>
              </div>
              <button
                type="button"
                onClick={openBattery}
                className="press min-h-11 px-3 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex-shrink-0"
              >
                Battery settings
              </button>
            </div>
          </>
        )}
        <div className="flex items-center justify-between gap-4 py-3">
          <div className="min-w-0">
            <span className="block text-sm font-semibold text-white">Playback log</span>
            <p className="text-xs text-zinc-400">Copy the last {getPlaybackLog().length} playback events (no personal data or URLs)</p>
          </div>
          <button
            type="button"
            onClick={copyPlaybackLog}
            data-testid="copy-playback-log"
            className="press px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex-shrink-0 inline-flex items-center gap-1.5"
          >
            {logCopied ? <Check className="w-3.5 h-3.5 text-brand-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{logCopied ? 'Copied' : 'Copy playback log'}</span>
          </button>
        </div>
        <h3 className="pt-4 text-xs uppercase tracking-wider font-bold text-zinc-500">Video</h3>
        <VideoSettings />
        <div className="py-3" data-testid="settings-languages">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Languages</h3>
            {savingLangs && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" />}
          </div>
          <p className="text-xs text-zinc-400 mt-0.5">Used for autoplay, Daily Mixes, Home shelves, and Speed dial fallbacks.</p>
          <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Languages">
            {LANGUAGE_CHOICES.map((lang) => {
              const active = languages.includes(lang.id);
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => toggleLanguage(lang.id)}
                  aria-pressed={active}
                  data-testid={`settings-lang-${lang.id}`}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    active ? 'bg-brand-500 text-black' : 'bg-white/10 text-zinc-300 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {lang.label}
                </button>
              );
            })}
          </div>
        </div>
        <h3 className="mt-4 text-sm font-semibold text-white">Your favourites</h3>
        <p className="text-xs text-zinc-400">Singers, music directors and eras that shape your Daily Mixes.</p>
        <button type="button" onClick={() => { onClose(); navigate('/welcome?edit=1'); }} data-testid="edit-favourites" className="press mt-2 min-h-11 px-4 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-white">Choose your favourites</button>
        <h3 className="mt-4 text-sm font-semibold text-white">Blocked songs</h3>
        <BlockedSongs />
      </div>
      {error && <p role="alert" className="text-xs text-rose-400 mt-2">{error}</p>}

      <div className="py-4 space-y-3">
        <button type="button" onClick={signOut} className="press w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-white text-sm font-semibold">
          <LogOut className="w-4 h-4" /> Sign out
        </button>

        {!deleting ? (
          <button type="button" onClick={() => setDeleting(true)} className="press w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full text-rose-400 hover:bg-rose-500/10 text-sm font-semibold">
            <Trash2 className="w-4 h-4" /> Delete account
          </button>
        ) : (
          <form onSubmit={destroy} className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 space-y-3">
            <p className="text-sm text-white font-semibold">Delete your account?</p>
            <p className="text-xs text-zinc-300 leading-relaxed">This permanently removes your profile, playlists, liked songs, history and follows. It cannot be undone.</p>
            <div>
              <label htmlFor={pid} className="block text-xs font-semibold text-zinc-300 mb-1">Type your email address to confirm</label>
              <input id={pid} type="email" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={user?.email || ''} value={password} onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl bg-surface-3 border border-white/10 focus:border-rose-400 focus:outline-none px-3 py-2 text-[15px] text-white" />
            </div>
            <label className="flex items-start gap-2 text-xs text-zinc-300">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-rose-500" />
              I understand this is permanent.
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setDeleting(false); setPassword(''); setConfirmed(false); }} className="press flex-1 py-2 rounded-full bg-white/10 text-white text-sm font-semibold">Cancel</button>
              <button type="submit" disabled={!confirmed || !sameText(password, user?.email) || busy} className="press flex-1 py-2 rounded-full bg-rose-500 text-white text-sm font-bold disabled:opacity-40 inline-flex items-center justify-center gap-2">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Delete forever
              </button>
            </div>
          </form>
        )}
      </div>
    </BottomSheet>
  );
};

export default SettingsSheet;
