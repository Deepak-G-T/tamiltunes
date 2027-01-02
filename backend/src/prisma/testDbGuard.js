/**
 * P0-01 Production Database Safety Guard for automated tests.
 * - Blocks known production Neon hostnames (ep-misty-rain*, ep-withered-band*).
 * - Blocks unverified remote PostgreSQL hosts in test mode.
 * - Allows only localhost/127.0.0.1 or the verified staging Neon endpoint.
 * - Never prints passwords, tokens, or full connection strings.
 */

export const VERIFIED_STAGING_HOST = 'ep-divine-lake-a16l46aq.ap-southeast-1.aws.neon.tech';
export const BLOCKED_PROD_HOST_PREFIXES = ['ep-misty-rain', 'ep-withered-band'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function isTestExecution(env = process.env, argv = process.argv) {
  if (String(env.NODE_ENV || '').toLowerCase() === 'test') return true;
  if (Array.isArray(argv)) {
    return argv.some((arg) => typeof arg === 'string' && /(?:^|[\\/])test[\\/].*\.test\.[cm]?js$/i.test(arg));
  }
  return false;
}

export function classifyDatabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'missing_url', host: '', dbName: '', kind: 'invalid' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim().replace(/^["']|["']$/g, ''));
  } catch {
    return { valid: false, reason: 'invalid_url', host: '', dbName: '', kind: 'invalid' };
  }
  const host = parsed.hostname.toLowerCase();
  const dbName = parsed.pathname.replace(/^\//, '');

  if (BLOCKED_PROD_HOST_PREFIXES.some((prefix) => host.startsWith(prefix))) {
    return { valid: true, host, dbName, kind: 'production', safeForTest: false, reason: 'blocked_production_host' };
  }
  if (LOCAL_HOSTS.has(host)) {
    if (/live|prod/i.test(dbName)) {
      return { valid: true, host, dbName, kind: 'production_like', safeForTest: false, reason: 'blocked_production_dbname' };
    }
    return { valid: true, host, dbName, kind: 'local', safeForTest: true, reason: 'local_host' };
  }
  if (host === VERIFIED_STAGING_HOST) {
    return { valid: true, host, dbName, kind: 'verified_staging', safeForTest: true, reason: 'verified_staging_host' };
  }
  if (/live|prod/i.test(dbName)) {
    return { valid: true, host, dbName, kind: 'production_like', safeForTest: false, reason: 'blocked_production_dbname' };
  }
  return { valid: true, host, dbName, kind: 'unverified_remote', safeForTest: false, reason: 'unverified_remote_host' };
}

/**
 * Asserts that `rawUrl` is safe to connect to during automated test execution.
 * Throws an Error (without exposing credentials) for production or unverified remote hosts.
 */
export function assertTestDatabaseSafe(rawUrl, { nodeEnv = process.env.NODE_ENV, argv = process.argv } = {}) {
  const isTest = isTestExecution({ NODE_ENV: nodeEnv }, argv);
  if (!isTest) return { checked: false, safe: true, reason: 'not_test_env' };

  const info = classifyDatabaseUrl(rawUrl);
  if (!info.valid) {
    throw new Error(`TEST_DB_GUARD: Invalid database URL (${info.reason})`);
  }
  if (!info.safeForTest) {
    throw new Error(
      `TEST_DB_GUARD: Refusing test database connection to host="${info.host}" db="${info.dbName}" (${info.reason}). ` +
      `Use InMemoryDb, localhost, or verified staging (${VERIFIED_STAGING_HOST}).`
    );
  }
  return { checked: true, safe: true, kind: info.kind, host: info.host, dbName: info.dbName };
}
