import { isNativeApp } from '../lib/platform';

// Where the Android app can be downloaded (published by the "Android release APK" workflow). Change it here (or set VITE_APK_URL in Vercel) if the file moves.
export const APK_URL = import.meta.env.VITE_APK_URL || 'https://github.com/Deepak-G-T/tamiltunes/releases/latest/download/app-release.apk';
export const RELEASES_URL = 'https://github.com/Deepak-G-T/tamiltunes/releases/latest';

// The website calls its own `/api` (Vercel forwards it to Render). The native app is served from https://localhost, so `/api` would point at the
// phone: it must call the Render server directly (that server allows https://localhost and capacitor://localhost through CORS_ORIGIN).
export const NATIVE_API_URL = 'https://tamiltunes-backend.onrender.com/api';
export const SITE_URL = 'https://frontend-eosin-five-11.vercel.app';
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || (isNativeApp() ? NATIVE_API_URL : '/api');

export function resolveReleaseChannel({
  channelEnv = import.meta.env.VITE_RELEASE_CHANNEL,
  stagingUpdatesFlag = import.meta.env.VITE_STAGING_UPDATES,
  apiBaseUrl = API_BASE_URL,
} = {}) {
  const explicit = String(channelEnv || '').trim().toLowerCase();
  if (explicit === 'staging' || explicit === 'production') return explicit;
  if (String(stagingUpdatesFlag || '').trim().toLowerCase() === 'true') return 'staging';
  if (String(apiBaseUrl || '').includes('tamiltune-ai-backend-staging')) return 'staging';
  return 'production';
}

export const RELEASE_CHANNEL = resolveReleaseChannel();
export const IS_STAGING_BUILD = RELEASE_CHANNEL === 'staging';
