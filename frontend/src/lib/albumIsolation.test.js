import { describe, it, expect } from 'vitest';
import { isCompilationAlbumName, resolveMovieAndAlbum } from './songMetadata';
import { getVerifiedSongArtwork } from './artworkResolver';
import { isCompilation, releaseRank } from './songIdentity';
import {
  createQueueState,
  playFromContext,
  playFromSearch,
  belongsToAlbumContext,
  advance,
  setShuffle,
  setRepeat,
  needsRefill,
  getSections,
} from './radioQueue';

const VIDUTHALAI_A = { id: 'v1', title: 'Kaattumalli', artist: 'Ilaiyaraaja', album: 'Viduthalai', albumId: 'album_viduthalai', movie: 'Viduthalai' };
const VIDUTHALAI_B = { id: 'v2', title: 'Onnoda Nadandhaa', artist: 'Dhanush', album: 'Viduthalai', albumId: 'album_viduthalai', movie: 'Viduthalai' };
const VIDUTHALAI_SPARSE = { id: 'v3', title: 'Arutperunjothi', artist: 'Ilaiyaraaja', album: '', albumId: '' };
const KANAA_SONG = { id: 'k1', title: 'Othaiyadi Pathayila', artist: 'Anirudh Ravichander', album: 'Kanaa', albumId: 'album_kanaa', movie: 'Kanaa' };
const AADHAVAN_SONG = { id: 'a1', title: 'Vaarayo Vaarayo', artist: 'Harris Jayaraj', album: 'Aadhavan', albumId: 'album_aadhavan', movie: 'Aadhavan' };
const MADRAS_GIG_SONG = { id: 'm1', title: 'Orasaadha', artist: 'Vivek - Mervin', album: 'Madras Gig', albumId: 'album_madras_gig' };

describe('album isolation & editorial compilation detection', () => {
  it('flags "This is Kaadhal" and similar editorial playlists as compilations', () => {
    expect(isCompilationAlbumName('This is Kaadhal')).toBe(true);
    expect(isCompilationAlbumName('This is Anirudh')).toBe(true);
    expect(isCompilationAlbumName('Thalapathy Vijay Kondattam')).toBe(true);
    expect(isCompilationAlbumName('Viduthalai')).toBe(false);
    expect(isCompilationAlbumName('Viduthalai (Original Motion Picture Soundtrack)')).toBe(false);
    expect(isCompilationAlbumName('Kanaa')).toBe(false);
    expect(isCompilationAlbumName('Aadhavan')).toBe(false);
    expect(isCompilationAlbumName('Madras Gig')).toBe(false);
  });

  it('rejects artwork from "This is Kaadhal" compilation as verified song artwork', () => {
    const compSong = {
      id: 'saavn_ByJJ3nRw',
      title: 'Kaattumalli (From "Viduthalai")',
      album: 'This is Kaadhal',
      image: 'https://c.saavncdn.com/editorial/this-is-kaadhal-500x500.jpg',
    };
    expect(getVerifiedSongArtwork(compSong)).toBeNull();
    const res = resolveMovieAndAlbum({ title: compSong.title, rawAlbum: compSong.album });
    expect(res.movie).toBe('Viduthalai');
  });

  it('belongsToAlbumContext matches canonical albumId and rejects other movie albums', () => {
    expect(belongsToAlbumContext(VIDUTHALAI_A, { id: 'album_viduthalai', label: 'Viduthalai' })).toBe(true);
    expect(belongsToAlbumContext(VIDUTHALAI_B, { id: 'album_viduthalai', label: 'Viduthalai' })).toBe(true);
    expect(belongsToAlbumContext(VIDUTHALAI_SPARSE, { id: 'album_viduthalai', label: 'Viduthalai' })).toBe(true);
    expect(belongsToAlbumContext(KANAA_SONG, { id: 'album_viduthalai', label: 'Viduthalai' })).toBe(false);
    expect(belongsToAlbumContext(AADHAVAN_SONG, { id: 'album_viduthalai', label: 'Viduthalai' })).toBe(false);
    expect(belongsToAlbumContext(MADRAS_GIG_SONG, { id: 'album_viduthalai', label: 'Viduthalai' })).toBe(false);
  });

  it('playFromContext with type="album" excludes cross-album tracks and blocks radio refill', () => {
    const base = createQueueState();
    const state = playFromContext(base, {
      songs: [VIDUTHALAI_A, KANAA_SONG, VIDUTHALAI_B, AADHAVAN_SONG, MADRAS_GIG_SONG],
      index: 0,
      type: 'album',
      id: 'album_viduthalai',
      label: 'Viduthalai',
    });

    expect(state.mode).toBe('context');
    expect(state.context.type).toBe('album');
    expect(state.current.id).toBe('v1');
    expect(state.upcoming.map((e) => e.song.id)).toEqual(['v2']);
    expect(needsRefill(state)).toBe(false);

    const sections = getSections(state);
    expect(sections.contextType).toBe('album');
    expect(sections.contextLabel).toBe('Viduthalai');
    expect(sections.nextFrom.label).toBe('Next from Viduthalai');
  });

  it('shuffle and repeat-all inside an album queue stay strictly within that album', () => {
    let state = playFromContext(createQueueState(), {
      songs: [VIDUTHALAI_A, VIDUTHALAI_B, KANAA_SONG],
      index: 0,
      type: 'album',
      id: 'album_viduthalai',
      label: 'Viduthalai',
    });
    state = setShuffle(state, true, { rng: () => 0.1 });
    state = setRepeat(state, 'all');
    expect(state.upcoming.every((e) => e.song.albumId === 'album_viduthalai')).toBe(true);

    const step1 = advance(state, { reason: 'ended' });
    expect(step1.song.albumId).toBe('album_viduthalai');
    const step2 = advance(step1.state, { reason: 'ended', rng: () => 0.5 });
    expect(step2.song.albumId).toBe('album_viduthalai');
  });

  it('ending an album queue offers radio explicitly instead of silently mixing unrelated albums', () => {
    let state = playFromContext(createQueueState(), {
      songs: [VIDUTHALAI_A, VIDUTHALAI_B],
      index: 1,
      type: 'album',
      id: 'album_viduthalai',
      label: 'Viduthalai',
    });
    const end = advance(state, { reason: 'ended' });
    expect(end.status).toBe('ended');
    expect(end.song).toBeNull();
    expect(end.state.offerRadio).toBe(true);
    expect(end.state.upcoming).toEqual([]);
  });

  it('songIdentity isCompilation flags editorial playlists and preserves genuine movie albums', () => {
    const compilations = [
      'This is Kaadhal',
      'This is Anirudh',
      'All Out 2000s Tamil',
      'Love Of Ilaiyaraaja',
      'Sound Of Kollywood',
      'Thalapathy Vijay Kondattam',
      'Trend Setter Mani Ratnam Hits',
    ];
    for (const album of compilations) {
      expect(isCompilation({ album })).toBe(true);
      expect(releaseRank({ album })).toBe(2);
    }

    const realAlbums = ['Viduthalai', 'Kanaa', 'Aadhavan', 'Master', 'Leo', 'Madras Gig'];
    for (const album of realAlbums) {
      expect(isCompilation({ album })).toBe(false);
      expect(releaseRank({ album })).toBe(0);
    }
  });

  it('radio mode keeps contextType null so player header stays distinct from album mode', () => {
    const state = playFromSearch(createQueueState(), KANAA_SONG);
    const sections = getSections(state);
    expect(state.mode).toBe('radio');
    expect(sections.contextType).toBeNull();
    expect(sections.nextFrom.label).toBe('Next from radio');
  });
});
