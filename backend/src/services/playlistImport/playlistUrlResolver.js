import { randomUUID } from 'node:crypto';
import { parseYouTubeTrackMetadata } from './youtubeMatching.js';

export class ImportError extends Error {
  constructor(status, message, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
export function resolveUrl(raw) {
  if (typeof raw !== 'string') throw new ImportError(400, 'Invalid URL.');
  const uri = /^spotify:playlist:([A-Za-z0-9]{22})$/.exec(raw.trim());
  if (uri) return { provider: 'spotify', id: uri[1] };
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new ImportError(400, 'Invalid URL.');
  }
  if (u.protocol === 'https:' && !u.port && !u.username && !u.password) {
    const id = u.pathname.match(
      /^\/(?:intl-[a-z]+\/)?(?:embed\/|user\/[\w.-]+\/)?playlist\/([a-zA-Z0-9]{22})\/?$/
    )?.[1];
    if (['spotify.link', 'spotify.app.link', 'spoti.fi'].includes(u.hostname))
      throw new ImportError(
        400,
        'Open the short link in Spotify and copy the full open.spotify.com playlist URL.'
      );
    if (u.hostname === 'open.spotify.com' && id)
      return { provider: 'spotify', id };
    if (
      ['music.youtube.com', 'www.youtube.com', 'youtube.com'].includes(
        u.hostname
      ) &&
      u.searchParams.getAll('list').length <= 1 &&
      u.searchParams.getAll('v').length <= 1 &&
      ['/playlist', '/watch'].includes(u.pathname)
    ) {
      const list = u.searchParams.get('list'),
        video = u.searchParams.get('v');
      if (list && /^[\w-]{2,100}$/.test(list))
        return { provider: 'youtube', id: list };
      if (
        list === null &&
        u.pathname === '/watch' &&
        video &&
        /^[\w-]{11}$/.test(video)
      )
        return { provider: 'youtube', id: video, single: true };
    }
  }
  throw new ImportError(
    400,
    'Use a Spotify playlist or a YouTube or YouTube Music playlist or watch link.'
  );
}

// Short-lived, bounded server-side storage. Never put provider tokens in the client.
export function cache(limit, ttl) {
  const entries = new Map();
  return {
    get(key) {
      const entry = entries.get(key);
      if (entry?.expires > Date.now()) return entry.value;
      entries.delete(key);
    },
    set(key, value, ms = ttl) {
      entries.delete(key);
      if (entries.size >= limit) entries.delete(entries.keys().next().value);
      entries.set(key, { value, expires: Date.now() + ms });
      return value;
    },
    take(key) {
      const value = this.get(key);
      entries.delete(key);
      return value;
    },
  };
}
const TRACK_LIMIT = 500;
const setting = (value) => (value && !/\s/.test(value) ? value : undefined);
function validCallback(value) {
  try {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search &&
      url.pathname === '/api/playlists/import/spotify/callback' &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' &&
          ['127.0.0.1', '[::1]'].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}

// Optional features must never prevent CSV imports or playback from starting.
export function importConfigWarnings(env = process.env) {
  const warnings = [];
  const id = setting(env.SPOTIFY_CLIENT_ID);
  if (
    !setting(env.SPOTIFY_CLIENT_BASIC) &&
    !(id && setting(env.SPOTIFY_CLIENT_SECRET))
  )
    warnings.push(
      'Spotify import needs SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.'
    );
  if (!id || !validCallback(env.SPOTIFY_REDIRECT_URI))
    warnings.push(
      'Spotify account connection needs SPOTIFY_CLIENT_ID and a valid SPOTIFY_REDIRECT_URI ending in /api/playlists/import/spotify/callback.'
    );
  if (!setting(env.YOUTUBE_DATA_API_KEY))
    warnings.push('YouTube playlist import needs YOUTUBE_DATA_API_KEY.');
  return warnings;
}

const cooldown = new Map();
async function request(url, options = {}) {
  const host = new URL(url).hostname;
  const remaining = Math.ceil(((cooldown.get(host) || 0) - Date.now()) / 1000);
  if (remaining > 0)
    throw new ImportError(
      429,
      'Provider rate limit reached. Try again later.',
      remaining
    );
  let response, data;
  try {
    response = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    data = await response.json().catch(() => null);
  } catch {
    throw new ImportError(502, 'The music service did not respond. Try again.');
  }
  if (
    response.status === 429 ||
    /quota|rateLimit|dailyLimit/i.test(data?.error?.errors?.[0]?.reason)
  ) {
    const seconds = Math.max(
      1,
      Number(response.headers.get('retry-after')) || 60
    );
    cooldown.set(host, Date.now() + seconds * 1000);
    throw new ImportError(
      429,
      'Provider quota or rate limit reached. Try again later.',
      seconds
    );
  }
  if (host === 'accounts.spotify.com' && !response.ok)
    throw new ImportError(
      403,
      'Spotify did not authorize this app. Check the app credentials or reconnect.'
    );
  if (host === 'api.spotify.com' && [401, 403, 404].includes(response.status))
    throw new ImportError(
      response.status === 404 ? 404 : 403,
      'Spotify could not share this playlist with TamilTune. Even public playlists can be restricted by app access or ownership.'
    );
  if (
    host === 'www.googleapis.com' &&
    [400, 401, 403].includes(response.status)
  )
    throw new ImportError(
      403,
      'YouTube denied this request. Check API key access and playlist privacy.'
    );
  if (!response.ok || !data)
    throw new ImportError(
      response.status === 404 ? 404 : response.status < 500 ? 403 : 502,
      'Playlist unavailable. Check privacy, account permissions and developer API access.'
    );
  return data;
}
const pairs = cache(200, 120000);
const states = cache(200, 600000),
  tokens = cache(200, 600000);
function spotifyCredentials() {
  const id = setting(process.env.SPOTIFY_CLIENT_ID),
    secret = setting(process.env.SPOTIFY_CLIENT_SECRET);
  // Proxy-backed secrets must reach the allowlisted HTTPS header verbatim.
  // Encoding a placeholder locally would prevent secret substitution.
  const basic =
    setting(process.env.SPOTIFY_CLIENT_BASIC) ||
    (id && secret && Buffer.from(id + ':' + secret).toString('base64'));
  if (!basic)
    throw new ImportError(503, 'Spotify credentials are not configured.');
  return { id, basic };
}
async function spotifyToken(params) {
  const { basic } = spotifyCredentials();
  const result = await request('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + basic,
    },
    body: new URLSearchParams(params),
  });
  if (!result.access_token)
    throw new ImportError(403, 'Spotify authorization failed.');
  return result;
}
export function connectSpotify(userId) {
  const { id } = spotifyCredentials(),
    redirect_uri = process.env.SPOTIFY_REDIRECT_URI;
  if (!id)
    throw new ImportError(503, 'Spotify OAuth client ID is not configured.');
  if (!validCallback(redirect_uri))
    throw new ImportError(
      503,
      'Spotify OAuth redirect URI is missing or invalid.'
    );
  const state = randomUUID();
  states.set(state, userId);
  return (
    'https://accounts.spotify.com/authorize?' +
    new URLSearchParams({
      client_id: id,
      response_type: 'code',
      redirect_uri,
      state,
      scope: 'playlist-read-private playlist-read-collaborative',
      show_dialog: 'true',
    })
  );
}
export async function finishSpotify({ state, code }) {
  const userId = states.take(state);
  if (!userId || typeof code !== 'string' || !code)
    throw new ImportError(400, 'Spotify authorization cancelled or expired.');
  const result = await spotifyToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: process.env.SPOTIFY_REDIRECT_URI,
  });
  if (!result.scope?.split(' ').includes('playlist-read-private'))
    throw new ImportError(403, 'Private playlist permission was not granted.');
  const pin = randomUUID().replaceAll('-', '').slice(0, 12);
  pairs.set(userId + ':' + pin, result.access_token);
  return pin;
}
export function pairSpotify(userId, pin) {
  const token = pairs.take(userId + ':' + pin);
  if (!token) throw new ImportError(403, 'Invalid or expired connection code.');
  tokens.set(userId, token);
}
async function spotify({ id }, userId, connected) {
  spotifyCredentials();
  let token = tokens.get(connected ? userId : 'app');
  if (!token) {
    if (connected)
      throw new ImportError(
        403,
        'Complete Spotify authorization first or reconnect.'
      );
    const result = await spotifyToken({ grant_type: 'client_credentials' });
    token = tokens.set(
      'app',
      result.access_token,
      (result.expires_in - 60) * 1000
    );
  }
  const get = (path) =>
    request('https://api.spotify.com/v1/playlists/' + id + path, {
      headers: { Authorization: 'Bearer ' + token },
    });
  const meta = await get('');
  if (meta.public !== true && !connected)
    throw new ImportError(403, 'Connect Spotify to read a private playlist.');
  const tracks = [];
  for (let offset = 0; ; ) {
    const page = await get('/items?limit=50&offset=' + offset).catch(
      (error) => {
        // The playlist may be visible while its items are restricted. Keep only
        // display fields, never a partial track list or provider error payload.
        if (error instanceof ImportError)
          error.playlist = {
            provider: 'spotify',
            title: meta.name,
            image: meta.images?.[0]?.url,
          };
        throw error;
      }
    );
    if (!Array.isArray(page.items) || (!page.items.length && page.next))
      throw new ImportError(502, 'Invalid Spotify page.');
    for (const row of page.items) {
      const t = row?.item ?? row?.track;
      const sourceId = t?.id;
      tracks.push({
        sourceId,
        title: t?.name || 'Unavailable track',
        artist: t?.artists?.map((a) => a.name).join(', ') || '',
        album: t?.album?.name,
        image: t?.album?.images?.[0]?.url,
        duration: t?.duration_ms / 1000 || 0,
        url: sourceId ? 'https://open.spotify.com/track/' + sourceId : null,
        unavailable:
          !sourceId ||
          !t.name ||
          t.type !== 'track' ||
          !!t.is_local ||
          !!row.is_local ||
          t.is_playable === false ||
          !!t.restrictions?.reason,
      });
    }
    if (tracks.length >= TRACK_LIMIT)
      return {
        title: meta.name,
        image: meta.images?.[0]?.url,
        tracks: tracks.slice(0, TRACK_LIMIT),
        truncated: tracks.length > TRACK_LIMIT || !!page.next,
      };
    if (!page.next) break;
    offset += page.items.length;
  }
  return { title: meta.name, image: meta.images?.[0]?.url, tracks };
}
const thumbnail = (s) =>
  s?.thumbnails?.high?.url || s?.thumbnails?.default?.url;
async function youtube({ id, single }) {
  const key = setting(process.env.YOUTUBE_DATA_API_KEY);
  if (!key)
    throw new ImportError(503, 'YouTube Data API key is not configured.');
  const get = (path, params) =>
    request(
      'https://www.googleapis.com/youtube/v3/' +
        path +
        '?' +
        new URLSearchParams({ part: 'snippet,status', ...params }),
      { headers: { 'X-Goog-Api-Key': key } }
    );
  const meta = (await get(single ? 'videos' : 'playlists', { id })).items?.[0];
  if (!meta || meta.status?.privacyStatus === 'private')
    throw new ImportError(
      404,
      'YouTube playlist or video is private or unavailable.'
    );
  const tracks = [],
    seen = new Set();
  let pageToken = '';
  do {
    if (seen.size >= 200 || seen.has(pageToken))
      throw new ImportError(502, 'Invalid YouTube pagination.');
    seen.add(pageToken);
    const page = single
      ? { items: [meta] }
      : await get('playlistItems', {
          playlistId: id,
          maxResults: 50,
          pageToken,
        });
    if (!Array.isArray(page.items))
      throw new ImportError(502, 'Invalid YouTube page.');
    for (const item of page.items) {
      const s = item?.snippet,
        sourceId = single ? id : s?.resourceId?.videoId;
      const rawTitle = s?.title || 'Unavailable video';
      const channel = s?.videoOwnerChannelTitle || s?.channelTitle || '';
      const unavailable =
        !sourceId ||
        !s?.title ||
        item?.status?.privacyStatus === 'private' ||
        /^\[?(deleted|private)\s+video\]?$/i.test(s.title);
      const parsed = unavailable
        ? { title: rawTitle, artist: '', album: '', channel }
        : parseYouTubeTrackMetadata({
            rawTitle,
            channel,
            artist: s?.videoOwnerChannelTitle || (single ? s?.channelTitle : '') || '',
          });
      tracks.push({
        sourceId,
        title: parsed.title,
        rawTitle,
        alternateTitle: parsed.alternateTitle || undefined,
        channel,
        artist: parsed.artist,
        album: parsed.album || undefined,
        language: parsed.language || undefined,
        image: thumbnail(s),
        url: sourceId ? 'https://music.youtube.com/watch?v=' + sourceId : null,
        unavailable,
      });
    }
    if (tracks.length >= TRACK_LIMIT)
      return {
        title: meta.snippet.title,
        image: thumbnail(meta.snippet),
        tracks: tracks.slice(0, TRACK_LIMIT),
        truncated: tracks.length > TRACK_LIMIT || !!page.nextPageToken,
      };
    pageToken = page.nextPageToken;
  } while (pageToken);
  return { title: meta.snippet.title, image: thumbnail(meta.snippet), tracks };
}
export async function readPlaylist(source, userId, connected) {
  const data = await (source.provider === 'spotify'
    ? spotify(source, userId, connected)
    : youtube(source));
  if (typeof data.title !== 'string' || !data.title.trim())
    throw new ImportError(502, 'Playlist metadata unavailable.');
  if (!data.tracks.length) throw new ImportError(422, 'The playlist is empty.');
  const playlistUrl =
    source.provider === 'spotify'
      ? 'https://open.spotify.com/playlist/' + source.id
      : 'https://music.youtube.com/' +
        (source.single ? 'watch?v=' : 'playlist?list=') +
        source.id;
  return { ...data, provider: source.provider, playlistUrl };
}
