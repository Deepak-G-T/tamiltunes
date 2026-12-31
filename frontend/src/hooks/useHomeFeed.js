import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { newVisit, readShown, writeShown } from '../lib/homeVisit';
import { getPreferredLanguages } from '../lib/taste';

const TAB_PARAM = { '90s': 'nineties', '2000s': 'twoThousands' };
const RESUME_STALE_MS = 5 * 60 * 1000;

const feedCacheKey = (userId) => `tamiltunes_home_feed_v2_${userId || 'guest'}_all`;
const legacyFeedCacheKey = (userId) => `tamiltunes_home_feed_v1_${userId || 'guest'}_all`;

function readCachedFeed(tab, userId) {
  if (tab !== 'all' || typeof window === 'undefined') return null;
  try {
    // Drop legacy pre-filter v1 cache so stale trending-version cards cannot persist after upgrade
    window.localStorage?.removeItem(legacyFeedCacheKey(userId));
    const raw = window.localStorage?.getItem(feedCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      return parsed;
    }
  } catch { /* ignore */ }
  return null;
}

export function useHomeFeed({ tab, ready, excludeIds, artists = [], userId = 'guest' }) {
  const [state, setState] = useState(() => {
    const cached = readCachedFeed(tab, userId);
    return cached
      ? { status: 'ready', hero: cached.hero || null, sections: cached.sections, generatedAt: cached.generatedAt || null, stale: true }
      : { status: 'loading', hero: null, sections: [], generatedAt: null, stale: false };
  });
  const [sectionErrors, setSectionErrors] = useState({});
  const excludeRef = useRef(excludeIds);
  const artistsRef = useRef(artists);
  const gen = useRef(0);
  const visit = useRef(newVisit());
  const lastUserRef = useRef(userId);
  const lastTabRef = useRef(tab);
  const avoid = useRef(readShown(typeof window === 'undefined' ? null : window.localStorage));
  const [retryTick, setRetryTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(state);

  useEffect(() => {
    excludeRef.current = excludeIds;
    artistsRef.current = artists;
    latest.current = state;
  });

  useEffect(() => {
    if (!ready) return undefined;
    const mine = ++gen.current;
    const params = {};
    const exclude = excludeRef.current.filter(Boolean).slice(0, 60);
    if (exclude.length) params.exclude = exclude.join(',');
    if (tab !== 'all') params.tab = TAB_PARAM[tab] || tab;
    params.visit = visit.current;
    if (avoid.current.length) params.avoid = avoid.current.join(',');
    if (artistsRef.current.length) params.artists = artistsRef.current.join(',');
    const langs = getPreferredLanguages();
    if (langs.length) params.langs = langs.join(',');
    const cached = readCachedFeed(tab, userId);
    const sameContext = lastUserRef.current === userId && lastTabRef.current === tab;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState((s) => {
      if (s.sections.length && sameContext) {
        return { ...s, status: 'refreshing' };
      }
      return cached
        ? { status: 'ready', hero: cached.hero || null, sections: cached.sections, generatedAt: cached.generatedAt || null, stale: true }
        : { status: 'loading', hero: null, sections: [], generatedAt: null, stale: false };
    });
    lastUserRef.current = userId;
    lastTabRef.current = tab;
    api.get('/home', { params })
      .then(({ data }) => {
        if (mine !== gen.current) return;
        const generatedAt = data.generatedAt || new Date().toISOString();
        setState({
          status: 'ready',
          hero: data.hero || null,
          sections: data.sections || [],
          generatedAt,
          stale: Boolean(data.stale),
        });
        setSectionErrors({});
        setRefreshing(false);
        if (tab === 'all') {
          writeShown(window.localStorage, [data.hero?.id, ...(data.sections || []).flatMap((sec) => (sec.kind === 'songs' ? sec.items.map((x) => x.id) : []))]);
          try {
            window.localStorage?.setItem(feedCacheKey(userId), JSON.stringify({ hero: data.hero || null, sections: data.sections || [], generatedAt }));
          } catch { /* ignore quota */ }
        }
      })
      .catch(() => {
        if (mine !== gen.current) return;
        setState((s) => (s.sections.length > 0 ? { ...s, status: 'ready', stale: true } : { ...s, status: 'error' }));
        setRefreshing(false);
      });
    return () => { gen.current += 1; };
  }, [tab, ready, retryTick, userId]);

  // Refresh stale content safely when app resumes, reconnects, or when server recovers / user retries
  useEffect(() => {
    if (typeof document === 'undefined' && typeof window === 'undefined') return undefined;
    const isStaleNow = () => {
      const ts = latest.current.generatedAt ? Date.parse(latest.current.generatedAt) : 0;
      return !ts || Date.now() - ts > RESUME_STALE_MS || latest.current.stale || latest.current.status === 'error';
    };
    const refreshIfStale = () => {
      if (isStaleNow()) {
        visit.current = newVisit();
        setRetryTick((n) => n + 1);
      }
    };
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      refreshIfStale();
    };
    const onRetryOrRecover = () => {
      visit.current = newVisit();
      setRetryTick((n) => n + 1);
    };
    document?.addEventListener?.('visibilitychange', onVis);
    window?.addEventListener?.('online', refreshIfStale);
    window?.addEventListener?.('tamiltunes:server-retry', onRetryOrRecover);
    window?.addEventListener?.('tamiltunes:server-recovered', onRetryOrRecover);
    return () => {
      document?.removeEventListener?.('visibilitychange', onVis);
      window?.removeEventListener?.('online', refreshIfStale);
      window?.removeEventListener?.('tamiltunes:server-retry', onRetryOrRecover);
      window?.removeEventListener?.('tamiltunes:server-recovered', onRetryOrRecover);
    };
  }, []);

  const retry = useCallback(() => setRetryTick((n) => n + 1), []);

  const retrySection = useCallback(async (sectionId) => {
    try {
      const { data } = await api.get(`/home/section/${encodeURIComponent(sectionId)}`);
      if (data?.success && data.section) {
        setState((s) => ({
          ...s,
          sections: s.sections.map((sec) => (sec.id === sectionId ? data.section : sec)),
        }));
        setSectionErrors((prev) => {
          const next = { ...prev };
          delete next[sectionId];
          return next;
        });
      }
    } catch {
      setSectionErrors((prev) => ({ ...prev, [sectionId]: 'Could not refresh this section.' }));
    }
  }, []);

  const refresh = useCallback(() => {
    const s = latest.current;
    const ids = [s.hero?.id, ...s.sections.flatMap((sec) => (sec.kind === 'songs' ? sec.items.map((x) => x.id) : []))].filter(Boolean);
    if (ids.length) avoid.current = ids.slice(0, 80);
    visit.current = newVisit();
    setRefreshing(true);
    setRetryTick((n) => n + 1);
  }, []);

  return { ...state, sectionErrors, retry, retrySection, refresh, refreshing };
}
