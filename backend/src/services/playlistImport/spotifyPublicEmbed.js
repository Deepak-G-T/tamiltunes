/**
 * Credential-free Spotify public embed metadata extractor.
 *
 * Strictly permitted public access only:
 * - Single standard GET to https://open.spotify.com/embed/playlist/<id>
 * - No Spotify API credentials, OAuth tokens, cookies, or unofficial tokens
 * - No login, CAPTCHA, rate-limit, or anti-bot bypass
 * - Never extracts or returns audio streaming URLs
 * - Always detects and reports partial/truncated embed results (~100-track public limit)
 */

import { ImportError, resolveUrl } from './playlistUrlResolver.js';

export const SPOTIFY_EMBED_LIKELY_CAP = 100;
const EMBED_COOLDOWN = new Map();

export function parseSpotifyPlaylistId(rawUrl) {
  const resolved = resolveUrl(rawUrl);
  if (resolved.provider !== 'spotify' || !resolved.id) {
    throw new ImportError(400, 'Please enter a valid public Spotify playlist URL (open.spotify.com/playlist/... or spotify:playlist:...).');
  }
  return resolved.id;
}

function normalizeTrackList(rawTracks = []) {
  const out = [];
  for (let i = 0; i < rawTracks.length; i++) {
    const t = rawTracks[i];
    if (!t || typeof t !== 'object') continue;
    const title = String(t.title || t.name || '').trim();
    if (!title) continue;
    const artist = Array.isArray(t.artists)
      ? t.artists.map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean).join(', ')
      : String(t.subtitle || t.artist || '').replace(/\u00a0/g, ' ').trim();
    const album = String(t.album?.name || t.albumName || '').trim();
    const durationMs = Number(t.duration ?? t.duration_ms ?? 0);
    const duration = Number.isFinite(durationMs) && durationMs > 0
      ? (durationMs > 1000 ? Math.round(durationMs / 1000) : Math.round(durationMs))
      : 0;
    const artwork = t.coverArt?.sources?.[0]?.url || t.artwork || t.image || null;
    const trackUri = typeof t.uri === 'string' ? t.uri : '';
    const trackIdMatch = trackUri.match(/^spotify:track:([A-Za-z0-9]{22})$/);
    out.push({
      position: i,
      title,
      artist,
      album,
      duration,
      artwork,
      sourceUrl: trackIdMatch ? `https://open.spotify.com/track/${trackIdMatch[1]}` : null,
      raw: artist ? `${title} - ${artist}` : title,
    });
  }
  return out;
}

/**
 * Pure parser for Spotify public embed HTML (__NEXT_DATA__ JSON).
 * Never extracts audio preview or streaming URLs.
 */
export function extractTracksFromEmbedHtml(html, playlistId = '') {
  if (typeof html !== 'string' || !html.trim()) {
    throw new ImportError(502, 'Spotify returned an empty embed response. Try uploading a CSV or JSON export instead.');
  }
  if (/captcha|verify you are human|challenge-platform/i.test(html)) {
    throw new ImportError(403, 'Spotify blocked automated access to this embed page. Please export the playlist as CSV or JSON and upload it here.');
  }
  const match = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match || !match[1]) {
    throw new ImportError(502, 'Could not read public playlist metadata from Spotify embed. Please upload a CSV or JSON export instead.');
  }

  let nextData;
  try {
    nextData = JSON.parse(match[1]);
  } catch {
    throw new ImportError(502, 'Spotify embed metadata could not be parsed. Please upload a CSV or JSON export instead.');
  }

  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  if (!entity || typeof entity !== 'object') {
    throw new ImportError(404, 'Playlist metadata is not publicly available. It may be private, deleted, or restricted.');
  }

  const title = String(entity.name || entity.title || 'Spotify Playlist').trim();
  const artwork =
    entity.coverArt?.sources?.[0]?.url ||
    entity.visualIdentity?.image?.[0]?.url ||
    null;

  const rawTracks = Array.isArray(entity.trackList)
    ? entity.trackList
    : Array.isArray(entity.tracks?.items)
      ? entity.tracks.items.map((it) => it?.track || it)
      : [];

  const tracks = normalizeTrackList(rawTracks);
  const reportedTotalRaw =
    entity.trackCount ??
    entity.totalTracks ??
    entity.tracks?.total ??
    null;
  const reportedTotal =
    reportedTotalRaw !== null && Number.isFinite(Number(reportedTotalRaw)) && Number(reportedTotalRaw) >= 0
      ? Number(reportedTotalRaw)
      : null;

  const extractedCount = tracks.length;
  const hitsKnownEmbedCap = extractedCount >= SPOTIFY_EMBED_LIKELY_CAP;
  const shorterThanReported = reportedTotal !== null && extractedCount < reportedTotal;
  const truncated = shorterThanReported || (reportedTotal === null && hitsKnownEmbedCap);
  const complete = !truncated && (reportedTotal === null ? extractedCount > 0 : extractedCount >= reportedTotal);

  const warnings = [];
  if (shorterThanReported) {
    warnings.push(
      `Spotify's public embed only exposed ${extractedCount} of ${reportedTotal} tracks. This playlist is INCOMPLETE. Upload a CSV or JSON export to import all ${reportedTotal} tracks.`
    );
  } else if (hitsKnownEmbedCap && reportedTotal === null) {
    warnings.push(
      `Spotify's public embed returned ${extractedCount} tracks (the typical public embed cap). Larger playlists may be truncated — upload a CSV or JSON export to guarantee all tracks are imported.`
    );
  }

  return {
    provider: 'spotify-public-embed',
    playlistId,
    title,
    artwork,
    tracks,
    extractedCount,
    reportedTotal,
    truncated,
    complete,
    warnings,
    sourceUrl: playlistId ? `https://open.spotify.com/playlist/${playlistId}` : null,
  };
}

/**
 * Fetch public Spotify playlist metadata using only the unauthenticated embed page.
 */
export async function fetchSpotifyPublicPlaylist(rawUrl, { fetchFn = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const playlistId = parseSpotifyPlaylistId(rawUrl);

  const cooldownUntil = EMBED_COOLDOWN.get('open.spotify.com') || 0;
  const remainingSec = Math.ceil((cooldownUntil - Date.now()) / 1000);
  if (remainingSec > 0) {
    throw new ImportError(429, 'Spotify rate limit active. Please wait and try again, or upload CSV/JSON.', remainingSec);
  }

  const embedUrl = `https://open.spotify.com/embed/playlist/${playlistId}`;
  let response;
  let html;
  try {
    response = await fetchFn(embedUrl, {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    html = await response.text();
  } catch {
    throw new ImportError(502, 'Could not reach Spotify public embed. Please try again or upload a CSV/JSON export.');
  }

  if (response.status === 429) {
    const retryAfter = Math.max(1, Number(response.headers?.get?.('retry-after')) || 60);
    EMBED_COOLDOWN.set('open.spotify.com', Date.now() + retryAfter * 1000);
    throw new ImportError(429, 'Spotify rate limited this request. Please try again later or upload CSV/JSON.', retryAfter);
  }
  if (response.status === 404) {
    throw new ImportError(404, 'Spotify playlist not found or it is private. Make sure the playlist is public, or upload CSV/JSON.');
  }
  if (response.status === 403) {
    throw new ImportError(403, 'Spotify denied access to this playlist embed. Please upload a CSV or JSON export instead.');
  }
  if (!response.ok) {
    throw new ImportError(502, `Spotify returned HTTP ${response.status}. Please upload a CSV or JSON export instead.`);
  }

  return extractTracksFromEmbedHtml(html, playlistId);
}

export function resetSpotifyEmbedCooldownForTests() {
  EMBED_COOLDOWN.clear();
}
