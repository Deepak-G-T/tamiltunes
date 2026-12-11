// Onboarding picker: pure helpers (no network, no React). The choices come from the server (a fixed list); the rules are here so they can be tested.

export const LANGUAGE_STORAGE_KEY = 'tt_languages';
export const DEFAULT_LANGUAGES = ['tamil'];
export const LANGUAGE_CHOICES = [
  { id: 'tamil', label: 'Tamil' },
  { id: 'telugu', label: 'Telugu' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'malayalam', label: 'Malayalam' },
  { id: 'kannada', label: 'Kannada' },
  { id: 'english', label: 'English' },
];

export function getPreferredLanguages(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try {
    const raw = storage?.getItem?.(LANGUAGE_STORAGE_KEY);
    if (!raw) return [...DEFAULT_LANGUAGES];
    const parsed = JSON.parse(raw);
    const valid = new Set(LANGUAGE_CHOICES.map((l) => l.id));
    const clean = Array.isArray(parsed) ? [...new Set(parsed.filter((l) => valid.has(l)))] : [];
    return clean.length ? clean : [...DEFAULT_LANGUAGES];
  } catch {
    return [...DEFAULT_LANGUAGES];
  }
}

export function setPreferredLanguages(langs, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  const valid = new Set(LANGUAGE_CHOICES.map((l) => l.id));
  const clean = Array.isArray(langs) ? [...new Set(langs.filter((l) => valid.has(l)))] : [];
  const next = clean.length ? clean : [...DEFAULT_LANGUAGES];
  try {
    storage?.setItem?.(LANGUAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota / unavailable localStorage
  }
  return next;
}

export const STEPS = [
  { id: 'artists', title: 'Who do you love to hear?', hint: 'Pick a few singers. This shapes your first Daily Mixes.' },
  { id: 'composers', title: 'Which music directors?', hint: 'Whose music do you play again and again?' },
  { id: 'eras', title: 'Which eras?', hint: 'Pick the decades you like most.' },
  { id: 'languages', title: 'Which languages?', hint: 'Pick the languages for your Daily Mixes, Home and autoplay.' },
];
export const RECOMMENDED = 3; // we suggest at least this many singers; it is never forced

/** Add or remove one choice. At the limit nothing more is added. @returns {{ list: string[], atLimit: boolean }} */
export function toggleChoice(list, value, max) {
  const has = list.includes(value);
  if (has) return { list: list.filter((v) => v !== value), atLimit: false };
  if (list.length >= max) return { list, atLimit: true };
  return { list: [...list, value], atLimit: list.length + 1 >= max };
}

/** What gets saved. Anything the server did not offer is dropped, so a stale list never produces a 400. */
export function picksPayload(picks, options) {
  const keep = (list, allowed) => (list || []).filter((v) => allowed.includes(v));
  const out = {
    artists: keep(picks.artists, options.artists || []),
    composers: keep(picks.composers, options.composers || []),
    eras: keep(picks.eras, (options.eras || []).map((e) => e.id)),
  };
  if (Array.isArray(options.languages)) {
    const langs = keep(picks.languages, options.languages.map((l) => l.id));
    out.languages = langs.length ? langs : [...DEFAULT_LANGUAGES];
  }
  return out;
}

export const totalPicks = (picks) => (picks.artists?.length || 0) + (picks.composers?.length || 0) + (picks.eras?.length || 0);

/** Should the app take the person to the picker now? Once per browser session, never while they are already there or in the middle of something else. */
export function shouldOpenPicker({ shouldOnboard, pathname, askedThisSession }) {
  return Boolean(shouldOnboard) && !askedThisSession && !String(pathname || '').startsWith('/welcome') && !String(pathname || '').startsWith('/wrapped');
}

export const stepProgress = (index, total) => `${index + 1} of ${total}`;

export const PLAYER_STYLE_STORAGE_KEY = 'tt_player_style_v2';
export const DEFAULT_PLAYER_STYLE = 'artwork';
export const PLAYER_STYLE_CHOICES = [
  { id: 'artwork', label: 'Big Artwork', hint: 'Clean full-size album cover' },
  { id: 'vinyl', label: 'Vinyl Stage', hint: 'Spinning record, grooves, and tonearm' },
  { id: 'cassette', label: 'Cassette Deck', hint: 'Retro tape reels that wind as you play' },
  { id: 'classic', label: 'Classic', hint: 'Original cover card layout' },
];

const VALID_PLAYER_STYLES = new Set(['artwork', 'vinyl', 'cassette', 'classic']);

export function getPreferredPlayerStyle(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try {
    const raw = storage?.getItem?.(PLAYER_STYLE_STORAGE_KEY);
    if (VALID_PLAYER_STYLES.has(raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_PLAYER_STYLE;
}

export function setPreferredPlayerStyle(style, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  const next = VALID_PLAYER_STYLES.has(style) ? style : DEFAULT_PLAYER_STYLE;
  try {
    storage?.setItem?.(PLAYER_STYLE_STORAGE_KEY, next);
  } catch {
    // Ignore storage errors
  }
  return next;
}
