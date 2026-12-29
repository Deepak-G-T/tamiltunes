import React, { useEffect, useRef, useState } from 'react';
import { classifyDoubleTap, useLongPress } from '../../lib/playerGestures';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import { formatTimestamp } from '../../lib/format';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  ListPlus,
  Share2,
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  ListMusic,
  Heart,
  MoreHorizontal,
  Maximize,
  Settings2,
  Timer,
  FileText,
  RotateCcw,
  RotateCw,
  Lock,
  Unlock,
  Scaling
} from 'lucide-react';
import { useAudio, useQueue } from '../../context/AudioContext';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { PLAYER_STYLE_CHOICES } from '../../lib/taste';
import { loadTaste, saveTaste } from '../../lib/tasteApi';
import VinylStage from './VinylStage';
import CassetteDeck from './CassetteDeck';
import ArtworkStage from './ArtworkStage';
import MoodAtmosphere from './MoodAtmosphere';
import { MOOD_THEMES } from '../../lib/themeMoodEngine';
import BottomSheet from '../common/BottomSheet';
import { SLEEP_OPTIONS, sleepLabel } from '../../lib/sleepTimer';
import ProgressBar from './ProgressBar';
import VolumeSlider from './VolumeSlider';
import VideoSlot from './VideoSlot';
import { enterVideoFullscreen } from '../../lib/videoFullscreen';
import { aspectLabel, seekByDelta } from '../../lib/vlcVideo';
import VideoSettings from './VideoSettings';
import VideoModeToggle from './VideoModeToggle';
import ScreenLockNotice from './ScreenLockNotice';
import NowPlayingTabs, { NowPlayingTabBar } from './NowPlayingTabs';
import MarqueeText from '../common/MarqueeText';
import { useSongActions } from '../common/SongActionsSheet';
import { useSwipe } from '../../lib/swipe';
import { haptic } from '../../lib/haptics';
import { canShare as canShareLink, shareLink } from '../../lib/share';
import { SITE_URL } from '../../config/app';
import { getUpNext } from '../../lib/upNext';

const MUSIC_COVER_FALLBACK = "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 300'%3E%3Cdefs%3E%3ClinearGradient id='bg' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%23202026'/%3E%3Cstop offset='50%25' stop-color='%2318181c'/%3E%3Cstop offset='100%25' stop-color='%2309090b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='300' height='300' rx='16' fill='url(%23bg)'/%3E%3Ccircle cx='150' cy='150' r='60' fill='%23e11d48' opacity='0.22'/%3E%3Cpath d='M135 180V120l50-14v54m-50 0a16 16 0 11-32 0 16 16 0 0132 0zm50-14a16 16 0 11-32 0 16 16 0 0132 0z' stroke='%23fb7185' stroke-width='6' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

const FullScreenPlayer = ({ isOpen, onClose: onCloseProp, onToggleFavorite, isFavorite, onAddToPlaylist }) => {
  const {
    currentSong,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    isBuffering,
    playbackError,
    togglePlay,
    seek,
    setVolume,
    toggleMute,
    nextTrack,
    previousTrack,
    isShuffle,
    toggleShuffle,
    repeatMode,
    toggleRepeat,
    activeEngine,
    canToggleVideo,
    videoBlocked,
    queue,
    queueIndex,
    queueSections,
    playbackRate,
    cyclePlaybackRate,
    videoAspect = 'fit',
    cycleVideoAspect,
    externalPlaybackInfo,
    reopenExternalPlayer,
    playSong,
    addToQueue,
    abLoop,
    canUseAbLoop,
    setLoopA,
    setLoopB,
    clearLoop,
  } = useAudio();

  // The full source name: the playlist or album being played, or the radio and what it started from
  const sourceName = (() => {
    const label = queueSections?.nextFrom?.label || '';
    if (queueSections?.mode === 'context' && label.startsWith('Next from ')) return label.slice('Next from '.length);
    return currentSong?.album ? `Radio · ${currentSong.album}` : 'TamilTunes';
  })();

  const navigate = useNavigate();
  const { showToast, sleepTimer, startSleepTimer, cancelSleepTimer } = useQueue();
  const { reduceEffects, playerStyle, setPlayerStyle, themeMode, setThemeMode, manualMood, setManualMood, themeIntensity, setThemeIntensity, bgAnimation, setBgAnimation, activeMood } = useTheme();
  const { user } = useAuth();
  const [styleOpen, setStyleOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
  );
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVis = () => setPageVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const animateVisuals = isPlaying && pageVisible && !reduceEffects;
  const [sleepOpen, setSleepOpen] = useState(false);
  const [abOpen, setAbOpen] = useState(false);
  const [view, setView] = useState('player'); // 'player' | 'up-next' | 'lyrics' | 'related'
  const songActions = useSongActions();
  const [showVideoSettings, setShowVideoSettings] = useState(false);
  const [videoLocked, setVideoLocked] = useState(false);
  useEffect(() => { if (!isOpen) { setView('player'); setVideoLocked(false); setStyleOpen(false); setThemeOpen(false); setAbOpen(false); } }, [isOpen]);
  const onClose = () => { setSleepOpen(false); setAbOpen(false); setStyleOpen(false); setThemeOpen(false); onCloseProp(); };
  const activeStyle = activeEngine === 'youtube' ? 'classic' : playerStyle;
  const selectPlayerStyle = async (nextId) => {
    setPlayerStyle(nextId);
    setStyleOpen(false);
    if (!user) return;
    try {
      const d = await loadTaste();
      const base = d?.taste || { artists: [], composers: [], eras: [], languages: ['tamil'], skipped: false };
      await saveTaste({
        artists: base.artists || [],
        composers: base.composers || [],
        eras: base.eras || [],
        languages: base.languages || ['tamil'],
        playerStyle: nextId,
        skipped: base.skipped,
      });
    } catch {
      // Local style already saved
    }
  };
  // Songs carry no artist or album ids, so a name opens the search for it (artist and album cards are the first results)
  const meta = normalizeSongMetadata(currentSong);
  const openSearch = (name) => { haptic(10); onClose(); navigate(`/search?q=${encodeURIComponent(name)}`); };
  const artistNames = meta.singersList;
  const squash = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const displayAlbum = meta.movie || meta.album;
  const squashedTitle = squash(meta.title);
  const squashedAlbum = squash(displayAlbum);
  const showAlbumChip =
    Boolean(displayAlbum) &&
    squashedAlbum !== squashedTitle &&
    !squashedTitle.includes(`from ${squashedAlbum}`);
  const titleLen = (meta.title || '').length;
  const titleSizeClass =
    titleLen > 44
      ? (activeStyle === 'classic' ? 'text-base sm:text-lg md:text-2xl' : 'text-base sm:text-lg md:text-2xl lg:text-3xl')
      : titleLen > 26
        ? (activeStyle === 'classic' ? 'text-lg sm:text-xl md:text-2xl' : 'text-lg sm:text-xl md:text-2xl lg:text-3xl')
        : (activeStyle === 'classic' ? 'text-xl sm:text-2xl md:text-3xl' : 'text-xl sm:text-2xl md:text-3xl lg:text-[2.15rem]');

  // Lock body scroll when full screen player is open on mobile
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const [seekFeedback, setSeekFeedback] = useState(null);
  const [swipeFeedback, setSwipeFeedback] = useState(null);
  const lastTapRef = useRef(null);
  const downPtRef = useRef(null);
  const feedbackTimerRef = useRef(null);
  const swipeTimerRef = useRef(null);

  useEffect(() => () => {
    clearTimeout(feedbackTimerRef.current);
    clearTimeout(swipeTimerRef.current);
  }, []);

  const triggerSwipeFeedback = (dir) => {
    clearTimeout(swipeTimerRef.current);
    setSwipeFeedback(dir);
    swipeTimerRef.current = setTimeout(() => setSwipeFeedback(null), 380);
  };

  const handleArtPointerDown = (e) => {
    if (activeEngine === 'youtube') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    downPtRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleArtPointerUp = (e) => {
    if (activeEngine === 'youtube' || !downPtRef.current) return;
    const dx = e.clientX - downPtRef.current.x;
    const dy = e.clientY - downPtRef.current.y;
    downPtRef.current = null;
    // Ignore drags/swipes so they never register as a tap
    if (Math.hypot(dx, dy) > 16) {
      lastTapRef.current = null;
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const now = Date.now();
    const side = classifyDoubleTap({
      lastTap: lastTapRef.current,
      now,
      x: e.clientX,
      y: e.clientY,
      rectLeft: rect.left,
      rectWidth: rect.width,
    });
    if (side) {
      lastTapRef.current = null;
      const deltaSec = side === 'left' ? -10 : 10;
      seek(seekByDelta({ currentTime, duration, deltaSec }));
      haptic(10);
      clearTimeout(feedbackTimerRef.current);
      setSeekFeedback({ side, label: side === 'left' ? '-10s' : '+10s' });
      feedbackTimerRef.current = setTimeout(() => setSeekFeedback(null), 650);
    } else {
      lastTapRef.current = { x: e.clientX, y: e.clientY, time: now };
    }
  };

  // Swipe down (artwork or top bar) closes; swipe left/right on the artwork = next/previous song.
  // Never attached to the sliders or buttons, so they keep working normally.
  const artSwipe = useSwipe({
    onSwipeDown: () => {
      haptic(10);
      onClose();
    },
    onSwipeLeft: () => {
      haptic(10);
      triggerSwipeFeedback('next');
      nextTrack();
    },
    onSwipeRight: () => {
      haptic(10);
      triggerSwipeFeedback('prev');
      previousTrack();
    }
  });
  const nextLongPress = useLongPress({
    onTap: () => {
      haptic(10);
      nextTrack();
    },
    onLongPress: () => {
      haptic(14);
      setView('queue');
    },
  });
  const topSwipe = useSwipe({
    onSwipeDown: () => {
      haptic(10);
      onClose();
    }
  });

  const upNext = getUpNext(queue, queueIndex, { isShuffle, repeatMode });
  const canShare = canShareLink();

  const shareSong = async () => {
    haptic(10);
    await shareLink({
      title: currentSong.title,
      text: `${currentSong.title} – ${currentSong.artist || currentSong.singers || ''}`.trim(),
      url: SITE_URL,
    });
  };

  if (!isOpen || !currentSong) return null;

  const content = (
    <div
      style={{
        zIndex: 99999,
        background: 'linear-gradient(165deg, var(--theme-bg-1) 0%, var(--theme-bg-2) 100%)',
        color: 'var(--theme-text)',
      }}
      data-testid="fs-root"
      data-page-hidden={pageVisible ? undefined : 'true'}
      className="theme-transition no-scrollbar fixed inset-0 flex flex-col justify-between px-4 pb-4 pt-[calc(0.5rem+var(--safe-top))] sm:px-8 sm:pb-8 sm:pt-[calc(2rem+var(--safe-top))] select-none overflow-y-auto overflow-x-hidden slide-up"
    >
      {/* Dynamic theme gradient layer (single source of truth via CSS variables) */}
      <div
        aria-hidden="true"
        data-testid="fs-background"
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 28%, rgb(var(--theme-accent-rgb) / 0.24) 0%, rgb(var(--theme-accent-2-rgb) / 0.14) 45%, transparent 78%)',
        }}
      />

      {/* Single static blurred ambient background layer (rasterized once; disabled when Reduce effects is on) */}
      {!reduceEffects && (
        <div
          aria-hidden="true"
          className="fixed inset-0 opacity-20 blur-2xl scale-105 pointer-events-none"
          style={{
            backgroundImage: `url(${currentSong.image || MUSIC_COVER_FALLBACK})`,
            backgroundPosition: 'center',
            backgroundSize: 'cover',
          }}
        />
      )}
      {/* Mood-based background atmosphere (lightweight SVG/CSS, disabled when Reduce effects or Background animation is off) */}
      <MoodAtmosphere
        mood={activeMood}
        animate={animateVisuals && bgAnimation}
        intensity={themeIntensity}
        visible={bgAnimation && !reduceEffects && activeEngine !== 'youtube'}
      />

      {/* Soft vignette so foreground text & controls stay crisp */}
      <div aria-hidden="true" className="fixed inset-0 bg-gradient-to-t from-black/70 via-black/20 to-black/40 pointer-events-none" />

      {/* Top bar: collapse, "Playing from" (centred, one line), more, queue. Every button is a 44px target. */}
      <div
        className="relative z-20 flex-shrink-0 flex items-center gap-2 pb-1"
        onTouchStart={topSwipe.onTouchStart}
        onTouchEnd={topSwipe.onTouchEnd}
        onTouchCancel={topSwipe.onTouchCancel}
      >
        <button
          onClick={onClose}
          aria-label="Close now playing"
          style={{ backgroundColor: 'var(--theme-glass)', borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
          className="flex-shrink-0 w-12 h-12 inline-flex items-center justify-center rounded-full border transition-all active:scale-90"
        >
          <ChevronDown className="w-7 h-7" />
        </button>

        <div data-testid="fs-source" className="text-center px-1 min-w-0 flex-1">
          <p className="text-[10px] sm:text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--theme-text-muted)' }}>Playing from</p>
          <MarqueeText text={sourceName} className="text-xs sm:text-sm uppercase tracking-widest font-semibold" style={{ color: 'var(--theme-text)' }} />
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={() => songActions.open(currentSong, { onAddToPlaylist, onOpenPlayerStyle: () => setStyleOpen(true), onOpenDynamicTheme: () => setThemeOpen(true) })}
            aria-label="More actions for this song"
            aria-haspopup="menu"
            style={{ backgroundColor: 'var(--theme-glass)', borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
            className="w-11 h-11 inline-flex items-center justify-center rounded-full border transition-all active:scale-90"
          >
            <MoreHorizontal className="w-6 h-6" />
          </button>
          <button
            onClick={() => setView((v) => (v === 'up-next' ? 'player' : 'up-next'))}
            aria-label={view !== 'player' ? 'Show now playing' : 'Open queue'}
            aria-pressed={view === 'up-next'}
            style={
              view === 'up-next'
                ? { backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)', borderColor: 'var(--theme-accent)' }
                : { backgroundColor: 'var(--theme-glass)', borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }
            }
            className="w-11 h-11 inline-flex items-center justify-center rounded-full border transition-all active:scale-90"
          >
            <ListMusic className="w-6 h-6" />
          </button>
        </div>
      </div>

      <NowPlayingTabs
        activeTab={view}
        onSelectTab={setView}
        currentSong={currentSong}
        currentTime={currentTime}
        onSeek={seek}
        onPlaySong={(track) => playSong?.(track, { source: 'related' })}
        onAddToQueue={(track) => addToQueue?.(track)}
      />

      {/* Center Artwork / Vinyl Stage / Cassette Deck & Metadata */}
      <div
        data-testid="fs-stage-layout"
        data-player-style={activeStyle}
        className={`relative z-10 flex-shrink-0 md:flex-1 min-h-0 flex flex-col justify-start md:my-auto md:justify-center w-full py-1 sm:py-2 ${
          activeStyle === 'classic'
            ? 'md:grid md:grid-cols-2 md:gap-10 lg:gap-14 md:items-center md:max-w-5xl md:mx-auto'
            : 'md:grid md:grid-cols-[1fr_1.1fr] md:gap-10 lg:gap-14 md:items-center md:max-w-[90rem] md:mx-auto md:px-6 lg:px-12'
        }`}
      >
        <div className="flex flex-col items-center justify-center max-w-sm sm:max-w-md md:max-w-none mx-auto w-full">
        {/* Video surface (YouTube engine active) or album cover */}
        {activeEngine === 'youtube' && (
          <>
            {/* 16:9 space reserved before the video loads, so nothing jumps */}
            <div className="w-full overflow-hidden rounded-xl mb-2">
              <VideoSlot
                className={`w-full aspect-video shadow-2xl border border-zinc-800/80 transition-transform duration-200 ${
                  videoAspect === 'zoom' ? 'scale-125' : videoAspect === 'fill' ? 'scale-110' : 'scale-100'
                }`}
              />
            </div>
            <div className="w-full flex items-center justify-between gap-1 mb-1.5 sm:mb-3 flex-wrap" data-testid="vlc-video-controls">
              <div className="flex items-center gap-1">
                {!videoLocked && (
                  <>
                    <button
                      type="button"
                      onClick={() => { haptic(8); seek(seekByDelta({ currentTime, duration, deltaSec: -10 })); }}
                      aria-label="Seek back 10 seconds"
                      data-testid="video-seek-back"
                      className="press min-w-11 min-h-11 px-2.5 inline-flex items-center justify-center gap-1 rounded-full text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/10"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" /> 10s
                    </button>
                    <button
                      type="button"
                      onClick={() => { haptic(8); seek(seekByDelta({ currentTime, duration, deltaSec: 10 })); }}
                      aria-label="Seek forward 10 seconds"
                      data-testid="video-seek-forward"
                      className="press min-w-11 min-h-11 px-2.5 inline-flex items-center justify-center gap-1 rounded-full text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/10"
                    >
                      10s <RotateCw className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { haptic(8); cycleVideoAspect?.(); }}
                      aria-label={`Aspect ratio: ${aspectLabel(videoAspect)}`}
                      data-testid="video-aspect"
                      className="press min-h-11 px-2.5 inline-flex items-center justify-center gap-1 rounded-full text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/10"
                    >
                      <Scaling className="w-4 h-4" aria-hidden="true" /> {aspectLabel(videoAspect)}
                    </button>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => { haptic(10); setVideoLocked((v) => !v); }}
                  aria-label={videoLocked ? 'Unlock video controls' : 'Lock video controls'}
                  aria-pressed={videoLocked}
                  data-testid="video-lock"
                  style={videoLocked ? { backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' } : { color: 'var(--theme-text-muted)' }}
                  className="press min-w-11 min-h-11 px-2.5 inline-flex items-center justify-center gap-1 rounded-full text-xs font-semibold transition-colors hover:bg-white/10"
                >
                  {videoLocked ? <Unlock className="w-4 h-4" aria-hidden="true" /> : <Lock className="w-4 h-4" aria-hidden="true" />}
                </button>
                {!videoLocked && (
                  <button type="button" onClick={() => enterVideoFullscreen()} aria-label="Full screen video" data-testid="video-fullscreen"
                    className="press inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/10">
                    <Maximize className="w-4 h-4" aria-hidden="true" /> Full screen
                  </button>
                )}
              </div>
            </div>
          </>
        )}
        {activeEngine !== 'youtube' && (
          <div
            data-testid="fs-artwork-gesture-zone"
            onPointerDown={handleArtPointerDown}
            onPointerUp={handleArtPointerUp}
            onPointerCancel={() => { downPtRef.current = null; }}
            className={`relative flex items-center justify-center transition-transform ${
              !reduceEffects && swipeFeedback === 'next'
                ? '-translate-x-2 duration-150'
                : !reduceEffects && swipeFeedback === 'prev'
                  ? 'translate-x-2 duration-150'
                  : 'translate-x-0 duration-200'
            }`}
          >
            {activeStyle === 'artwork' && (
              <ArtworkStage
                song={currentSong}
                fallbackImage={MUSIC_COVER_FALLBACK}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                animateVisuals={animateVisuals}
                reduceEffects={reduceEffects}
                artSwipe={artSwipe}
              />
            )}
            {activeStyle === 'vinyl' && (
              <VinylStage
                song={currentSong}
                fallbackImage={MUSIC_COVER_FALLBACK}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                animateVisuals={animateVisuals}
                reduceEffects={reduceEffects}
                currentTime={currentTime}
                duration={duration}
                artSwipe={artSwipe}
              />
            )}
            {activeStyle === 'cassette' && (
              <CassetteDeck
                song={currentSong}
                fallbackImage={MUSIC_COVER_FALLBACK}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                animateVisuals={animateVisuals}
                reduceEffects={reduceEffects}
                currentTime={currentTime}
                duration={duration}
                artSwipe={artSwipe}
              />
            )}
            {seekFeedback && (
              <div
                data-testid="seek-gesture-feedback"
                role="status"
                aria-live="polite"
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-30 px-3 py-1.5 rounded-full bg-black/75 border border-white/20 text-white text-xs font-bold shadow-xl backdrop-blur-sm ${
                  seekFeedback.side === 'left' ? 'left-3' : 'right-3'
                }`}
              >
                {seekFeedback.label}
              </div>
            )}
            {swipeFeedback && (
              <div
                data-testid="swipe-gesture-feedback"
                aria-hidden="true"
                className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-black/75 border border-white/15 text-white text-[11px] font-semibold shadow-lg"
              >
                {swipeFeedback === 'next' ? 'Next track' : 'Previous track'}
              </div>
            )}
          </div>
        )}
        {activeEngine !== 'youtube' && activeStyle === 'classic' && (
        <div
          key={currentSong.id}
          className="relative flex-shrink-0 w-[min(62vw,20rem,28svh)] h-[min(62vw,20rem,28svh)] md:w-[min(36vw,22rem,52svh)] md:h-[min(36vw,22rem,52svh)] lg:w-[min(38vw,25rem,58svh)] lg:h-[min(38vw,25rem,58svh)] mb-3 md:mb-5 art-in"
          data-testid="fs-artwork"
          style={{ touchAction: 'none' }}
          onTouchStart={artSwipe.onTouchStart}
          onTouchEnd={artSwipe.onTouchEnd}
          onTouchCancel={artSwipe.onTouchCancel}
        >
          <div
            aria-hidden="true"
            className="cover-glow absolute -inset-10 pointer-events-none"
            style={{
              background: 'radial-gradient(circle, rgb(var(--theme-accent-rgb) / 0.48) 0%, rgb(var(--theme-accent-2-rgb) / 0.16) 45%, transparent 72%)',
            }}
          />
          {animateVisuals && (
            <div
              aria-hidden="true"
              className="cover-ripple absolute -inset-2 rounded-xl border pointer-events-none"
              style={{ borderColor: 'rgb(var(--theme-accent-rgb) / 0.45)' }}
            />
          )}
          <div
            aria-hidden="true"
            className={`absolute -inset-1.5 rounded-xl pointer-events-none transition-opacity duration-500 ${animateVisuals ? 'opacity-90' : 'opacity-0'}`}
            style={{ background: 'radial-gradient(circle, rgb(var(--theme-accent-rgb) / 0.55) 0%, transparent 72%)' }}
          />
          <div
            aria-hidden="true"
            data-testid="vinyl"
            className={`vinyl absolute top-1/2 -translate-y-1/2 right-[-12%] w-[90%] h-[90%] rounded-full shadow-[0_12px_32px_rgba(0,0,0,0.6)] ${animateVisuals ? 'vinyl-spin' : ''}`}
          />
          <div data-testid="fs-cover" data-playing={isPlaying ? 'true' : 'false'} className={`relative w-full h-full rounded-lg overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.7)] group bg-surface-3 transition-transform duration-500 ease-out ${isPlaying ? 'scale-100' : 'scale-[0.94]'}`}>
          <img
            src={currentSong.image || MUSIC_COVER_FALLBACK}
            alt={currentSong.title}
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = MUSIC_COVER_FALLBACK;
            }}
            className="w-full h-full object-cover"
          />
          {isBuffering && (
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center">
              <div className="w-10 h-10 border-4 border-t-transparent rounded-full animate-spin" style={{ borderColor: 'var(--theme-accent)', borderTopColor: 'transparent' }} />
            </div>
          )}
          </div>
        </div>
        )}

        {(canToggleVideo || videoBlocked) && (
          <div className="flex items-center gap-2 mb-2 sm:mb-4">
            <VideoModeToggle />
            <button type="button" onClick={() => setShowVideoSettings((v) => !v)} aria-expanded={showVideoSettings} aria-label="Video settings" data-testid="video-settings-button"
              className="press min-h-11 inline-flex items-center justify-center gap-1.5 px-3 rounded-full text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/10">
              <Settings2 className="w-4 h-4" aria-hidden="true" /> Video settings
            </button>
          </div>
        )}
        {showVideoSettings && (canToggleVideo || videoBlocked) && (
          <div className="w-full mb-2 sm:mb-4 rounded-xl bg-black/40 border border-white/10 px-4"><VideoSettings /></div>
        )}
        {externalPlaybackInfo && (
          <div
            className="w-full mb-2 sm:mb-4 rounded-xl bg-white/[0.06] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3"
            data-testid="external-playback-banner"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                Opened in {externalPlaybackInfo.playerLabel || 'External Player'}
              </p>
              <p className="text-[11px] text-zinc-400 truncate">
                Queue stays synced here — tap Next or Previous anytime
              </p>
            </div>
            <button
              type="button"
              onClick={() => reopenExternalPlayer?.()}
              style={{ backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' }}
              className="press min-h-11 px-3.5 rounded-full text-xs font-semibold flex-shrink-0"
            >
              Open
            </button>
          </div>
        )}
        <ScreenLockNotice song={currentSong} engine={activeEngine} className="mb-2 sm:mb-4 px-1" />
        </div>

        <div
          className={`flex flex-col justify-center mx-auto w-full ${
            activeStyle === 'classic'
              ? 'max-w-sm sm:max-w-md md:max-w-lg md:bg-black/25 md:backdrop-blur-md md:rounded-3xl md:p-7 md:border md:border-white/10'
              : 'max-w-md md:max-w-none md:px-2'
          }`}
        >
        {/* Title, artists (tap = search for them), album chip, favourite */}
        <div className="w-full flex items-start justify-between gap-3 mb-3 px-1">
          <div className="min-w-0 flex-1">
            <h2
              style={{ color: 'var(--theme-text)' }}
              className={`font-extrabold tracking-tight leading-tight ${titleSizeClass}`}
            >
              <MarqueeText
                text={meta.title}
                align="left"
                className={`font-extrabold tracking-tight leading-tight ${titleSizeClass}`}
              />
            </h2>
            <p
              data-testid="fs-artists"
              style={{ color: 'var(--theme-text-muted)' }}
              className={`font-medium mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 ${
                activeStyle === 'classic' ? 'text-sm' : 'text-sm md:text-base'
              }`}
            >
              {artistNames.map((name, i) => (
                <React.Fragment key={`${name}-${i}`}>
                  <button type="button" onClick={() => openSearch(name)} aria-label={`Search for ${name}`}
                    className="inline-flex items-center py-0.5 leading-snug hover:text-white hover:underline underline-offset-2 text-left max-w-full truncate">{name}</button>
                  {i < artistNames.length - 1 && <span aria-hidden="true">,</span>}
                </React.Fragment>
              ))}
            </p>
            {showAlbumChip && (
              <button type="button" onClick={() => openSearch(displayAlbum)} aria-label={`Open ${displayAlbum}`} data-testid="fs-album-chip"
                style={{ backgroundColor: 'rgb(var(--theme-accent-rgb) / 0.16)', color: 'var(--theme-accent)', borderColor: 'var(--theme-border)' }}
                className="inline-flex max-w-full mt-2 px-2.5 py-1 rounded-full border text-xs font-semibold hover:opacity-90 transition-opacity">
                <span className="truncate">{displayAlbum}</span>
              </button>
            )}
          </div>
          {onToggleFavorite && (
            <button
              onClick={() => {
                haptic(12);
                onToggleFavorite(currentSong);
                showToast(isFavorite ? 'Removed from your favourites.' : 'Added to your favourites.');
              }}
              aria-label={isFavorite ? 'Remove from favourites' : 'Add to favourites'}
              aria-pressed={!!isFavorite}
              data-testid="fs-heart"
              className="w-12 h-12 flex-shrink-0 inline-flex items-center justify-center rounded-full hover:bg-white/10 active:scale-90 transition-transform"
            >
              <Heart
                key={isFavorite ? 'on' : 'off'}
                style={
                  isFavorite
                    ? { color: 'var(--theme-accent)', fill: 'var(--theme-accent)', filter: 'drop-shadow(0 0 8px rgb(var(--theme-accent-rgb) / 0.55))' }
                    : { color: 'var(--theme-text-muted)' }
                }
                className={`w-8 h-8 transition-colors ${isFavorite ? 'heart-pop' : 'hover:opacity-100'}`}
              />
            </button>
          )}
        </div>

        {/* Playback error (the stream/licence provider text that used to be here was removed) */}
        {playbackError && (
          <div className="w-full mb-3 px-1" role="status">
            <p
              style={{
                backgroundColor: 'var(--theme-glass)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-accent)',
              }}
              className="text-xs border rounded-lg px-3 py-2"
            >
              {playbackError}
            </p>
          </div>
        )}
      {/* Bottom Controls */}
      <div data-testid="fs-bottom" className="relative z-10 w-full pb-[max(0.5rem,var(--safe-bottom))]">
        {/* Decorative play/pause visualizer bars attached directly above the progress bar
            (CSS-driven at <=30fps, not an audio spectrum analyzer; frozen when paused, stopped when hidden or Reduce effects is on). */}
        {!reduceEffects ? (
          <div aria-hidden="true" data-testid="fs-visualizer" className="flex items-end justify-between gap-1 h-4 px-14 -mb-1.5">
            {[0, 0.14, 0.28, 0.08, 0.22, 0.36, 0.12, 0.26, 0.04, 0.18, 0.32, 0.1, 0.24, 0.38, 0.16, 0.3, 0.06, 0.2].map((delay, idx) => (
              <span
                key={idx}
                className={`flex-1 max-w-1.5 h-full rounded-t-full transition-transform duration-300 ${
                  animateVisuals ? 'wave-bar' : 'scale-y-[0.22]'
                }`}
                style={{
                  background: animateVisuals
                    ? 'linear-gradient(to top, var(--theme-accent), var(--theme-accent-2))'
                    : 'rgb(var(--theme-accent-rgb) / 0.28)',
                  ...(animateVisuals ? { animationDelay: `${delay}s` } : {}),
                }}
              />
            ))}
          </div>
        ) : (
          <div aria-hidden="true" data-testid="fs-visualizer" className="flex items-center justify-center h-1.5 -mb-0.5">
            <span
              className="w-24 h-1 rounded-full"
              style={{ background: isPlaying ? 'var(--theme-accent)' : 'var(--theme-border)' }}
            />
          </div>
        )}

        {/* Scrubber */}
        <div className="mb-2">
          <ProgressBar
            currentTime={currentTime}
            duration={duration}
            onSeek={seek}
            isBuffering={isBuffering}
          />
        </div>

        {/* Transport controls */}
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            onClick={toggleShuffle}
            aria-label={`Shuffle ${isShuffle ? 'On' : 'Off'}`}
            aria-pressed={isShuffle}
            style={{ color: isShuffle ? 'var(--theme-accent)' : 'var(--theme-text-muted)' }}
            className="relative w-11 h-11 inline-flex items-center justify-center rounded-full transition-colors active:scale-90"
          >
            <Shuffle className="w-5 h-5" aria-hidden="true" />
            {isShuffle && <span aria-hidden="true" data-testid="shuffle-dot" style={{ backgroundColor: 'var(--theme-accent)' }} className="absolute bottom-1 w-1 h-1 rounded-full" />}
          </button>

          <button
            type="button"
            onClick={() => {
              haptic(10);
              previousTrack();
            }}
            aria-label="Previous track"
            style={{ color: 'var(--theme-text)' }}
            className="w-12 h-12 inline-flex items-center justify-center rounded-full active:scale-90 transition-all opacity-90 hover:opacity-100"
          >
            <SkipBack className="w-7 h-7" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              haptic(12);
              togglePlay();
            }}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            data-testid="fs-play"
            style={{
              backgroundColor: 'var(--theme-accent)',
              color: 'var(--theme-on-accent)',
              boxShadow: '0 10px 28px rgb(var(--theme-accent-rgb) / 0.38)',
            }}
            className="w-16 h-16 flex-shrink-0 rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-all"
          >
            {isPlaying ? <Pause className="w-7 h-7" aria-hidden="true" /> : <Play className="w-7 h-7 ml-1" aria-hidden="true" />}
          </button>

          <button
            type="button"
            onPointerDown={nextLongPress.onPointerDown}
            onPointerMove={nextLongPress.onPointerMove}
            onPointerUp={nextLongPress.onPointerUp}
            onPointerCancel={nextLongPress.onPointerCancel}
            onPointerLeave={nextLongPress.onPointerLeave}
            onContextMenu={nextLongPress.onContextMenu}
            onClick={() => nextLongPress.consumeClick()}
            aria-label="Next track"
            title="Next track (hold for queue)"
            style={{ color: 'var(--theme-text)' }}
            className="relative w-12 h-12 inline-flex items-center justify-center rounded-full active:scale-90 transition-all opacity-90 hover:opacity-100 select-none"
          >
            <SkipForward className="w-7 h-7" aria-hidden="true" />
            <span
              aria-hidden="true"
              data-testid="next-hold-hint"
              style={{ backgroundColor: 'var(--theme-text-muted)' }}
              className="absolute bottom-1 w-3 h-0.5 rounded-full opacity-45"
            />
          </button>

          <button
            type="button"
            onClick={toggleRepeat}
            aria-label={`Repeat: ${repeatMode}`}
            aria-pressed={repeatMode !== 'off'}
            style={{ color: repeatMode !== 'off' ? 'var(--theme-accent)' : 'var(--theme-text-muted)' }}
            className="relative w-11 h-11 inline-flex items-center justify-center rounded-full transition-colors active:scale-90"
          >
            {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" aria-hidden="true" /> : <Repeat className="w-5 h-5" aria-hidden="true" />}
            {repeatMode !== 'off' && <span aria-hidden="true" data-testid="repeat-dot" style={{ backgroundColor: 'var(--theme-accent)' }} className="absolute bottom-1 w-1 h-1 rounded-full" />}
          </button>
        </div>

        {/* Quick actions */}
        {(
          <div className="flex items-center justify-center gap-2.5 sm:gap-8 mb-2 flex-wrap" style={{ color: 'var(--theme-text-muted)' }}>
            {onAddToPlaylist && (
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  onClose(); // the playlist dialog sits below this full-screen layer
                  onAddToPlaylist(currentSong);
                }}
                aria-label="Add to playlist"
                className="min-w-11 min-h-11 px-2 rounded-full flex flex-col items-center justify-center gap-1 text-[11px] hover:text-white hover:bg-white/10 active:scale-90 transition-transform"
              >
                <ListPlus className="w-6 h-6" />
                <span className="[@media(max-height:900px)]:hidden">Playlist</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { haptic(10); setSleepOpen(true); }}
              aria-label={sleepTimer ? `Sleep timer: ${sleepLabel(sleepTimer)}` : 'Sleep timer'}
              data-testid="open-sleep"
              style={sleepTimer ? { color: 'var(--theme-accent)' } : undefined}
              className="min-w-11 min-h-11 px-2 rounded-full flex flex-col items-center justify-center gap-1 text-[11px] hover:bg-white/10 active:scale-90 transition-transform"
            >
              <Timer className="w-6 h-6" />
              <span className="[@media(max-height:900px)]:hidden">{sleepTimer ? sleepLabel(sleepTimer) : 'Sleep'}</span>
            </button>
            <button
              type="button"
              onClick={() => { haptic(10); setView('lyrics'); }}
              aria-label="Lyrics"
              data-testid="open-lyrics"
              className="min-w-11 min-h-11 px-2 rounded-full flex flex-col items-center justify-center gap-1 text-[11px] hover:text-white hover:bg-white/10 active:scale-90 transition-transform"
            >
              <FileText className="w-6 h-6" />
              <span className="[@media(max-height:900px)]:hidden">Lyrics</span>
            </button>
            {canShare && (
              <button
                type="button"
                onClick={shareSong}
                aria-label="Share song"
                className="min-w-11 min-h-11 px-2 rounded-full flex flex-col items-center justify-center gap-1 text-[11px] hover:text-white hover:bg-white/10 active:scale-90 transition-transform"
              >
                <Share2 className="w-6 h-6" />
                <span className="[@media(max-height:900px)]:hidden">Share</span>
              </button>
            )}
            {cyclePlaybackRate && (
              <button
                type="button"
                onClick={() => {
                  haptic(8);
                  cyclePlaybackRate();
                }}
                aria-label={`Playback speed ${playbackRate || 1}x`}
                data-testid="playback-speed"
                style={(playbackRate || 1) !== 1 ? { color: 'var(--theme-accent)' } : undefined}
                className="min-w-11 min-h-11 px-2 rounded-full flex flex-col items-center justify-center gap-1 text-[11px] font-bold hover:bg-white/10 active:scale-90 transition-transform"
              >
                <span className="text-sm tabular-nums leading-none">{playbackRate || 1}x</span>
                <span className="[@media(max-height:900px)]:hidden font-normal">Speed</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { haptic(10); setAbOpen(true); }}
              aria-label={abLoop?.active ? 'A-B Loop active' : 'A-B Loop'}
              data-testid="open-ab-loop"
              style={abLoop?.active || abLoop?.a !== null ? { color: 'var(--theme-accent)' } : undefined}
              className="min-w-11 min-h-11 px-2 rounded-full flex flex-col items-center justify-center gap-1 text-[11px] font-bold hover:bg-white/10 active:scale-90 transition-transform"
            >
              <span className="text-xs tabular-nums leading-none">{abLoop?.active ? 'A↔B' : 'A–B'}</span>
              <span className="[@media(max-height:900px)]:hidden font-normal">Loop</span>
            </button>
          </div>
        )}

        {/* Up next */}
        {upNext && (
          <button
            onClick={() => {
              haptic(10);
              setView('up-next');
            }}
            aria-label={`Up next: ${upNext.title}. Open the queue`}
            data-testid="up-next"
            style={{ backgroundColor: 'var(--theme-glass)', borderColor: 'var(--theme-border)' }}
            className="w-full flex items-center gap-3 p-1.5 mb-2 rounded-lg border hover:opacity-95 active:scale-[0.98] transition text-left [@media(max-height:700px)]:hidden"
          >
            <img
              src={upNext.image || MUSIC_COVER_FALLBACK}
              alt=""
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = MUSIC_COVER_FALLBACK;
              }}
              className="w-10 h-10 rounded object-cover flex-shrink-0 bg-surface-3"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] uppercase tracking-wider font-bold" style={{ color: 'var(--theme-accent-2)' }}>Up next</span>
              <span className="block text-sm font-semibold truncate" style={{ color: 'var(--theme-text)' }}>{upNext.title}</span>
              <span className="block text-xs truncate" style={{ color: 'var(--theme-text-muted)' }}>{upNext.artist || upNext.singers}</span>
              {upNext.why && <span data-testid="up-next-why" className="inline-block mt-0.5 px-1.5 py-px rounded-full bg-white/10 text-[10px] font-semibold" style={{ color: 'var(--theme-text-muted)' }}>{upNext.why}</span>}
            </span>
            <ListMusic className="w-5 h-5 flex-shrink-0" style={{ color: 'var(--theme-text-muted)' }} aria-hidden="true" />
          </button>
        )}

        {/* Unified Up Next / Lyrics / Related Tabs */}
        <div className="mb-0.5">
          <NowPlayingTabBar activeTab={view} onSelectTab={setView} />
        </div>

        {/* Volume */}
        <div className="flex justify-center pb-0.5">
          <VolumeSlider
            volume={volume}
            isMuted={isMuted}
            onVolumeChange={setVolume}
            onToggleMute={toggleMute}
            trackClassName="w-44 sm:w-48"
          />
        </div>
      </div>
      </div>
      </div>
    </div>
  );

  const portalContent = (
    <>
      {content}
      <BottomSheet open={sleepOpen} onClose={() => setSleepOpen(false)} title="Sleep timer" testId="sleep-sheet">
        <ul role="list" className="py-1">
          {SLEEP_OPTIONS.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => { startSleepTimer(o.id); setSleepOpen(false); showToast(`Sleep timer: ${o.label}.`); }}
                aria-pressed={sleepTimer?.id === o.id}
                style={{ color: sleepTimer?.id === o.id ? 'var(--theme-accent)' : 'var(--theme-text)' }}
                className={`w-full min-h-11 px-3 text-left text-sm rounded-lg hover:bg-white/10 ${sleepTimer?.id === o.id ? 'font-semibold' : ''}`}>{o.label}</button>
            </li>
          ))}
          {sleepTimer && (
            <li><button type="button" onClick={() => { cancelSleepTimer(); setSleepOpen(false); showToast('Sleep timer is off.'); }} className="w-full min-h-11 px-3 text-left text-sm rounded-lg hover:bg-white/10 text-zinc-300">Turn off the timer</button></li>
          )}
        </ul>
      </BottomSheet>
      <BottomSheet open={abOpen} onClose={() => setAbOpen(false)} title="A–B Loop" subtitle="Repeat a section of the song" testId="ab-loop-sheet">
        <div className="py-2 space-y-3">
          {!canUseAbLoop ? (
            <p data-testid="ab-loop-unsupported" className="text-xs text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl px-3 py-2.5">
              A–B loop is only available during Song (audio) playback. Official YouTube playback does not support custom section looping.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-zinc-300 bg-white/5 rounded-xl px-3 py-2">
                <span>Point A: <strong className="text-white tabular-nums">{typeof abLoop?.a === 'number' ? formatTimestamp(abLoop.a) : '--:--'}</strong></span>
                <span>Point B: <strong className="text-white tabular-nums">{typeof abLoop?.b === 'number' ? formatTimestamp(abLoop.b) : '--:--'}</strong></span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${abLoop?.active ? 'bg-[#e11d48] text-white' : 'bg-white/10 text-zinc-400'}`}>
                  {abLoop?.active ? 'Active' : 'Off'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => { haptic(8); setLoopA?.(); }}
                  data-testid="ab-set-a"
                  className="min-h-11 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                >
                  Set A
                </button>
                <button
                  type="button"
                  onClick={() => { haptic(8); setLoopB?.(); }}
                  data-testid="ab-set-b"
                  className="min-h-11 rounded-xl bg-[#e11d48] hover:opacity-90 text-xs font-semibold text-white"
                >
                  Set B
                </button>
                <button
                  type="button"
                  onClick={() => { haptic(8); clearLoop?.(); }}
                  data-testid="ab-clear"
                  className="min-h-11 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-zinc-200"
                >
                  Clear
                </button>
              </div>
            </>
          )}
        </div>
      </BottomSheet>
      <BottomSheet open={themeOpen} onClose={() => setThemeOpen(false)} title="Dynamic theme" subtitle="Adapt colors and mood atmosphere" testId="dynamic-theme-sheet">
        <div className="py-2 space-y-4">
          <div className="flex items-center gap-2" role="group" aria-label="Dynamic theme mode">
            {[
              { id: 'auto', label: 'Auto (Art + Mood)' },
              { id: 'artwork', label: 'Artwork Only' },
              { id: 'manual', label: 'Manual Mood' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setThemeMode(m.id)}
                aria-pressed={themeMode === m.id}
                data-testid={`sheet-theme-mode-${m.id}`}
                style={themeMode === m.id ? { backgroundColor: 'var(--theme-accent)', color: 'var(--theme-on-accent)' } : { color: 'var(--theme-text)' }}
                className={`flex-1 min-h-11 px-2.5 rounded-xl text-xs font-semibold transition-colors ${
                  themeMode === m.id ? '' : 'bg-white/10 hover:bg-white/15'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Mood themes">
            {MOOD_THEMES.map((m) => {
              const selected = themeMode === 'manual' && manualMood === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setManualMood(m.id)}
                  aria-pressed={selected}
                  data-testid={`sheet-mood-${m.id}`}
                  style={
                    selected
                      ? { backgroundColor: 'rgb(var(--theme-accent-rgb) / 0.2)', borderColor: 'var(--theme-accent)', color: 'var(--theme-text)' }
                      : { color: 'var(--theme-text)' }
                  }
                  className="min-h-11 px-3 py-2 text-left rounded-xl border border-white/10 hover:bg-white/10 transition-colors"
                >
                  <span className="block text-xs font-semibold">{m.label}</span>
                  <span className="block text-[10px]" style={{ color: 'var(--theme-text-muted)' }}>{m.hint}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="sheet-theme-intensity" className="text-xs font-semibold" style={{ color: 'var(--theme-text)' }}>
              Intensity ({Math.round(themeIntensity * 100)}%)
            </label>
            <input
              id="sheet-theme-intensity"
              type="range"
              min="0.4"
              max="1"
              step="0.05"
              value={themeIntensity}
              onChange={(e) => setThemeIntensity(parseFloat(e.target.value))}
              className="w-40"
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs font-semibold" style={{ color: 'var(--theme-text)' }}>Background animation</span>
            <button
              type="button"
              role="switch"
              aria-checked={bgAnimation}
              onClick={() => setBgAnimation(!bgAnimation)}
              style={bgAnimation ? { backgroundColor: 'var(--theme-accent)' } : undefined}
              className={`relative w-12 h-7 rounded-full transition-colors ${bgAnimation ? '' : 'bg-zinc-600'}`}
            >
              <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${bgAnimation ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>
      </BottomSheet>
      <BottomSheet open={styleOpen} onClose={() => setStyleOpen(false)} title="Player style" subtitle="Choose how Now Playing looks" testId="player-style-sheet">
        <ul role="list" className="py-1 space-y-1">
          {PLAYER_STYLE_CHOICES.map((opt) => (
            <li key={opt.id}>
              <button
                type="button"
                onClick={() => selectPlayerStyle(opt.id)}
                aria-pressed={playerStyle === opt.id}
                data-testid={`sheet-style-${opt.id}`}
                style={
                  playerStyle === opt.id
                    ? { backgroundColor: 'rgb(var(--theme-accent-rgb) / 0.18)', borderColor: 'var(--theme-accent)', color: 'var(--theme-text)' }
                    : { color: 'var(--theme-text)' }
                }
                className={`w-full min-h-11 px-3 py-2 text-left rounded-xl border border-transparent hover:bg-white/10 transition-colors ${
                  playerStyle === opt.id ? 'font-semibold' : ''
                }`}
              >
                <span className="block text-sm">{opt.label}</span>
                <span className="block text-xs" style={{ color: 'var(--theme-text-muted)' }}>{opt.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </>
  );

  return typeof document !== 'undefined' ? createPortal(portalContent, document.body) : portalContent;
};

export default FullScreenPlayer;
