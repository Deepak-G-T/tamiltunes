import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Music2, Loader2, RefreshCw } from 'lucide-react';

export const SplashLoader = ({ error = '', onRetry, onContinueToLogin }) => (
  <div
    data-testid="gate-splash-loader"
    className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#09090B] text-white px-6 pt-[var(--safe-top)] pb-[var(--safe-bottom)]"
  >
    <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-brand-600 to-brand-400 flex items-center justify-center shadow-xl shadow-brand-600/30 mb-4 animate-pulse">
      <Music2 className="w-7 h-7 text-white" />
    </div>
    <p className="text-base font-bold tracking-tight text-white">TamilTunes</p>
    {error ? (
      <div className="mt-4 max-w-xs text-center space-y-3" role="alert" data-testid="session-check-error">
        <p className="text-xs text-zinc-300 leading-relaxed">{error}</p>
        <div className="flex items-center justify-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              data-testid="retry-session-check"
              className="press inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-500 text-black text-xs font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          )}
          {onContinueToLogin && (
            <button
              type="button"
              onClick={onContinueToLogin}
              data-testid="continue-to-login"
              className="press px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-semibold"
            >
              Continue to Login
            </button>
          )}
        </div>
      </div>
    ) : (
      <div className="mt-4 flex items-center gap-2 text-xs text-zinc-400">
        <Loader2 className="w-4 h-4 animate-spin text-brand-400" />
        <span>Checking session...</span>
      </div>
    )}
  </div>
);

export const isLoginRequired = ({
  isDev = Boolean(import.meta.env.DEV && import.meta.env.MODE === 'development'),
  requireLoginEnv = import.meta.env.VITE_REQUIRE_LOGIN,
  storageOverride = typeof window !== 'undefined' ? localStorage.getItem('tamiltunes_require_login') : null,
} = {}) => {
  if (storageOverride !== null) return storageOverride === 'true';
  if (requireLoginEnv !== undefined && requireLoginEnv !== '') {
    return requireLoginEnv !== 'false';
  }
  return !isDev;
};

export const LoginGate = ({ children }) => {
  const { isAuthenticated, isLoading, sessionError, retrySessionCheck, clearSessionError } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const requireLogin = isLoginRequired();

  if (isLoading) {
    return <SplashLoader />;
  }

  if (requireLogin && !isAuthenticated && sessionError) {
    const fullPath = location.pathname + location.search;
    const redirect = fullPath && fullPath !== '/' ? `?redirect=${encodeURIComponent(fullPath)}` : '';
    return (
      <SplashLoader
        error={sessionError}
        onRetry={retrySessionCheck}
        onContinueToLogin={() => {
          clearSessionError?.();
          navigate(`/login${redirect}`, { replace: true });
        }}
      />
    );
  }

  if (requireLogin && !isAuthenticated) {
    const fullPath = location.pathname + location.search;
    const redirect = fullPath && fullPath !== '/' ? `?redirect=${encodeURIComponent(fullPath)}` : '';
    return <Navigate to={`/login${redirect}`} replace />;
  }

  return children;
};

export default LoginGate;
