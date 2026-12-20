import crypto from 'node:crypto';
import { usingPostgres, getPrismaClient } from '../../prisma/client.js';
import { REASON_FROM_ENUM, STATUS_FROM_ENUM, scrubText } from './sanitize.js';

const DUPLICATE_WINDOW_MS = 15 * 60 * 1000;

function presentReport(row, songReportCount = 1) {
  if (!row) return null;
  return {
    id: row.id,
    songId: row.songId,
    providerId: row.providerId ?? null,
    songTitle: row.songTitle ?? null,
    songArtist: row.songArtist ?? null,
    reason: REASON_FROM_ENUM[row.reason] || row.reason,
    status: STATUS_FROM_ENUM[row.status] || row.status,
    diagnostics: row.diagnostics ?? null,
    adminNote: row.adminNote ?? null,
    resolvedAt: row.resolvedAt ? new Date(row.resolvedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt || row.createdAt).toISOString(),
    songReportCount,
  };
}

export function createMemoryReportStore() {
  const items = [];
  const recentKeys = new Map(); // `${songId}:${reason}:${reporterKey}` -> timestamp

  return {
    kind: 'memory',
    async create({ songId, providerId, songTitle, songArtist, userId, reporterKey, reason, diagnostics }) {
      const now = Date.now();
      const dedupeKey = `${songId}:${reason}:${reporterKey}`;
      const last = recentKeys.get(dedupeKey);
      if (last && now - last < DUPLICATE_WINDOW_MS) {
        return { duplicate: true };
      }
      recentKeys.set(dedupeKey, now);

      const row = {
        id: crypto.randomUUID(),
        songId,
        providerId: providerId || null,
        songTitle: songTitle || null,
        songArtist: songArtist || null,
        userId: userId || null,
        reason,
        diagnostics: diagnostics ?? null,
        status: 'PENDING',
        adminNote: null,
        resolvedAt: null,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      };
      items.unshift(row);
      const count = items.filter((r) => r.songId === songId).length;
      return { duplicate: false, report: presentReport(row, count) };
    },

    async list({ page = 1, limit = 20, search = '', reason = '', status = '' } = {}) {
      const q = String(search || '').trim().toLowerCase();
      const counts = new Map();
      for (const r of items) {
        counts.set(r.songId, (counts.get(r.songId) || 0) + 1);
      }
      const filtered = items.filter((r) => {
        if (reason && r.reason !== reason) return false;
        if (status && r.status !== status) return false;
        if (q) {
          const hay = `${r.songId} ${r.songTitle || ''} ${r.songArtist || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const offset = (page - 1) * limit;
      const slice = filtered.slice(offset, offset + limit).map((r) => presentReport(r, counts.get(r.songId) || 1));
      return { items: slice, total, page, limit, totalPages };
    },

    async getById(id) {
      const row = items.find((r) => r.id === id);
      if (!row) return null;
      const count = items.filter((r) => r.songId === row.songId).length;
      return presentReport(row, count);
    },

    async updateStatus(id, { status, adminNote }) {
      const row = items.find((r) => r.id === id);
      if (!row) return null;
      row.status = status;
      if (adminNote !== undefined) {
        row.adminNote = adminNote ? scrubText(adminNote, 500) : null;
      }
      row.resolvedAt = status === 'RESOLVED' || status === 'REJECTED' ? new Date() : null;
      row.updatedAt = new Date();
      const count = items.filter((r) => r.songId === row.songId).length;
      return presentReport(row, count);
    },
  };
}

export function createPrismaReportStore(prisma = getPrismaClient()) {
  const recentKeys = new Map();

  return {
    kind: 'prisma',
    async create({ songId, providerId, songTitle, songArtist, userId, reporterKey, reason, diagnostics }) {
      const now = Date.now();
      const dedupeKey = `${songId}:${reason}:${reporterKey}`;
      const last = recentKeys.get(dedupeKey);
      if (last && now - last < DUPLICATE_WINDOW_MS) {
        return { duplicate: true };
      }

      if (userId) {
        const since = new Date(now - DUPLICATE_WINDOW_MS);
        const existing = await prisma.songReport.findFirst({
          where: { songId, reason, userId, createdAt: { gte: since } },
          select: { id: true },
        });
        if (existing) {
          recentKeys.set(dedupeKey, now);
          return { duplicate: true };
        }
      }

      recentKeys.set(dedupeKey, now);
      const row = await prisma.songReport.create({
        data: {
          songId,
          providerId: providerId || null,
          songTitle: songTitle || null,
          songArtist: songArtist || null,
          userId: userId || null,
          reason,
          diagnostics: diagnostics ?? undefined,
          status: 'PENDING',
        },
      });
      const count = await prisma.songReport.count({ where: { songId } });
      return { duplicate: false, report: presentReport(row, count) };
    },

    async list({ page = 1, limit = 20, search = '', reason = '', status = '' } = {}) {
      const where = {};
      if (reason) where.reason = reason;
      if (status) where.status = status;
      const q = String(search || '').trim();
      if (q) {
        where.OR = [
          { songId: { contains: q, mode: 'insensitive' } },
          { songTitle: { contains: q, mode: 'insensitive' } },
          { songArtist: { contains: q, mode: 'insensitive' } },
        ];
      }

      const [total, rows] = await Promise.all([
        prisma.songReport.count({ where }),
        prisma.songReport.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      const songIds = [...new Set(rows.map((r) => r.songId))];
      const grouped = songIds.length
        ? await prisma.songReport.groupBy({
            by: ['songId'],
            where: { songId: { in: songIds } },
            _count: { _all: true },
          })
        : [];
      const countMap = new Map(grouped.map((g) => [g.songId, g._count._all]));

      return {
        items: rows.map((r) => presentReport(r, countMap.get(r.songId) || 1)),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };
    },

    async getById(id) {
      const row = await prisma.songReport.findUnique({ where: { id } });
      if (!row) return null;
      const count = await prisma.songReport.count({ where: { songId: row.songId } });
      return presentReport(row, count);
    },

    async updateStatus(id, { status, adminNote }) {
      const existing = await prisma.songReport.findUnique({ where: { id } });
      if (!existing) return null;
      const row = await prisma.songReport.update({
        where: { id },
        data: {
          status,
          ...(adminNote !== undefined ? { adminNote: adminNote ? scrubText(adminNote, 500) : null } : {}),
          resolvedAt: status === 'RESOLVED' || status === 'REJECTED' ? new Date() : null,
        },
      });
      const count = await prisma.songReport.count({ where: { songId: row.songId } });
      return presentReport(row, count);
    },
  };
}

let memorySingleton = null;
export function getSongReportStore() {
  if (usingPostgres()) return createPrismaReportStore();
  if (!memorySingleton) memorySingleton = createMemoryReportStore();
  return memorySingleton;
}

export function resetMemoryReportStore() {
  memorySingleton = createMemoryReportStore();
}
