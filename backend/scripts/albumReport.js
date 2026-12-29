/**
 * Canonical Album Report Script
 * Evaluates 100 varied Tamil songs against live provider + iTunes cross-check,
 * prints counts of verified, unverified, conflict, and single, lists every conflict
 * with both candidates, reports provider calls used, and saves to audit/album_report.txt.
 *
 * Usage:
 *   MUSIC_PROVIDER=jiosaavn node backend/scripts/albumReport.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { musicService } from '../src/services/music/providerManager.js';
import { isTamilTrack } from '../src/services/recommendation/retrieval.js';
import {
  resolveCanonicalAlbum,
  verifyAlbumTracksLazy,
  normalizeFilmName,
} from '../src/services/albums/canonicalAlbum.js';
import { lookupItunesAlbum } from '../src/services/albums/itunesCrossCheck.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPORT_PATH = process.env.ALBUM_REPORT_OUT
  ? path.resolve(process.cwd(), process.env.ALBUM_REPORT_OUT)
  : path.resolve(__dirname, '../../audit/album_report.txt');

const SEED_QUERIES = [
  'Naa Ready Leo',
  'Hukum Jailer',
  'Vaathi Coming Master',
  'Pathala Pathala Vikram',
  'Aalaporaan Thamizhan Mersal',
  'Munbe Vaa Sillunu Oru Kaadhal',
  'Vennilave Vennilave Minsara Kanavu',
  'Ninnukori Varanam Agni Natchathiram',
  'Thenpandi Cheemayile Nayagan',
  'Raja Raja Chozhan Mouna Raagam',
  'Enjoy Enjaami Dhee',
  'Katchi Sera Sai Abhyankkar',
  'Vaseegara Minnale',
  'Kanmani Anbodu Gunaa',
  'Pudhu Vellai Mazhai Roja',
  'Nenjukkul Peidhidum Vaaranam Aayiram',
  'Rowdy Baby Maari 2',
  'Arabic Kuthu Beast',
  'Sundari Kannal Thalapathi',
  'Maruvaarthai Enai Noki Paayum Thota',
];

async function collect100Songs(provider) {
  const byId = new Map();
  let providerCalls = 0;

  try {
    const feed = await provider.getHomeFeed();
    providerCalls += 1;
    if (feed && typeof feed === 'object') {
      for (const arr of Object.values(feed)) {
        if (!Array.isArray(arr)) continue;
        for (const s of arr) {
          if (s?.id && isTamilTrack(s) && !byId.has(s.id)) byId.set(s.id, s);
        }
      }
    }
  } catch { /* continue to queries */ }

  for (const q of SEED_QUERIES) {
    if (byId.size >= 100) break;
    try {
      const res = await provider.search(q, 'songs');
      providerCalls += 1;
      for (const s of res?.songs || []) {
        if (s?.id && isTamilTrack(s) && !byId.has(s.id)) {
          byId.set(s.id, s);
          if (byId.size >= 100) break;
        }
      }
    } catch { /* continue */ }
  }

  return { songs: Array.from(byId.values()).slice(0, 100), providerCalls };
}

async function main() {
  if (!process.env.MUSIC_PROVIDER) {
    musicService.setProvider('jiosaavn');
  }

  const { songs, providerCalls: collectCalls } = await collect100Songs(musicService);
  let providerCalls = collectCalls;
  let itunesCalls = 0;

  // Deduplicate album searches by normalized album name
  const albumSearchCache = new Map();
  const candidatesBySong = new Map();
  const uniqueAlbumsToVerify = new Map();

  for (const song of songs) {
    const q = normalizeFilmName(song.album || '') || song.album || song.title;
    let cands = albumSearchCache.get(q);
    if (!cands) {
      try {
        const res = await musicService.search(q, 'albums');
        providerCalls += 1;
        cands = (res?.albums || res?.songs || []).slice(0, 4).map((a) => ({
          albumId: a.id || a.albumId || null,
          albumName: a.title || a.name || a.album || song.album || '',
          year: a.year || song.year || null,
          label: a.label || '',
          language: a.language || song.language || 'tamil',
          artwork: a.image || song.image || null,
        }));
      } catch {
        cands = [];
      }
      if (cands.length === 0 && song.album) {
        cands = [{
          albumId: song.albumId || null,
          albumName: song.album,
          year: song.year || null,
          label: song.label || '',
          language: song.language || 'tamil',
          artwork: song.image || null,
        }];
      }
      albumSearchCache.set(q, cands);
      for (const c of cands) {
        if (c.albumId && !uniqueAlbumsToVerify.has(c.albumId)) {
          uniqueAlbumsToVerify.set(c.albumId, c);
        }
      }
    }
    candidatesBySong.set(song.id, cands);
  }

  // Lazy track-list verification in batches of max 10
  const albumList = Array.from(uniqueAlbumsToVerify.values());
  const verifiedTracksMap = new Map();
  for (let i = 0; i < albumList.length; i += 10) {
    const batch = albumList.slice(i, i + 10);
    const tlRes = await verifyAlbumTracksLazy({
      albums: batch,
      provider: musicService,
      maxPerBatch: 10,
      rateLimitMs: 40,
    });
    providerCalls += tlRes.providerCalls;
    for (const v of tlRes.verified) {
      verifiedTracksMap.set(v.albumId, v);
    }
  }

  const counts = { verified: 0, unverified: 0, conflict: 0, single: 0 };
  const conflictCauses = { film_name_mismatch: 0, no_candidates: 0, compilation_only: 0 };
  const conflicts = [];

  for (const song of songs) {
    const rawCands = candidatesBySong.get(song.id) || [];
    const enrichedCands = rawCands.map((c) => (c.albumId && verifiedTracksMap.has(c.albumId) ? verifiedTracksMap.get(c.albumId) : c));

    let itunesMatch = { matched: false };
    try {
      itunesMatch = await lookupItunesAlbum(song);
      if (!itunesMatch.cached) itunesCalls += 1;
    } catch { /* neutral */ }

    const resolved = resolveCanonicalAlbum(song, enrichedCands, { itunesMatch });
    counts[resolved.status] = (counts[resolved.status] || 0) + 1;

    if (resolved.status === 'conflict') {
      let cause = resolved.conflictCause || 'film_name_mismatch';
      if (rawCands.length === 0) cause = 'no_candidates';
      else if (resolved.reasons?.includes('compilation_only')) cause = 'compilation_only';
      conflictCauses[cause] = (conflictCauses[cause] || 0) + 1;

      conflicts.push({
        songId: song.id,
        title: song.title,
        artist: song.artist || song.singers || '',
        cause,
        primary: {
          albumId: resolved.albumId,
          albumName: resolved.albumName,
          filmName: resolved.filmName,
          year: resolved.year,
        },
        itunes: resolved.conflictCandidate,
        reasons: resolved.reasons,
      });
    }
  }

  const providerName = musicService.activeProviderName || process.env.MUSIC_PROVIDER || 'jiosaavn';
  const callsPerSong = (providerCalls / (songs.length || 1)).toFixed(2);
  const lines = [
    'TamilTune Canonical Album Report',
    `Provider: ${providerName}`,
    `Songs evaluated: ${songs.length}`,
    `Verified: ${counts.verified}`,
    `Unverified: ${counts.unverified}`,
    `Conflict: ${counts.conflict}`,
    `Single: ${counts.single}`,
    `Provider calls used: ${providerCalls}`,
    `Provider calls per song: ${callsPerSong}`,
    `iTunes calls used: ${itunesCalls}`,
    `Conflicts by cause: film_name_mismatch=${conflictCauses.film_name_mismatch}, no_candidates=${conflictCauses.no_candidates}, compilation_only=${conflictCauses.compilation_only}`,
    '',
    `=== CONFLICTS (${conflicts.length}) ===`,
  ];

  for (const c of conflicts) {
    lines.push(
      `- [${c.songId}] "${c.title}" (${c.artist})\n` +
      `    Primary: album="${c.primary.albumName}" film="${c.primary.filmName}" year=${c.primary.year || '-'}\n` +
      `    iTunes:  album="${c.itunes?.albumName}" film="${c.itunes?.filmName}" year=${c.itunes?.year || '-'}\n` +
      `    Reasons: ${c.reasons.join(', ')}`
    );
  }

  const reportText = lines.join('\n') + '\n';
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, reportText, 'utf8');
  console.log(reportText);
}

main().catch((err) => {
  console.error('albumReport failed:', err.message);
  process.exit(1);
});
