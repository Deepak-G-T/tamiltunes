import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertTestDatabaseSafe,
  classifyDatabaseUrl,
  isTestExecution,
  VERIFIED_STAGING_HOST,
} from '../src/prisma/testDbGuard.js';

test('P0-01 blocks known production Neon endpoints in test mode', () => {
  const prodUrls = [
    'postgresql://user:secret@ep-misty-rain-a1acdxvh.ap-southeast-1.aws.neon.tech/tamiltunes_live?sslmode=require',
    'postgresql://user:secret@ep-withered-band-a1c0ox3a.ap-southeast-1.aws.neon.tech/tamiltunes_live?sslmode=require',
  ];
  for (const url of prodUrls) {
    const info = classifyDatabaseUrl(url);
    assert.equal(info.kind, 'production');
    assert.equal(info.safeForTest, false);
    assert.throws(
      () => assertTestDatabaseSafe(url, { nodeEnv: 'test', argv: [] }),
      (err) => {
        assert.match(err.message, /TEST_DB_GUARD/);
        assert.match(err.message, /blocked_production_host/);
        assert.equal(err.message.includes('secret'), false, 'must never leak password');
        return true;
      }
    );
  }
});

test('P0-01 blocks unverified remote PostgreSQL hosts and live/prod database names', () => {
  assert.throws(
    () => assertTestDatabaseSafe('postgresql://u:pw@some-other-host.neon.tech/testdb', { nodeEnv: 'test', argv: [] }),
    /unverified_remote_host/
  );
  assert.throws(
    () => assertTestDatabaseSafe('postgresql://u:pw@localhost:5432/tamiltunes_prod', { nodeEnv: 'test', argv: [] }),
    /blocked_production_dbname/
  );
});

test('P0-01 allows localhost and the verified staging Neon endpoint', () => {
  const local = assertTestDatabaseSafe('postgresql://postgres:pw@localhost:5432/tamiltunes_test', { nodeEnv: 'test', argv: [] });
  assert.equal(local.safe, true);
  assert.equal(local.kind, 'local');

  const staging = assertTestDatabaseSafe(
    `postgresql://u:pw@${VERIFIED_STAGING_HOST}/tamiltunes_live?sslmode=require`,
    { nodeEnv: 'test', argv: [] }
  );
  assert.equal(staging.safe, true);
  assert.equal(staging.kind, 'verified_staging');
});

test('P0-01 detects test execution via NODE_ENV=test or *.test.js argv even on Windows', () => {
  assert.equal(isTestExecution({ NODE_ENV: 'test' }, []), true);
  assert.equal(isTestExecution({ NODE_ENV: 'development' }, ['node', 'F:\\repo\\backend\\test\\queue-api.test.js']), true);
  assert.equal(isTestExecution({ NODE_ENV: 'development' }, ['node', 'src/index.js']), false);
});
