import crypto from 'node:crypto';
import { db, usingPostgres, getPrismaClient } from '../prisma/client.js';
import { musicService } from '../services/music/providerManager.js';
import {
  isValidSongId,
  normalizeReason,
  normalizeStatus,
  sanitizeDiagnostics,
  scrubText,
} from '../services/songReports/sanitize.js';
import { getSongReportStore } from '../services/songReports/store.js';

function inferProviderId(songId, resolved) {
  if (resolved?.providerId) return String(resolved.providerId).slice(0, 120);
  if (songId.startsWith('saavn_')) return songId.slice(6);
  if (songId.startsWith('yt_')) return resolved?.videoId || songId.slice(3);
  return songId;
}

async function resolveSongRecord(songId) {
  if (usingPostgres()) {
    try {
      const found = await getPrismaClient().song.findUnique({
        where: { id: songId },
        select: { id: true, title: true, artist: true },
      });
      if (found) return found;
    } catch { /* fall through */ }
  } else if (db.songs?.has(songId)) {
    return db.songs.get(songId);
  }

  try {
    const song = await musicService.getSongById(songId);
    if (song) return song;
  } catch { /* provider may be unavailable offline */ }

  if (songId.startsWith('saavn_') || songId.startsWith('yt_')) {
    return { id: songId, title: null, artist: null };
  }
  return null;
}

export const submitSongReport = async (req, res, next) => {
  try {
    const songId = String(req.params.id || '').trim();
    if (!isValidSongId(songId)) {
      return res.status(400).json({ success: false, message: 'Invalid song ID.' });
    }

    const bodySize = Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8');
    if (bodySize > 24 * 1024) {
      return res.status(413).json({ success: false, message: 'Report payload is too large.' });
    }

    const reason = normalizeReason(req.body?.reason);
    if (!reason) {
      return res.status(400).json({ success: false, message: 'Invalid report reason.' });
    }

    const diagResult = sanitizeDiagnostics(req.body?.diagnostics);
    if (!diagResult.ok) {
      return res.status(400).json({ success: false, message: diagResult.message });
    }

    const resolvedSong = await resolveSongRecord(songId);
    if (!resolvedSong) {
      return res.status(404).json({ success: false, message: 'Song not found.' });
    }

    const userId = req.user?.id || null;
    const rawIp = req.ip || req.socket?.remoteAddress || 'anon';
    const reporterKey = userId || crypto.createHash('sha256').update(String(rawIp)).digest('hex').slice(0, 16);

    const store = getSongReportStore();
    const created = await store.create({
      songId,
      providerId: inferProviderId(songId, resolvedSong),
      songTitle: resolvedSong.title ? scrubText(resolvedSong.title, 200) : null,
      songArtist: resolvedSong.artist ? scrubText(resolvedSong.artist, 200) : null,
      userId,
      reporterKey,
      reason: reason.prisma,
      diagnostics: diagResult.diagnostics,
    });

    if (created.duplicate) {
      return res.status(409).json({
        success: false,
        message: 'You already reported this issue for this song recently.',
      });
    }

    return res.status(201).json({
      success: true,
      report: {
        id: created.report.id,
        songId: created.report.songId,
        reason: created.report.reason,
        status: created.report.status,
        createdAt: created.report.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
};

export const listAdminReports = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const search = String(req.query.search || '').trim();

    let reason = '';
    if (req.query.reason) {
      const r = normalizeReason(req.query.reason);
      if (!r) return res.status(400).json({ success: false, message: 'Invalid reason filter.' });
      reason = r.prisma;
    }

    let status = '';
    if (req.query.status) {
      const s = normalizeStatus(req.query.status);
      if (!s) return res.status(400).json({ success: false, message: 'Invalid status filter.' });
      status = s.prisma;
    }

    const result = await getSongReportStore().list({ page, limit, search, reason, status });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
};

export const getAdminReport = async (req, res, next) => {
  try {
    const report = await getSongReportStore().getById(String(req.params.id || ''));
    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }
    return res.json({ success: true, report });
  } catch (err) {
    return next(err);
  }
};

export const updateAdminReportStatus = async (req, res, next) => {
  try {
    const status = normalizeStatus(req.body?.status);
    if (!status) {
      return res.status(400).json({ success: false, message: 'Invalid report status.' });
    }
    const adminNote = req.body?.adminNote !== undefined ? String(req.body.adminNote) : undefined;
    const updated = await getSongReportStore().updateStatus(String(req.params.id || ''), {
      status: status.prisma,
      adminNote,
    });
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }
    return res.json({ success: true, report: updated });
  } catch (err) {
    return next(err);
  }
};
