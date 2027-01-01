/**
 * Saved play queue, one row per user. Contract (two implementations: Prisma/PostgreSQL and in-memory for dev + tests):
 *   get(userId) -> row | null
 *   put(userId, state) -> row        replaces the whole row (last write wins)
 *   remove(userId)
 * A row: { items:[{id,o}], currentIndex, positionSec, shuffle, repeat, autoplay, mode, sourceLabel, deviceId, updatedAt }
 * (The DB columns queue_state.heard / allow_repeats from the first no-repeat version are unused now; they are left in place, nothing reads or writes them.)
 */
import { usingPostgres, getPrismaClient } from '../../prisma/client.js';

const memory = new Map();

const VALID_CONTEXT_TYPES = new Set(['album', 'playlist', 'discovery', 'list']);
const normalizeContextType = (v) => (VALID_CONTEXT_TYPES.has(v) ? v : null);
const normalizeContextId = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

const memoryStore = {
  kind: 'memory',
  async get(userId) { const r = memory.get(userId); return r ? toRow(r) : null; },
  async put(userId, state) {
    const row = {
      ...state,
      contextType: normalizeContextType(state.contextType),
      contextId: normalizeContextId(state.contextId),
      updatedAt: new Date(),
    };
    memory.set(userId, row);
    return toRow(row);
  },
  async remove(userId) { memory.delete(userId); },
};

const toRow = (r) => (r ? {
  items: r.items, currentIndex: r.currentIndex, positionSec: r.positionSec, shuffle: r.shuffle, repeat: r.repeat,
  autoplay: r.autoplay, mode: r.mode,
  contextType: normalizeContextType(r.contextType),
  contextId: normalizeContextId(r.contextId),
  sourceLabel: r.sourceLabel, deviceId: r.deviceId, updatedAt: r.updatedAt,
} : null);

export const createPrismaStore = (prisma) => ({
  kind: 'prisma',
  async get(userId) { return toRow(await prisma.queueState.findUnique({ where: { userId } })); },
  async put(userId, state) {
    const data = {
      ...state,
      contextType: normalizeContextType(state.contextType),
      contextId: normalizeContextId(state.contextId),
      updatedAt: new Date(),
    };
    const row = await prisma.queueState.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return toRow(row);
  },
  async remove(userId) { await prisma.queueState.deleteMany({ where: { userId } }); },
});

let prismaStore;
export const getQueueStore = () => (usingPostgres() ? (prismaStore ??= createPrismaStore(getPrismaClient())) : memoryStore);
export const resetMemoryQueues = () => memory.clear();
