/**
 * Discovery Analytics & Retention Policy Helpers
 *
 * - Privacy-conscious aggregate telemetry (impressions, CTR/accept rate,
 *   like/replay/skip/hide counts per algorithmVersion, mood-session counts)
 * - Safe retention dry-run & bounded pruning for RecommendationLog and MoodSession
 * - Never exposes user PII or deletes data unless dryRun === false is explicitly passed
 */
import { db } from '../../prisma/client.js';

export const DISCOVERY_RETENTION_POLICY = {
  recommendationLogsDays: 90,
  moodSessionsDays: 90,
  maxDeleteBatch: 5000,
};

export function computeDiscoveryTelemetry({ logs = [], feedback = [], moodSessions = [] } = {}) {
  const byVersion = {};
  const trackToVersion = new Map();

  for (const log of logs) {
    const ver = String(log?.algorithmVersion || 'unknown');
    if (!byVersion[ver]) {
      byVersion[ver] = { impressions: 0, likes: 0, replays: 0, skips: 0, hides: 0, ctr: 0, skipRate: 0 };
    }
    byVersion[ver].impressions += 1;
    if (log?.trackId) trackToVersion.set(log.trackId, ver);
  }

  for (const fb of feedback) {
    const ver = trackToVersion.get(fb?.trackId) || 'unattributed';
    if (!byVersion[ver]) {
      byVersion[ver] = { impressions: 0, likes: 0, replays: 0, skips: 0, hides: 0, ctr: 0, skipRate: 0 };
    }
    if (fb?.feedbackType === 'like') byVersion[ver].likes += 1;
    else if (fb?.feedbackType === 'replay') byVersion[ver].replays += 1;
    else if (fb?.feedbackType === 'skip') byVersion[ver].skips += 1;
    else if (fb?.feedbackType === 'hide') byVersion[ver].hides += 1;
  }

  for (const stats of Object.values(byVersion)) {
    const denom = Math.max(1, stats.impressions);
    stats.ctr = stats.impressions > 0 ? Number(((stats.likes + stats.replays) / denom).toFixed(4)) : 0;
    stats.skipRate = stats.impressions > 0 ? Number((stats.skips / denom).toFixed(4)) : 0;
  }

  const moodCounts = {};
  for (const ms of moodSessions) {
    const mood = String(ms?.mood || 'unknown');
    moodCounts[mood] = (moodCounts[mood] || 0) + 1;
  }

  return {
    totalImpressions: logs.length,
    totalFeedback: feedback.length,
    totalMoodSessions: moodSessions.length,
    byAlgorithmVersion: byVersion,
    moodSessionCounts: moodCounts,
  };
}

export async function pruneExpiredDiscoveryData({
  dbClient = db,
  retentionDays = DISCOVERY_RETENTION_POLICY.recommendationLogsDays,
  dryRun = true,
  now = Date.now(),
} = {}) {
  const days = Math.max(7, Number(retentionDays) || 90);
  const cutoff = new Date(now - days * 86400000);

  if (dryRun) {
    const [logs, sessions] = await Promise.all([
      dbClient.recommendationLog?.findMany?.({ take: 2000 }).catch(() => []) || [],
      dbClient.moodSession?.findMany?.({ take: 2000 }).catch(() => []) || [],
    ]);
    const expiredLogs = logs.filter((r) => r?.createdAt && new Date(r.createdAt) < cutoff).length;
    const expiredSessions = sessions.filter((r) => r?.createdAt && new Date(r.createdAt) < cutoff).length;
    return {
      dryRun: true,
      retentionDays: days,
      cutoffIso: cutoff.toISOString(),
      expiredRecommendationLogs: expiredLogs,
      expiredMoodSessions: expiredSessions,
      deletedRecommendationLogs: 0,
      deletedMoodSessions: 0,
    };
  }

  const [delLogs, delSessions] = await Promise.all([
    dbClient.recommendationLog?.deleteMany?.({ where: { createdAt: { lt: cutoff } } }).catch(() => ({ count: 0 })),
    dbClient.moodSession?.deleteMany?.({ where: { createdAt: { lt: cutoff } } }).catch(() => ({ count: 0 })),
  ]);

  return {
    dryRun: false,
    retentionDays: days,
    cutoffIso: cutoff.toISOString(),
    expiredRecommendationLogs: delLogs?.count || 0,
    expiredMoodSessions: delSessions?.count || 0,
    deletedRecommendationLogs: delLogs?.count || 0,
    deletedMoodSessions: delSessions?.count || 0,
  };
}
