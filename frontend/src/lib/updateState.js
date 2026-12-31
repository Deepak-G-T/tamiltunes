/** The last update check and local update history (not secret, no PII): shared by the Profile card, UpdateSheet, and the "Update available" dot. */
import { useSyncExternalStore } from 'react';
import { UPDATE_HISTORY_LIMIT } from './appUpdate';

const KEY = 'tamiltunes_update_check';
const EVT = 'tamiltunes-update-changed';
const DEFAULT_STATE = { lastChecked: 0, latest: null, lastNotifiedCode: 0, history: [] };
const read = () => {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null');
    if (!v || typeof v !== 'object') return { ...DEFAULT_STATE };
    return {
      ...DEFAULT_STATE,
      ...v,
      history: Array.isArray(v.history) ? v.history.slice(0, UPDATE_HISTORY_LIMIT) : [],
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
};
let snapshot = read();

export const getUpdateState = () => snapshot;
export function saveUpdateState(next) {
  snapshot = { ...snapshot, ...next };
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(snapshot)); } catch { /* private mode: keep it in memory */ }
  globalThis.dispatchEvent?.(new Event(EVT));
}

export function recordUpdateEvent(entry) {
  const clean = {
    versionName: String(entry?.versionName || '').slice(0, 32),
    versionCode: Number(entry?.versionCode) || 0,
    status: String(entry?.status || 'checked_latest').slice(0, 32),
    mandatory: Boolean(entry?.mandatory),
    channel: String(entry?.channel || 'production').slice(0, 16),
    errorCode: entry?.errorCode ? String(entry.errorCode).slice(0, 32) : undefined,
    timestamp: Number(entry?.timestamp) || Date.now(),
  };
  const prev = Array.isArray(snapshot.history) ? snapshot.history : [];
  const head = prev[0];
  const isDuplicate = head && head.versionCode === clean.versionCode && head.status === clean.status && head.errorCode === clean.errorCode;
  const history = isDuplicate ? [clean, ...prev.slice(1)] : [clean, ...prev];
  saveUpdateState({ history: history.slice(0, UPDATE_HISTORY_LIMIT) });
}

const subscribe = (cb) => { globalThis.addEventListener?.(EVT, cb); return () => globalThis.removeEventListener?.(EVT, cb); };
export const useUpdateState = () => useSyncExternalStore(subscribe, getUpdateState, getUpdateState);
