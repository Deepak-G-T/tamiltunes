import React, { useState, useEffect, useMemo, useRef } from 'react';
import { RefreshCw, ListMusic } from 'lucide-react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import SongCard from '../components/cards/SongCard';
import AlbumCard from '../components/cards/AlbumCard';
import ArtistCard from '../components/cards/ArtistCard';
import RadioMixCard from '../components/cards/RadioMixCard';
import SpeedDial from '../components/home/SpeedDial';
import WrappedBanner from '../components/home/WrappedBanner';
import Shelf from '../components/common/Shelf';
import FeaturedHero from '../components/cards/FeaturedHero';
import MovieSoundtracksSection from '../components/home/MovieSoundtracksSection';
import MoodDiscoverySection from '../components/home/MoodDiscoverySection';
import DecadeCollectionsSection from '../components/home/DecadeCollectionsSection';
import HomeFooter from '../components/home/HomeFooter';
import { useAuth } from '../context/AuthContext';
import { useAudio } from '../context/AudioContext';
import { useSpeedDial } from '../hooks/useSpeedDial';
import { useStartRadio } from '../hooks/useStartRadio';
import { useHomeFeed } from '../hooks/useHomeFeed';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import { topGuestArtists } from '../lib/guestPlays';
import { selectFeaturedSlides } from '../lib/featuredSelection';
import VideoThumbCard from '../components/cards/VideoThumbCard';
import { ErrorState } from '../components/common/StateViews';
import api from '../services/api';

const CATEGORIES = [
  { id: 'all', label: 'All Tamil Music' },
  { id: 'trending', label: 'Trending' },
  { id: 'new', label: 'New Releases' },
  { id: 'melodies', label: 'Melodies' },
  { id: 'gana', label: 'Film Gaana' },
  { id: '90s', label: '90s Hits' },
  { id: '2000s', label: '2000s Hits' },
  { id: 'love', label: 'Love Songs' },
  { id: 'folk', label: 'Folk & Kuthu' },
  { id: 'instrumental', label: 'Instrumental' },
  { id: 'videos', label: 'Videos' }
];

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

const formatUpdatedLabel = (iso) => {
  if (!iso) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  if (diffMin < 1) return 'Updated just now';
  if (diffMin < 60) return `Updated ${diffMin}m ago`;
  return `Updated ${Math.floor(diffMin / 60)}h ago`;
};

const homeCacheKey = (uid) => `tamiltunes_home_cache_${uid || 'guest'}`;
const HOME_SCROLL_KEY = 'tamiltunes_home_scroll';

const EMPTY_HOME_DATA = {
  trending: [],
  albums: [],
  artists: [],
  nineties: [],
  twoThousands: [],
  melodies: [],
  gana: [],
  folk: []
};

const readCachedHomeData = (uid) => {
  try {
    const raw = localStorage.getItem(homeCacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.trending)) {
      return { ...EMPTY_HOME_DATA, ...parsed };
    }
  } catch { /* ignore */ }
  return null;
};

const Home = () => {
  const { onOpenAddToPlaylist } = useOutletContext();
  const { isAuthenticated, user } = useAuth();
  const { playSong } = useAudio();
  const navigate = useNavigate();
  const startRadio = useStartRadio();
  const firstName = (user?.name || '').trim().split(/\s+/)[0];

  const userScope = user?.id || 'guest';
  const [activeTab, setActiveTab] = useState('all');
  const [homeData, setHomeData] = useState(() => readCachedHomeData(userScope) || EMPTY_HOME_DATA);
  const [loading, setLoading] = useState(() => !readCachedHomeData(userScope));
  const [favoritesMap, setFavoritesMap] = useState({});

  useEffect(() => {
    let isMounted = true;
    const cached = readCachedHomeData(userScope);
    if (cached) {
      setHomeData(cached);
      setLoading(false);
    } else {
      setHomeData(EMPTY_HOME_DATA);
      setLoading(true);
    }

    api.get('/music/home')
      .then(({ data }) => {
        if (isMounted && data.success) {
          setHomeData(data.data);
          try {
            localStorage.setItem(homeCacheKey(userScope), JSON.stringify(data.data));
          } catch { /* ignore storage quota */ }
        }
      })
      .catch((err) => {
        console.warn('Could not fetch /music/home, using cached curated catalog:', err);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    if (isAuthenticated) {
      api.get('/favorites/ids')
        .then(({ data }) => {
          if (isMounted && data.success && Array.isArray(data.ids)) {
            const map = {};
            data.ids.forEach((id) => {
              map[id] = true;
            });
            setFavoritesMap(map);
          }
        })
        .catch((err) => {
          if (err.response?.status !== 401) {
            console.warn('Failed to load favorite IDs:', err);
          }
        });
    }

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, userScope]);

  const fillPool = useMemo(() => {
    const seen = new Set();
    return ['trending', 'melodies', 'gana', 'nineties', 'twoThousands', 'folk']
      .flatMap((k) => homeData[k] || [])
      .filter((s) => s?.id && s.streamUrl && !seen.has(s.id) && seen.add(s.id));
  }, [homeData]);
  const speedDial = useSpeedDial({ trending: fillPool });

  const speedReady = !loading && speedDial.status !== 'loading';
  const guestArtists = useMemo(() => (isAuthenticated ? [] : topGuestArtists(window.localStorage)), [isAuthenticated]);
  const feed = useHomeFeed({ tab: activeTab, ready: speedReady, excludeIds: activeTab === 'all' ? speedDial.items.map((i) => i.id) : [], artists: guestArtists, userId: userScope });
  const pageRef = useRef(null);
  const { pull, armed } = usePullToRefresh(pageRef, feed.refresh, { enabled: feed.status !== 'loading' && !feed.refreshing });

  // Preserve & restore scroll position when returning to Home
  useEffect(() => {
    const main = pageRef.current?.closest('main');
    if (!main) return undefined;
    try {
      const saved = Number(sessionStorage.getItem(HOME_SCROLL_KEY) || 0);
      if (saved > 0) main.scrollTop = saved;
    } catch { /* ignore */ }
    const onScroll = () => {
      try { sessionStorage.setItem(HOME_SCROLL_KEY, String(main.scrollTop)); } catch { /* ignore */ }
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => main.removeEventListener('scroll', onScroll);
  }, []);

  const toggleFavorite = async (song) => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    const isFav = !!favoritesMap[song.id];
    try {
      if (isFav) {
        await api.delete(`/favorites/${song.id}`);
        setFavoritesMap((prev) => ({ ...prev, [song.id]: false }));
      } else {
        await api.post('/favorites', {
          songId: song.id,
          title: song.title,
          artist: song.artist || song.singers,
          album: song.album,
          image: song.image,
          duration: song.duration,
          streamUrl: song.streamUrl
        });
        setFavoritesMap((prev) => ({ ...prev, [song.id]: true }));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const playSection = (songs, shuffled = false) => {
    if (!songs?.length) return;
    const list = shuffled ? [...songs].sort(() => Math.random() - 0.5) : songs;
    playSong(list[0], list);
  };

  const songCard = (song, list) => (
    <SongCard
      key={song.id}
      song={song}
      playlist={list}
      onAddToPlaylist={onOpenAddToPlaylist}
      onToggleFavorite={toggleFavorite}
      isFavorite={!!favoritesMap[song.id]}
    />
  );

  const mixSeeds = speedDial.items.filter((i) => i.source === 'played' && i.hot).slice(0, 3);
  const feedLoading = feed.status === 'loading';
  const updatedLabel = formatUpdatedLabel(feed.generatedAt);

  const renderSection = (section) => {
    const secError = feed.sectionErrors?.[section.id];
    const onRetry = secError ? () => feed.retrySection(section.id) : undefined;

    if (section.kind === 'artists') {
      return (
        <Shelf key={section.id} title={section.title} onShowAll={() => navigate('/explore')} error={secError} onRetry={onRetry}>
          {section.items.map((artist) => <ArtistCard key={artist.id || artist.name} artist={artist} />)}
        </Shelf>
      );
    }
    if (section.kind === 'albums') {
      return (
        <Shelf key={section.id} title={section.title} onShowAll={() => navigate('/explore')} error={secError} onRetry={onRetry}>
          {section.items.slice(0, 12).map((album) => <AlbumCard key={album.id} album={album} />)}
        </Shelf>
      );
    }
    if (section.kind === 'playlists') {
      return (
        <Shelf key={section.id} title={section.title} error={secError} onRetry={onRetry}>
          {section.items.map((pl) => (
            <button
              key={pl.id}
              type="button"
              onClick={() => navigate(pl.searchQuery ? `/search?q=${encodeURIComponent(pl.searchQuery)}` : `/playlist/${pl.id}`)}
              className="w-full text-left bg-surface-2 hover:bg-surface-3 rounded-card p-3 md:p-4 transition-colors press"
            >
              <div className="aspect-square w-full rounded-md bg-gradient-to-br from-brand-900/60 via-surface-3 to-surface-1 flex items-center justify-center mb-3">
                <ListMusic className="w-10 h-10 text-brand-400" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
              <p className="text-xs text-zinc-400 truncate mt-0.5">{pl.description || `${pl.songCount || 0} songs`}</p>
            </button>
          ))}
        </Shelf>
      );
    }
    if (section.display === 'video') {
      return (
        <Shelf key={section.id} title={section.title} subtitle={section.subtitle} error={secError} onRetry={onRetry}>
          {section.items.map((song) => <div key={song.id} className="w-[72vw] max-w-[320px] sm:w-[300px]"><VideoThumbCard song={song} list={section.items} /></div>)}
        </Shelf>
      );
    }
    const showAllTarget = section.seeAllQuery
      ? () => navigate(`/search?q=${encodeURIComponent(section.seeAllQuery)}`)
      : section.id === 'trending'
        ? () => navigate('/search?q=Tamil')
        : undefined;

    const isTrending = section.id === 'trending';
    const subtitle = section.subtitle || (isTrending ? 'Songs making their mark right now.' : undefined);

    return (
      <React.Fragment key={section.id}>
        {isTrending && mixSeeds.length > 0 && (
          <Shelf title="Radio mixes">
            {mixSeeds.map((song) => <RadioMixCard key={song.id} song={song} onStart={startRadio} />)}
          </Shelf>
        )}
        <Shelf
          title={section.title}
          subtitle={subtitle}
          onShowAll={showAllTarget}
          onPlayAll={() => playSection(section.items, false)}
          onShuffle={() => playSection(section.items, true)}
          error={secError}
          onRetry={onRetry}
        >
          {section.items.map((song) => songCard(song, section.items))}
        </Shelf>
      </React.Fragment>
    );
  };

  const sessionHeroIdRef = useRef(null);

  const heroSlides = useMemo(() => {
    const dialIds = new Set(speedDial.items.map((i) => i.id));
    const candidates = [
      feed.hero,
      ...fillPool.filter((s) => !dialIds.has(s.id)),
    ].filter(Boolean);
    const slides = selectFeaturedSlides(candidates, {
      pinnedId: sessionHeroIdRef.current,
    });
    if (slides[0]?.id && !sessionHeroIdRef.current) {
      sessionHeroIdRef.current = slides[0].id;
    }
    return slides;
  }, [feed.hero, fillPool, speedDial.items]);

  const hasAlbumsSection = feed.sections.some((s) => s.kind === 'albums');
  const hasArtistsSection = feed.sections.some((s) => s.kind === 'artists');

  const hiddenGems = useMemo(() => {
    const usedIds = new Set([
      ...speedDial.items.map((i) => i.id),
      ...heroSlides.map((i) => i.id),
      ...feed.sections.flatMap((sec) => (sec.items || []).map((i) => i.id)),
    ]);
    return ['melodies', 'nineties', 'twoThousands', 'gana', 'folk']
      .flatMap((k) => homeData[k] || [])
      .filter((s) => s?.id && s.streamUrl && !usedIds.has(s.id) && usedIds.add(s.id))
      .slice(0, 12);
  }, [speedDial.items, heroSlides, feed.sections, homeData]);

  const decadeArtwork = useMemo(() => ({
    '1980s': homeData.nineties?.[1]?.image || homeData.melodies?.[1]?.image || null,
    '1990s': homeData.nineties?.[0]?.image || null,
    '2000s': homeData.twoThousands?.[0]?.image || null,
    '2010s': homeData.melodies?.[0]?.image || homeData.trending?.[2]?.image || null,
    '2020s': homeData.trending?.[0]?.image || null,
  }), [homeData]);

  return (
    <div ref={pageRef} className="space-y-8 md:space-y-11 animate-in fade-in duration-300" style={pull ? { transform: `translateY(${pull}px)`, transition: 'none' } : { transition: 'transform 0.2s' }}>
      {(pull > 0 || feed.refreshing) && (
        <div role="status" aria-live="polite" data-testid="pull-indicator" className="absolute left-0 right-0 -top-9 flex justify-center pointer-events-none" style={{ transform: `translateY(${-pull}px)` }}>
          <span className="inline-flex items-center gap-2 rounded-full bg-surface-3 px-3 py-1.5 text-xs font-semibold text-zinc-200 shadow-lg">
            <RefreshCw className={`w-3.5 h-3.5 ${feed.refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {feed.refreshing ? 'Fresh mix coming…' : armed ? 'Release for a fresh mix' : 'Pull for a fresh mix'}
          </span>
        </div>
      )}
      <WrappedBanner />
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold text-[#FAFAFA] tracking-tight" dir="auto">
              Hello{firstName ? `, ${firstName}` : ''}
            </h1>
            <p className="text-xs sm:text-sm font-medium text-[#A1A1AA] mt-0.5">
              {greeting()} · Curated Tamil Cinema &amp; Independent Soundtracks
            </p>
          </div>
          {updatedLabel && (
            <span data-testid="home-last-updated" className="text-[11px] text-[#71717A] whitespace-nowrap">
              {feed.stale ? `${updatedLabel} · cached` : updatedLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          <button type="button" onClick={feed.refresh} disabled={feed.status === 'loading' || feed.refreshing} aria-label="Refresh for a fresh mix"
            className="flex-shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[#18181B] border border-white/[0.08] hover:border-white/20 text-[#FAFAFA] disabled:opacity-40 press">
            <RefreshCw className={`w-4 h-4 ${feed.refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setActiveTab(cat.id)}
              aria-pressed={activeTab === cat.id}
              className={`min-h-10 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-colors border ${
                activeTab === cat.id
                  ? 'bg-[#E11D48] border-[#E11D48] text-white'
                  : 'bg-[#18181B] border-white/[0.08] text-[#A1A1AA] hover:text-white hover:border-white/20'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'all' && heroSlides.length > 0 && (
        <FeaturedHero song={heroSlides[0]} slides={heroSlides} playlist={heroSlides} />
      )}

      {activeTab === 'all' && <SpeedDial {...speedDial} loadingHome={loading} />}

      {feedLoading && [0, 1, 2].map((i) => <Shelf key={`sk-${i}`} title="" loading />)}
      {feed.status === 'error' && <ErrorState compact message="Could not load the home page shelves." onRetry={feed.retry} />}
      {!feedLoading && feed.sections.map(renderSection)}
      {!feedLoading && activeTab === 'all' && !hasAlbumsSection && (homeData.albums || []).length > 0 && (
        <MovieSoundtracksSection albums={homeData.albums} />
      )}
      {!feedLoading && activeTab === 'all' && !hasArtistsSection && (homeData.artists || []).length > 0 && (
        <Shelf title="Composer & Artist Spotlight" subtitle="Verified creators from the TamilTune catalogue." onShowAll={() => navigate('/explore')}>
          {homeData.artists.slice(0, 12).map((artist) => (
            <ArtistCard key={artist.id || artist.name} artist={artist} />
          ))}
        </Shelf>
      )}
      {!feedLoading && activeTab === 'all' && hiddenGems.length >= 3 && (
        <Shelf
          title="Hidden Gems"
          subtitle="Deeper cuts from the verified Tamil catalogue."
          onPlayAll={() => playSection(hiddenGems, false)}
          onShuffle={() => playSection(hiddenGems, true)}
        >
          {hiddenGems.map((song) => songCard(song, hiddenGems))}
        </Shelf>
      )}
      {activeTab === 'all' && <MoodDiscoverySection artworkPool={fillPool} />}
      {activeTab === 'all' && <DecadeCollectionsSection artworkByEra={decadeArtwork} />}
      {feed.status === 'ready' && feed.sections.length === 0 && (
        <div className="py-10 text-center space-y-3">
          <p className="text-sm text-zinc-400">Nothing new to show right now. Try searching for a song or artist.</p>
          <button
            type="button"
            onClick={() => navigate('/search')}
            className="px-5 py-2.5 rounded-lg bg-[#18181B] border border-white/[0.12] hover:border-white/25 text-white text-xs font-semibold transition-colors"
          >
            Search Tamil music
          </button>
        </div>
      )}
      <HomeFooter />
    </div>
  );
};

export default Home;
