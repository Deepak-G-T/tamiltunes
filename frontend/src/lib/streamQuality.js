/**
 * Stream quality selection and Data Saver helpers.
 * Never fabricates unavailable bitrates and never assumes unsupported browsers are cellular.
 */

export const STREAM_QUALITY_KEY = 'tamiltunes_stream_quality_v1';
export const DATA_SAVER_KEY = 'tamiltunes_data_saver_v1';

export const QUALITY_OPTIONS = [
  { id: 'low', label: 'Low', hint: 'Uses less data (96 kbps AAC when available)' },
  { id: 'normal', label: 'Normal', hint: 'Balanced clarity and data (160 kbps AAC when available)' },
  { id: 'high', label: 'High', hint: 'Best available audio (320 kbps AAC when available)' },
];

const VALID_QUALITIES = new Set(['low', 'normal', 'high']);
const SAAVN_SUFFIX_RE = /_(?:96|160|320)\.mp4$/;

export function normalizeQuality(value) {
  return VALID_QUALITIES.has(value) ? value : 'high';
}

export function getStoredStreamQuality() {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(STREAM_QUALITY_KEY) : null;
    return normalizeQuality(raw);
  } catch {
    return 'high';
  }
}

export function setStoredStreamQuality(quality) {
  const clean = normalizeQuality(quality);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STREAM_QUALITY_KEY, clean);
    }
  } catch { /* ignore */ }
  return clean;
}

export function getStoredDataSaver() {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(DATA_SAVER_KEY) : null;
    if (raw === 'false') return false;
    return true; // Data Saver on mobile data is ON by default
  } catch {
    return true;
  }
}

export function setStoredDataSaver(enabled) {
  const val = Boolean(enabled);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DATA_SAVER_KEY, val ? 'true' : 'false');
    }
  } catch { /* ignore */ }
  return val;
}

/** Only returns true when the platform explicitly reports a cellular connection. */
export function isCellularConnection(connectionType) {
  return String(connectionType || '').toLowerCase() === 'cellular';
}

export function effectiveStreamQuality({ quality = 'high', dataSaver = true, connectionType } = {}) {
  if (dataSaver && isCellularConnection(connectionType)) {
    return 'low';
  }
  return normalizeQuality(quality);
}

export function shouldSkipPreload({ dataSaver = true, connectionType } = {}) {
  return Boolean(dataSaver && isCellularConnection(connectionType));
}

function getAvailableVariants(song) {
  const rawUrl = song?.streamUrl || song?.downloadUrl || song?.media_url;
  const v = song?.streamVariants;
  if (v && typeof v === 'object') {
    return {
      low: v.low || null,
      normal: v.normal || null,
      high: v.high || null,
      rawUrl: typeof rawUrl === 'string' ? rawUrl : null,
    };
  }
  if (typeof rawUrl === 'string' && rawUrl.includes('saavncdn.com') && SAAVN_SUFFIX_RE.test(rawUrl)) {
    return {
      low: rawUrl.replace(SAAVN_SUFFIX_RE, '_96.mp4'),
      normal: rawUrl.replace(SAAVN_SUFFIX_RE, '_160.mp4'),
      high: rawUrl.replace(SAAVN_SUFFIX_RE, '_320.mp4'),
      rawUrl,
    };
  }
  return {
    low: null,
    normal: null,
    high: null,
    rawUrl: typeof rawUrl === 'string' ? rawUrl : null,
  };
}

export function isRequestedQualityAvailable(song, requestedQuality) {
  if (!song) return true;
  const q = normalizeQuality(requestedQuality);
  const { low, normal, high } = getAvailableVariants(song);
  if (!low && !normal && !high) return true; // non-tiered stream (e.g. preview/local)
  if (q === 'low') return Boolean(low);
  if (q === 'normal') return Boolean(normal);
  return Boolean(high);
}

/**
 * Build ordered candidate URLs for HTML5 playback according to quality & Data Saver,
 * with graceful fallbacks to other available tiers and the backend stream proxy.
 */
export function selectCandidateUrls(song, { quality = 'high', dataSaver = true, connectionType } = {}) {
  if (!song) return [];
  const target = effectiveStreamQuality({ quality, dataSaver, connectionType });
  const { low, normal, high, rawUrl } = getAvailableVariants(song);

  const ordered = [];
  const pushUnique = (u) => {
    if (u && typeof u === 'string' && !ordered.includes(u)) ordered.push(u);
  };

  if (target === 'low') {
    pushUnique(low);
    pushUnique(normal);
    pushUnique(high);
  } else if (target === 'normal') {
    pushUnique(normal);
    pushUnique(high);
    pushUnique(low);
  } else {
    pushUnique(high);
    pushUnique(normal);
    pushUnique(low);
  }
  pushUnique(rawUrl);

  const directCount = ordered.length;
  for (let i = 0; i < directCount; i += 1) {
    const u = ordered[i];
    if (u.includes('saavncdn.com')) {
      pushUnique(`/api/music/stream?url=${encodeURIComponent(u)}`);
    }
  }

  return ordered;
}
