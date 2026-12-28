import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { validateStartupSession } from './AuthContext';
import { SplashLoader } from '../components/auth/LoginGate';

describe('AuthContext startup & session restoration', () => {
  it('1. No saved session: returns no_token immediately without calling /auth/me', async () => {
    const fetchMe = vi.fn();
    const res = await validateStartupSession({
      getStoredToken: () => null,
      readUser: () => null,
      fetchMe,
    });
    expect(fetchMe).not.toHaveBeenCalled();
    expect(res.status).toBe('no_token');
    expect(res.user).toBeNull();
  });

  it('2. Valid session: restores user and persists cache', async () => {
    const saveUser = vi.fn();
    const fetchMe = vi.fn(async () => ({ data: { success: true, user: { id: 'u1', name: 'Deepak' } } }));
    const res = await validateStartupSession({
      getStoredToken: () => 'valid_jwt',
      readUser: () => null,
      saveUser,
      fetchMe,
      timeoutMs: 200,
    });
    expect(fetchMe).toHaveBeenCalledWith(expect.objectContaining({ timeout: 200 }));
    expect(res.status).toBe('valid');
    expect(res.user.id).toBe('u1');
    expect(res.token).toBe('valid_jwt');
    expect(saveUser).toHaveBeenCalledWith({ id: 'u1', name: 'Deepak' });
  });

  it('3. Expired session (401): clears token and user cleanly', async () => {
    const clearSession = vi.fn();
    const res = await validateStartupSession({
      getStoredToken: () => 'expired_jwt',
      readUser: () => ({ id: 'u1' }),
      clearSession,
      fetchMe: async () => { throw { response: { status: 401 }, message: 'Unauthorized' }; },
    });
    expect(res.status).toBe('expired');
    expect(res.clear).toBe(true);
    expect(res.token).toBeNull();
    expect(clearSession).toHaveBeenCalledTimes(1);
  });

  it('4. Offline startup with cached user: never hangs and preserves token & user', async () => {
    const clearSession = vi.fn();
    const fetchMe = vi.fn();
    const res = await validateStartupSession({
      getStoredToken: () => 'offline_jwt',
      readUser: () => ({ id: 'u1', name: 'Deepak' }),
      clearSession,
      isOnline: () => false,
      fetchMe,
    });
    expect(fetchMe).not.toHaveBeenCalled();
    expect(clearSession).not.toHaveBeenCalled();
    expect(res.status).toBe('offline');
    expect(res.user.id).toBe('u1');
    expect(res.error).toBe('');
  });

  it('5. Offline startup without cached user: returns error for Retry/Login without clearing token', async () => {
    const clearSession = vi.fn();
    const res = await validateStartupSession({
      getStoredToken: () => 'offline_jwt',
      readUser: () => null,
      clearSession,
      isOnline: () => false,
    });
    expect(clearSession).not.toHaveBeenCalled();
    expect(res.status).toBe('offline');
    expect(res.token).toBe('offline_jwt');
    expect(res.error).toMatch(/offline/i);
  });

  it('6. Backend timeout: aborts after bounded timeout and preserves token', async () => {
    const clearSession = vi.fn();
    const fetchMe = vi.fn((opts) => new Promise((_resolve, reject) => {
      opts?.signal?.addEventListener('abort', () => {
        const err = new Error('canceled');
        err.name = 'CanceledError';
        reject(err);
      });
    }));
    const res = await validateStartupSession({
      getStoredToken: () => 'slow_jwt',
      readUser: () => null,
      clearSession,
      fetchMe,
      timeoutMs: 30,
    });
    expect(clearSession).not.toHaveBeenCalled();
    expect(res.status).toBe('timeout');
    expect(res.token).toBe('slow_jwt');
    expect(res.error).toMatch(/timed out/i);
  });

  it('7. Backend HTTP 500: returns error without clearing token and supports retry', async () => {
    const clearSession = vi.fn();
    const failRes = await validateStartupSession({
      getStoredToken: () => 'retry_jwt',
      readUser: () => null,
      clearSession,
      fetchMe: async () => { throw { response: { status: 500 }, message: 'Internal Server Error' }; },
    });
    expect(clearSession).not.toHaveBeenCalled();
    expect(failRes.status).toBe('error');
    expect(failRes.token).toBe('retry_jwt');
    expect(failRes.error).toMatch(/Unable to reach/i);

    const retryRes = await validateStartupSession({
      getStoredToken: () => 'retry_jwt',
      readUser: () => null,
      saveUser: vi.fn(),
      fetchMe: async () => ({ data: { success: true, user: { id: 'u1', name: 'Deepak' } } }),
    });
    expect(retryRes.status).toBe('valid');
    expect(retryRes.user.id).toBe('u1');
  });

  it('8. App restart with cached user + 503 staging cold start: preserves session without clearing token', async () => {
    const clearSession = vi.fn();
    const res = await validateStartupSession({
      getStoredToken: () => 'restart_jwt',
      readUser: () => ({ id: 'u1', name: 'Deepak' }),
      clearSession,
      fetchMe: async () => { throw { response: { status: 503 }, message: 'Service Unavailable' }; },
    });
    expect(clearSession).not.toHaveBeenCalled();
    expect(res.status).toBe('error');
    expect(res.user.id).toBe('u1');
    expect(res.token).toBe('restart_jwt');
    expect(res.error).toBe('');
  });

  it('9. SplashLoader renders Retry and Continue to Login controls on session error', () => {
    const html = renderToString(
      <SplashLoader
        error="Session check timed out while connecting to the server."
        onRetry={() => {}}
        onContinueToLogin={() => {}}
      />
    );
    expect(html).toContain('Retry');
    expect(html).toContain('Continue to Login');
    expect(html).toContain('Session check timed out');
  });
});
