import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearArtworkCache,
  getCachedCanonicalSong,
  getVerifiedSongArtwork,
  invalidateArtworkCache,
  isStrictCanonicalMatch,
  isValidSongArtworkUrl,
  needsCanonicalArtworkResolution,
  resolveCanonicalSong,
  sanitizeSongForImmediateDisplay,
} from './artworkResolver';

const VEDALAM_ART = 'https://c.saavncdn.com/323/Vedalam-Tamil-2015-20260120201356-500x500.jpg';
const BANGERS_ART = 'https://c.saavncdn.com/999/Anirudh-Certified-Bangers-500x500.jpg';
const MASTER_ART = 'https://c.saavncdn.com/111/Master-500x500.jpg';

describe('artworkResolver — single source of truth', () => {
  beforeEach(() => {
    clearArtworkCache();
  });

  it('rejects compilation/collection covers, artist images, and Unsplash placeholders', () => {
    expect(isValidSongArtworkUrl('')).toBe(false);
    expect(isValidSongArtworkUrl('https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500')).toBe(false);
    expect(isValidSongArtworkUrl('https://c.saavncdn.com/artists/Anirudh_Ravichander_003_500x500.jpg')).toBe(false);
    expect(isValidSongArtworkUrl(VEDALAM_ART)).toBe(true);

    const aalumaFromCollection = {
      id: 'saavn_aaluma_1',
      title: 'Aaluma Doluma',
      artist: 'Anirudh Ravichander',
      album: 'Anirudh Certified Bangers',
      image: BANGERS_ART,
    };
    expect(getVerifiedSongArtwork(aalumaFromCollection)).toBeNull();
    expect(sanitizeSongForImmediateDisplay(aalumaFromCollection).image).toBeNull();
  });

  it('resolves canonical artwork and artist on first playback of a Radio/Discovery track', async () => {
    const radioSong = {
      id: 'saavn_aaluma_1',
      title: 'Aaluma Doluma',
      artist: 'Anirudh Ravichander',
      album: 'Anirudh Certified Bangers',
      duration: 258,
      image: BANGERS_ART,
    };
    const canonical = {
      id: 'saavn_aaluma_1',
      title: 'Aaluma Doluma',
      artist: 'Anirudh Ravichander, Badshah, G. Rokesh',
      singers: 'Anirudh Ravichander, Badshah',
      album: 'Vedalam',
      duration: 258,
      image: VEDALAM_ART,
    };

    const fetchSongById = vi.fn().mockResolvedValue(canonical);
    const { song, resolved } = await resolveCanonicalSong(radioSong, {
      fetchSongById,
      searchSongs: vi.fn(),
    });

    expect(resolved).toBe(true);
    expect(song.image).toBe(VEDALAM_ART);
    expect(song.album).toBe('Vedalam');
    expect(song.artist).toContain('Badshah');
    expect(getCachedCanonicalSong(radioSong)?.image).toBe(VEDALAM_ART);
  });

  it('keeps distinct artwork when switching between two songs and after reload restoration', async () => {
    const s1 = { id: 's1', title: 'Aaluma Doluma', artist: 'Anirudh Ravichander, Badshah', album: 'Vedalam', duration: 258, image: VEDALAM_ART };
    const s2 = { id: 's2', title: 'Vaathi Coming', artist: 'Anirudh Ravichander', album: 'Master', duration: 228, image: MASTER_ART };

    await resolveCanonicalSong(s1);
    await resolveCanonicalSong(s2);

    expect(sanitizeSongForImmediateDisplay({ id: 's1', title: 'Aaluma Doluma', image: null }).image).toBe(VEDALAM_ART);
    expect(sanitizeSongForImmediateDisplay({ id: 's2', title: 'Vaathi Coming', image: null }).image).toBe(MASTER_ART);
  });

  it('rejects loosely matching title from a different song/artist', () => {
    const target = {
      id: 's1',
      title: 'Vennilave Vennilave',
      artist: 'Hariharan, Sadhana Sargam',
      album: 'Minsara Kanavu',
      duration: 310,
      language: 'tamil',
    };
    const wrongSong = {
      id: 's_other',
      title: 'Vennilave',
      artist: 'Different Singer',
      album: 'Different Movie',
      duration: 190,
      language: 'tamil',
      image: MASTER_ART,
    };
    expect(isStrictCanonicalMatch(target, wrongSong)).toBe(false);
  });

  it('handles missing artwork and provider failures gracefully without inventing artwork', async () => {
    const missing = {
      id: 's_missing',
      title: 'Rare Track',
      artist: 'Unknown artist',
      album: '',
      image: '',
    };
    expect(needsCanonicalArtworkResolution(missing)).toBe(true);

    const { song, resolved } = await resolveCanonicalSong(missing, {
      fetchSongById: vi.fn().mockRejectedValue(new Error('network error')),
      searchSongs: vi.fn().mockResolvedValue([]),
    });
    expect(resolved).toBe(false);
    expect(song.image).toBeNull();
  });

  it('deduplicates concurrent artwork requests for the same track and supports cache invalidation', async () => {
    const track = {
      id: 's_concurrent',
      title: 'Aaluma Doluma',
      artist: 'Anirudh Ravichander',
      album: 'Anirudh Certified Bangers',
      duration: 258,
      image: BANGERS_ART,
    };
    const fetchSongById = vi.fn().mockResolvedValue({
      id: 's_concurrent',
      title: 'Aaluma Doluma',
      artist: 'Anirudh Ravichander, Badshah',
      album: 'Vedalam',
      duration: 258,
      image: VEDALAM_ART,
    });

    const [r1, r2] = await Promise.all([
      resolveCanonicalSong(track, { fetchSongById, searchSongs: vi.fn() }),
      resolveCanonicalSong(track, { fetchSongById, searchSongs: vi.fn() }),
    ]);

    expect(fetchSongById).toHaveBeenCalledTimes(1);
    expect(r1.song.image).toBe(VEDALAM_ART);
    expect(r2.song.image).toBe(VEDALAM_ART);

    invalidateArtworkCache('s_concurrent');
    expect(getCachedCanonicalSong(track)).toBeNull();
  });
});
