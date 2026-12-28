import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import api from '../services/api';
import { migrateGuestPlays } from '../lib/guestPlays';
import { speedDialApi } from '../lib/speedDialApi';
import { getToken, setToken as saveToken, clearToken } from '../lib/tokenStore';
import { nativeGoogleSignOut } from '../lib/googleAuth';

export const SESSION_CHECK_TIMEOUT_MS = 8000;

export async function validateStartupSession({
  getStoredToken = getToken,
  readUser = readCachedUser,
  saveUser = (u) => localStorage.setItem('tamiltunes_user', JSON.stringify(u)),
  clearSession = () => {
    clearToken();
    localStorage.removeItem('tamiltunes_user');
  },
  isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  fetchMe = (opts) => api.get('/auth/me', opts),
  timeoutMs = SESSION_CHECK_TIMEOUT_MS,
} = {}) {
  const storedToken = getStoredToken();
  if (!storedToken) {
    return { status: 'no_token', user: null, token: null, error: '', clear: false };
  }

  const cachedUser = readUser();
  if (!isOnline()) {
    return {
      status: 'offline',
      user: cachedUser,
      token: storedToken,
      error: cachedUser ? '' : 'You appear to be offline. Connect to the internet and retry, or continue to login.',
      clear: false,
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => {
    controller?.abort();
  }, timeoutMs);

  try {
    const { data } = await fetchMe({
      timeout: timeoutMs,
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (data?.success && data?.user) {
      saveUser(data.user);
      return { status: 'valid', user: data.user, token: storedToken, error: '', clear: false };
    }
    return {
      status: 'error',
      user: cachedUser,
      token: storedToken,
      error: cachedUser ? '' : 'Unable to verify your session right now. Please retry or continue to login.',
      clear: false,
    };
  } catch (err) {
    if (err?.response?.status === 401) {
      clearSession();
      return { status: 'expired', user: null, token: null, error: '', clear: true };
    }
    const isTimeout = err?.code === 'ECONNABORTED' || err?.name === 'CanceledError' || err?.name === 'AbortError' || controller?.signal?.aborted;
    const msg = isTimeout
      ? 'Session check timed out while connecting to the server.'
      : 'Unable to reach the server to verify your session.';
    return {
      status: isTimeout ? 'timeout' : 'error',
      user: cachedUser,
      token: storedToken,
      error: cachedUser ? '' : msg,
      clear: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

const AuthContext = createContext();

const readCachedUser = () => {
  try {
    const raw = localStorage.getItem('tamiltunes_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children, sessionTimeoutMs = SESSION_CHECK_TIMEOUT_MS }) => {
  const [token, setToken] = useState(() => getToken());
  const [user, setUser] = useState(() => (getToken() ? readCachedUser() : null));
  const [isLoading, setIsLoading] = useState(() => Boolean(getToken()));
  const [sessionError, setSessionError] = useState('');
  const checkSeqRef = useRef(0);

  const verifySession = useCallback(async () => {
    const seq = ++checkSeqRef.current;
    if (!getToken()) {
      setSessionError('');
      setIsLoading(false);
      return { status: 'no_token' };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsLoading(false);
      setSessionError(readCachedUser() ? '' : 'You appear to be offline. Connect to the internet and retry, or continue to login.');
      return { status: 'offline' };
    }

    setIsLoading(true);
    setSessionError('');
    try {
      const outcome = await validateStartupSession({ timeoutMs: sessionTimeoutMs });
      if (seq !== checkSeqRef.current) return { status: 'stale' };
      if (outcome.status === 'valid') {
        setUser(outcome.user);
      } else if (outcome.status === 'expired') {
        setToken(null);
        setUser(null);
      }
      setSessionError(outcome.error || '');
      return outcome;
    } finally {
      if (seq === checkSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [sessionTimeoutMs]);

  useEffect(() => {
    verifySession();
  }, [verifySession]);

  const clearSessionError = useCallback(() => {
    setSessionError('');
  }, []);

  // Signing in starts a session
  const startSession = (data) => {
    saveToken(data.token); // website: localStorage, Android app: private storage (lib/tokenStore.js)
    localStorage.setItem('tamiltunes_user', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    migrateGuestPlays(window.localStorage, speedDialApi.importPlays); // songs played while signed out join the account
  };
  const failure = (err, fallback) => ({
    success: false,
    error: err.response?.data?.message || err.message || fallback,
    code: err.response?.data?.code
  });

  // Google is the only way to sign in: the browser button or the Android app gives an ID token, the server checks it and answers with our session
  const loginWithGoogle = async (idToken) => {
    try {
      const { data } = await api.post('/auth/google', { idToken });
      if (data.success && data.token) {
        startSession(data);
        return { success: true, user: data.user };
      }
      return { success: false, error: data.message || 'Google sign-in failed' };
    } catch (err) {
      return failure(err, 'Google sign-in failed');
    }
  };

  const clearPersonalizedHomeCaches = () => {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('tamiltunes_home_feed_v1_') || k.startsWith('tamiltunes_home_cache') || k === 'tamiltunes_home_shown_v1')) {
          keys.push(k);
        }
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch { /* ignore */ }
  };

  const logout = () => {
    nativeGoogleSignOut(); // the Android app forgets the Google account so the next sign-in asks which one
    clearToken();
    localStorage.removeItem('tamiltunes_user');
    clearPersonalizedHomeCaches();
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!user,
        isLoading,
        sessionError,
        retrySessionCheck: verifySession,
        clearSessionError,
        loginWithGoogle,
        logout,
        setUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
