import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  User,
  LogOut,
  Settings,
  Music,
  Menu,
  ShieldAlert,
  Mic
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const TopNav = ({ onToggleMobileSidebar }) => {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [navQuery, setNavQuery] = useState('');
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="h-16 bg-transparent sticky top-0 z-30 px-4 md:px-6 flex items-center justify-between">
      {/* Left controls: Back / Forward & Mobile menu */}
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleMobileSidebar}
          aria-label="Open menu"
          className="md:hidden p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="hidden sm:flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => navigate(-1)}
            title="Go back"
            aria-label="Go back"
            className="w-11 h-11 rounded-full bg-black/60 flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate(1)}
            title="Go forward"
            aria-label="Go forward"
            className="w-11 h-11 rounded-full bg-black/60 flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Quick Search (desktop/tablet) */}
      {location.pathname !== '/search' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = navQuery.trim();
            navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
          }}
          className="hidden sm:flex flex-1 max-w-md mx-4 items-center gap-2 px-3.5 min-h-11 rounded-full bg-surface-2/90 border border-zinc-800/80 focus-within:border-brand-500/70 transition-colors"
        >
          <Search className="w-4 h-4 text-zinc-400 flex-shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            placeholder="Search songs, albums, artists, videos..."
            aria-label="Quick search"
            className="w-full bg-transparent text-xs sm:text-sm text-white placeholder:text-zinc-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => navigate('/search?voice=1')}
            aria-label="Voice search"
            title="Voice search"
            className="min-w-11 min-h-11 -my-2 -mr-2 inline-flex items-center justify-center rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0"
          >
            <Mic className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      )}

      {/* Right controls: User Profile or Auth */}
      <div className="flex items-center gap-3">
        {isAuthenticated ? (
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen(!dropdownOpen)}
              aria-label="Account menu"
              aria-expanded={dropdownOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2.5 min-h-11 px-2 pr-3 rounded-full bg-black/60 hover:bg-surface-3 transition-colors"
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-brand-600 to-brand-500 flex items-center justify-center text-xs font-bold text-white shadow-sm">
                {user?.name ? user.name[0].toUpperCase() : 'U'}
              </div>
              <span className="text-xs font-medium text-zinc-200 max-w-[120px] truncate hidden sm:inline">
                {user?.name || 'User'}
              </span>
            </button>

            {dropdownOpen && (
              <div className="absolute right-0 mt-2 w-48 bg-surface-2 rounded-xl shadow-2xl border border-zinc-800/80 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-4 py-2 border-b border-zinc-800/60">
                  <p className="text-xs font-semibold text-white truncate">{user?.name}</p>
                  <p className="text-[11px] text-zinc-400 truncate">{user?.email}</p>
                </div>
                <button
                  onClick={() => {
                    setDropdownOpen(false);
                    navigate('/profile');
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-zinc-300 hover:text-white hover:bg-zinc-800/60 flex items-center gap-2"
                >
                  <User className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Profile</span>
                </button>
                <button
                  onClick={() => {
                    setDropdownOpen(false);
                    navigate('/favorites');
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-zinc-300 hover:text-white hover:bg-zinc-800/60 flex items-center gap-2"
                >
                  <Music className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Favourites</span>
                </button>
                {user?.role === 'admin' && (
                  <button
                    onClick={() => {
                      setDropdownOpen(false);
                      navigate('/admin');
                    }}
                    className="w-full px-4 py-2 text-left text-xs text-brand-400 font-semibold hover:bg-brand-500/10 flex items-center gap-2"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-brand-400" />
                    <span>Admin Panel</span>
                  </button>
                )}
                <div className="my-1 border-t border-zinc-800/60" />
                <button
                  onClick={() => {
                    setDropdownOpen(false);
                    logout();
                    navigate('/');
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-rose-400 hover:bg-rose-500/10 flex items-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-400" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/login')}
              className="px-6 py-2 text-sm font-bold text-black bg-white hover:bg-zinc-100 rounded-full transition-all hover:scale-105"
            >
              Sign in with Google
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

export default TopNav;
