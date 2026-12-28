import ErrorBoundary from '../common/ErrorBoundary';
import OnboardingGate from '../onboarding/OnboardingGate';
import React, { lazy, Suspense, useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { RefreshCw, AlertCircle, X } from 'lucide-react';
import { warmUpServer } from '../../lib/warmUp';
import { COLD_START_DEADLINE_MS } from '../../lib/coldStart';
import Sidebar from './Sidebar';
import TopNav from './TopNav';
import MobileNav from './MobileNav';
import PwaBar from '../common/PwaBar';
import OfflineBanner from '../common/OfflineBanner';
import NativeBridge from '../native/NativeBridge';
import NativeMediaControls from '../native/NativeMediaControls';
import UpdateChecker from '../native/UpdateChecker';
import MusicPlayer from '../player/MusicPlayer';
import MiniPlayer from '../player/MiniPlayer';
import CreatePlaylistModal from '../modals/CreatePlaylistModal';
import AddToPlaylistModal from '../modals/AddToPlaylistModal';
const PlaylistImportModal = lazy(() => import('../modals/PlaylistImportModal'));

const MainLayout = () => {
  const location = useLocation();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [importPlaylistOpen, setImportPlaylistOpen] = useState(false);
  const [addToPlaylistSong, setAddToPlaylistSong] = useState(null);
  const [isServerWaking, setIsServerWaking] = useState(false);
  const [wakingStatus, setWakingStatus] = useState('waking');
  const [serverFailed, setServerFailed] = useState(false);

  useEffect(() => {
    const handleColdStart = (e) => {
      const waking = !!e.detail?.isWaking;
      const status = e.detail?.status || 'waking';
      setIsServerWaking(waking);
      setWakingStatus(status);
      if (waking) {
        setServerFailed(false);
      } else if (status === 'failed') {
        setServerFailed(true);
      } else if (status === 'ready') {
        setServerFailed(false);
      }
    };

    const handleRecovered = () => {
      setIsServerWaking(false);
      setServerFailed(false);
    };

    window.addEventListener('tamiltunes:server-coldstart', handleColdStart);
    window.addEventListener('tamiltunes:server-recovered', handleRecovered);
    return () => {
      window.removeEventListener('tamiltunes:server-coldstart', handleColdStart);
      window.removeEventListener('tamiltunes:server-recovered', handleRecovered);
    };
  }, []);

  // Safety watchdog: never let the "Connecting to server..." spinner stay stuck indefinitely
  useEffect(() => {
    if (!isServerWaking) return undefined;
    const timer = setTimeout(() => {
      setIsServerWaking(false);
      setServerFailed(true);
    }, COLD_START_DEADLINE_MS);
    return () => clearTimeout(timer);
  }, [isServerWaking]);

  const handleRetryServer = () => {
    setServerFailed(false);
    setIsServerWaking(true);
    setWakingStatus('waking');
    warmUpServer({ force: true })
      .then((ok) => {
        if (ok) {
          setIsServerWaking(false);
          setServerFailed(false);
        }
      })
      .catch(() => {});
    window.dispatchEvent(new CustomEvent('tamiltunes:server-retry'));
  };

  return (
    <div className="flex flex-col h-full w-full md:pb-[var(--safe-bottom)] bg-black text-white overflow-hidden">
      <div className="flex flex-1 min-h-0 md:p-2 md:gap-2">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex flex-shrink-0 h-full w-[280px] lg:w-[320px]">
        <Sidebar
          onOpenCreatePlaylist={() => setCreatePlaylistOpen(true)}
          onOpenImportPlaylist={() => setImportPlaylistOpen(true)}
        />
      </div>

      {/* Mobile Drawer Sidebar */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative w-72 h-full bg-black p-2 pt-[calc(0.5rem+var(--safe-top))] pb-[calc(0.5rem+var(--safe-bottom))] z-10 shadow-2xl animate-in slide-in-from-left duration-200">
            <Sidebar
              onOpenCreatePlaylist={() => {
                setMobileSidebarOpen(false);
                setCreatePlaylistOpen(true);
              }}
              onOpenImportPlaylist={() => {
                setMobileSidebarOpen(false);
                setImportPlaylistOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative flex-1 flex flex-col min-w-0 h-full overflow-hidden md:rounded-panel bg-surface-1">
        {/* Soft green wash behind the page header, like a cover-colour gradient */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-80 cover-wash" />
        {/* Top Navbar */}
        <TopNav onToggleMobileSidebar={() => setMobileSidebarOpen(true)} />

        <OfflineBanner />
        <PwaBar />

        {/* Cold Start / Server Connection Indicator */}
        {isServerWaking && (
          <div
            role="status"
            aria-live="polite"
            data-testid="server-waking-banner"
            className="bg-amber-950/80 border-b border-amber-500/40 text-amber-200 text-xs px-4 py-2 flex items-center justify-center gap-2.5 z-40 shadow-md"
          >
            <RefreshCw className="w-3.5 h-3.5 text-amber-400 animate-spin flex-shrink-0" />
            <span className="font-medium">
              {wakingStatus === 'db_waking'
                ? 'Server is starting up... Trying again automatically.'
                : 'Connecting to server... Trying again automatically.'}
            </span>
          </div>
        )}
        {!isServerWaking && serverFailed && (
          <div
            role="alert"
            data-testid="server-failed-banner"
            className="bg-rose-950/85 border-b border-rose-500/40 text-rose-100 text-xs px-4 py-2 flex items-center justify-between gap-2 z-40 shadow-md"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 text-rose-300 flex-shrink-0" aria-hidden="true" />
              <span className="truncate">Unable to reach server. Cached content is still available.</span>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={handleRetryServer}
                data-testid="server-retry-btn"
                className="px-2.5 py-1 rounded-full bg-rose-500 text-white font-semibold hover:bg-rose-400"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => setServerFailed(false)}
                aria-label="Dismiss connection notice"
                className="p-1 text-rose-300 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Dynamic page content container */}
        <main className="relative flex-1 min-h-0 overflow-y-auto px-4 md:px-6 py-4 md:pb-6">
          <div key={location.pathname} className="page-in">
            <ErrorBoundary scope="page">
              <Outlet context={{
                onOpenAddToPlaylist: (song) => setAddToPlaylistSong(song),
                onOpenCreatePlaylist: () => setCreatePlaylistOpen(true)
              }} />
            </ErrorBoundary>
          </div>
        </main>

        <OnboardingGate />
        <NativeBridge />
        <NativeMediaControls />
        <UpdateChecker />

        {/* Visible video surface when the YouTube engine is active */}

        {/* Mobile Mini Player */}
        <MiniPlayer />

        {/* Mobile Bottom Navigation */}
        <MobileNav />

      </div>
      </div>

      {/* Shared Audio Player Engine (full-width desktop bar + Mobile FullScreen Modal + Queue Drawer) */}
      <MusicPlayer onAddToPlaylist={(song) => setAddToPlaylistSong(song)} />

      {/* Modals */}
      <CreatePlaylistModal
        isOpen={createPlaylistOpen}
        onClose={() => setCreatePlaylistOpen(false)}
        onOpenImport={() => setImportPlaylistOpen(true)}
        onCreated={() => {}}
      />

      {importPlaylistOpen && (
        <Suspense fallback={null}>
          <PlaylistImportModal
            isOpen={importPlaylistOpen}
            onClose={() => setImportPlaylistOpen(false)}
            onImported={() => {}}
          />
        </Suspense>
      )}

      <AddToPlaylistModal
        isOpen={!!addToPlaylistSong}
        song={addToPlaylistSong}
        onClose={() => setAddToPlaylistSong(null)}
        onOpenCreatePlaylist={() => setCreatePlaylistOpen(true)}
      />
    </div>
  );
};

export default MainLayout;
