import assert from 'node:assert/strict';
import {
  DISCOVERY_RETENTION_POLICY,
  computeDiscoveryTelemetry,
  pruneExpiredDiscoveryData,
} from '../src/services/discovery/discoveryAnalytics.js';

// 1. Telemetry aggregation per algorithmVersion & mood sessions (zero PII)
{
  const telemetry = computeDiscoveryTelemetry({
    logs: [
      { trackId: 't1', algorithmVersion: 'hybrid-v4' },
      { trackId: 't2', algorithmVersion: 'hybrid-v4' },
      { trackId: 't3', algorithmVersion: 'node-hybrid-fallback-v4' },
    ],
    feedback: [
      { trackId: 't1', feedbackType: 'like' },
      { trackId: 't2', feedbackType: 'skip' },
      { trackId: 't3', feedbackType: 'replay' },
    ],
    moodSessions: [
      { mood: 'romantic' },
      { mood: 'romantic' },
      { mood: 'motivation' },
    ],
  });

  assert.equal(telemetry.totalImpressions, 3);
  assert.equal(telemetry.totalFeedback, 3);
  assert.equal(telemetry.totalMoodSessions, 3);
  assert.equal(telemetry.byAlgorithmVersion['hybrid-v4'].impressions, 2);
  assert.equal(telemetry.byAlgorithmVersion['hybrid-v4'].likes, 1);
  assert.equal(telemetry.byAlgorithmVersion['hybrid-v4'].skips, 1);
  assert.equal(telemetry.byAlgorithmVersion['hybrid-v4'].ctr, 0.5);
  assert.equal(telemetry.byAlgorithmVersion['hybrid-v4'].skipRate, 0.5);
  assert.equal(telemetry.byAlgorithmVersion['node-hybrid-fallback-v4'].replays, 1);
  assert.equal(telemetry.byAlgorithmVersion['node-hybrid-fallback-v4'].ctr, 1);
  assert.equal(telemetry.moodSessionCounts.romantic, 2);
  assert.equal(telemetry.moodSessionCounts.motivation, 1);
}

// 2. Retention policy & dry-run pruning (never deletes in dryRun: true)
{
  assert.equal(DISCOVERY_RETENTION_POLICY.recommendationLogsDays, 90);
  assert.equal(DISCOVERY_RETENTION_POLICY.moodSessionsDays, 90);

  const now = Date.now();
  const oldDate = new Date(now - 100 * 86400000);
  const recentDate = new Date(now - 5 * 86400000);
  let deleteCalled = false;

  const mockDb = {
    recommendationLog: {
      findMany: async () => [{ id: 'l1', createdAt: oldDate }, { id: 'l2', createdAt: recentDate }],
      deleteMany: async () => { deleteCalled = true; return { count: 1 }; },
    },
    moodSession: {
      findMany: async () => [{ id: 'm1', createdAt: oldDate }],
      deleteMany: async () => { deleteCalled = true; return { count: 1 }; },
    },
  };

  const dry = await pruneExpiredDiscoveryData({ dbClient: mockDb, retentionDays: 90, dryRun: true, now });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.expiredRecommendationLogs, 1);
  assert.equal(dry.expiredMoodSessions, 1);
  assert.equal(dry.deletedRecommendationLogs, 0);
  assert.equal(dry.deletedMoodSessions, 0);
  assert.equal(deleteCalled, false);
}

console.log('✓ discovery-analytics: CTR, skip-rate, mood-session aggregation & 90-day dry-run retention verified');
