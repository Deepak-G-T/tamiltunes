import { describe, it, expect, vi } from 'vitest';
import { resolveReleaseChannel } from '../config/app';
import { apkUrl, isDirectApkDownloadUrl, updateErrorMessage } from './appUpdate';
import { canDownloadDirectly, checkForUpdate, downloadUpdate, openStagingDownload } from './updater';

const PROD_1077 = JSON.stringify({
  versionName: '1.0.77',
  versionCode: 10077,
  sha256: 'a'.repeat(64),
  size: 6500000,
  changelog: ['Queue fixes'],
});

const PROD_1078 = JSON.stringify({
  versionName: '1.0.78',
  versionCode: 10078,
  sha256: 'b'.repeat(64),
  size: 6510000,
  changelog: ['Production 1.0.78'],
});

const STAGING_1079 = {
  success: true,
  channel: 'staging',
  branch: 'staging/ai-discovery-ml',
  versionName: '1.0.79',
  versionCode: 10079,
  artifactName: 'tamiltunes-staging-v1.0.79-apk',
  downloadUrl: 'https://github.com/Deepak-G-T/tamiltunes/actions/workflows/android-release.yml',
  changelog: ['Staging 1.0.79'],
};

describe('Release channel separation and update detection (Tests 1-12)', () => {
  it('detects build-time release channel explicitly', () => {
    expect(resolveReleaseChannel({ channelEnv: 'staging', apiBaseUrl: '/api' })).toBe('staging');
    expect(resolveReleaseChannel({ channelEnv: 'production', apiBaseUrl: 'https://tamiltune-ai-backend-staging.onrender.com/api' })).toBe('production');
    expect(resolveReleaseChannel({ channelEnv: '', stagingUpdatesFlag: 'true', apiBaseUrl: '/api' })).toBe('staging');
    expect(resolveReleaseChannel({ channelEnv: '', stagingUpdatesFlag: 'false', apiBaseUrl: 'https://tamiltune-ai-backend-staging.onrender.com/api' })).toBe('staging');
    expect(resolveReleaseChannel({ channelEnv: '', stagingUpdatesFlag: 'false', apiBaseUrl: 'https://tamiltunes-backend.onrender.com/api' })).toBe('production');
  });

  it('TEST 1: Production 1.0.77 vs latest production 1.0.77 => UP TO DATE', async () => {
    const apiClient = { get: vi.fn(async () => ({ data: JSON.parse(PROD_1077) })) };
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(),
    };
    const r = await checkForUpdate({ channel: 'production', apiClient, plugin });
    expect(r.channel).toBe('production');
    expect(r.state).toBe('latest');
    expect(apiClient.get).toHaveBeenCalledWith('/app/version');
    expect(plugin.fetchText).not.toHaveBeenCalled();
  });

  it('TEST 2: Production 1.0.77 vs latest production 1.0.78 => UPDATE AVAILABLE (via /api/app/version primary)', async () => {
    const apiClient = { get: vi.fn(async () => ({ data: JSON.parse(PROD_1078) })) };
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(),
    };
    const r = await checkForUpdate({ channel: 'production', apiClient, plugin });
    expect(r.channel).toBe('production');
    expect(r.state).toBe('available');
    expect(r.latest.versionName).toBe('1.0.78');
    expect(r.latest.versionCode).toBe(10078);
    expect(apiClient.get).toHaveBeenCalledWith('/app/version');
    expect(plugin.fetchText).not.toHaveBeenCalled();
  });

  it('falls back to GitHub version.json ONLY when backend is unavailable (404/5xx/network)', async () => {
    const apiClient404 = { get: vi.fn(async () => { throw Object.assign(new Error('Not found'), { response: { status: 404 } }); }) };
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(async () => ({ text: PROD_1078 })),
    };
    const r = await checkForUpdate({ channel: 'production', apiClient: apiClient404, plugin });
    expect(r.state).toBe('available');
    expect(r.latest.versionCode).toBe(10078);
    expect(plugin.fetchText).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid backend manifest without falling back to GitHub', async () => {
    const apiClientBad = { get: vi.fn(async () => ({ data: { versionName: 'bad', versionCode: -1, sha256: 'nope' } })) };
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(async () => ({ text: PROD_1078 })),
    };
    await expect(checkForUpdate({ channel: 'production', apiClient: apiClientBad, plugin })).rejects.toMatchObject({ code: 'bad_version_code' });
    expect(plugin.fetchText).not.toHaveBeenCalled();
  });

  it('rejects wrong packageName in production manifest and never treats downgrade as available', async () => {
    const apiWrongPkg = { get: vi.fn(async () => ({ data: { ...JSON.parse(PROD_1078), packageName: 'com.tamiltunes.app.debug' } })) };
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(),
    };
    await expect(checkForUpdate({ channel: 'production', apiClient: apiWrongPkg, plugin })).rejects.toMatchObject({ code: 'wrong_package' });

    const apiOlder = { get: vi.fn(async () => ({ data: JSON.parse(PROD_1077) })) };
    const pluginNewer = { getInstalled: vi.fn(async () => ({ versionName: '1.0.81', versionCode: 10081 })), fetchText: vi.fn() };
    const rOlder = await checkForUpdate({ channel: 'production', apiClient: apiOlder, plugin: pluginNewer });
    expect(rOlder.state).toBe('latest');

    expect(updateErrorMessage('wrong_package')).toMatch(/com\.tamiltunes\.app/);
    expect(updateErrorMessage('downgrade')).toMatch(/older|installed/i);
    expect(updateErrorMessage('signature_mismatch')).toMatch(/signed|key/i);
  });

  it('TEST 3: Staging 1.0.77 vs latest staging 1.0.79 => UPDATE AVAILABLE', async () => {
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(),
    };
    const apiClient = { get: vi.fn(async () => ({ data: STAGING_1079 })) };
    const r = await checkForUpdate({ channel: 'staging', apiClient, plugin });
    expect(r.channel).toBe('staging');
    expect(r.state).toBe('available');
    expect(r.latest.versionName).toBe('1.0.79');
    expect(r.latest.versionCode).toBe(10079);
  });

  it('TEST 4: Staging 1.0.79 vs latest staging 1.0.79 => UP TO DATE', async () => {
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.79', versionCode: 10079 })),
      fetchText: vi.fn(),
    };
    const apiClient = { get: vi.fn(async () => ({ data: STAGING_1079 })) };
    const r = await checkForUpdate({ channel: 'staging', apiClient, plugin });
    expect(r.state).toBe('latest');
  });

  it('TEST 5: Staging app never reads production version data and rejects production payloads', async () => {
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(async () => ({ text: PROD_1078 })),
    };
    const apiClient = { get: vi.fn(async () => ({ data: { ...STAGING_1079, channel: 'production' } })) };
    await expect(checkForUpdate({ channel: 'staging', apiClient, plugin })).rejects.toMatchObject({ code: 'bad_channel' });
    expect(plugin.fetchText).not.toHaveBeenCalled();
  });

  it('TEST 6: Production app never reads staging version data and rejects staging payloads', async () => {
    const apiClient = { get: vi.fn(async () => ({ data: STAGING_1079 })) };
    const plugin = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(async () => ({ text: JSON.stringify(STAGING_1079) })),
    };
    await expect(checkForUpdate({ channel: 'production', apiClient, plugin })).rejects.toMatchObject({ code: 'bad_channel' });
    expect(apiClient.get).toHaveBeenCalledWith('/app/version');
    expect(apiClient.get).not.toHaveBeenCalledWith('/app/staging-version');
  });

  it('TEST 7: Network unavailable returns ERROR, never UP TO DATE', async () => {
    const apiClient = { get: vi.fn(async () => { throw new Error('Network Error'); }) };
    const plugin = { getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })) };
    await expect(checkForUpdate({ channel: 'staging', apiClient, plugin })).rejects.toMatchObject({ code: 'network_error' });
    expect(updateErrorMessage('network_error')).toMatch(/Unable to check for updates/);
  });

  it('TEST 8: Malformed version response returns ERROR', async () => {
    const apiClient = { get: vi.fn(async () => ({ data: '{not-valid-json' })) };
    const plugin = { getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })) };
    await expect(checkForUpdate({ channel: 'staging', apiClient, plugin })).rejects.toMatchObject({ code: 'bad_json' });
  });

  it('TEST 9: Repeated concurrent Check for Updates taps deduplicate API requests', async () => {
    let calls = 0;
    const apiClient = {
      get: vi.fn(async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return { data: STAGING_1079 };
      }),
    };
    const plugin = { getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })) };
    const [r1, r2, r3] = await Promise.all([
      checkForUpdate({ channel: 'staging', apiClient, plugin }),
      checkForUpdate({ channel: 'staging', apiClient, plugin }),
      checkForUpdate({ channel: 'staging', apiClient, plugin }),
    ]);
    expect(calls).toBe(1);
    expect(r1.latest.versionCode).toBe(10079);
    expect(r2.latest.versionCode).toBe(10079);
    expect(r3.latest.versionCode).toBe(10079);
  });

  it('TEST 10: Update Now opens the correct channel download destination', () => {
    const openSpy = vi.fn();
    openStagingDownload(STAGING_1079, openSpy);
    expect(openSpy).toHaveBeenCalledWith(STAGING_1079.downloadUrl, '_blank', 'noopener,noreferrer');
    expect(apkUrl()).toBe('https://github.com/Deepak-G-T/tamiltunes/releases/latest/download/app-release.apk');
  });

  it('TEST 11 & 12: Newer production release never triggers staging update and vice versa', async () => {
    const pluginProd = {
      getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
      fetchText: vi.fn(async () => ({
        text: JSON.stringify({ versionName: '1.0.90', versionCode: 10090, sha256: 'c'.repeat(64), size: 6500000, changelog: ['Prod 90'] }),
      })),
    };
    const apiStagingSame = {
      get: vi.fn(async () => ({ data: { ...STAGING_1079, versionName: '1.0.77', versionCode: 10077 } })),
    };
    const stagingCheck = await checkForUpdate({ channel: 'staging', apiClient: apiStagingSame, plugin: pluginProd });
    expect(stagingCheck.state).toBe('latest');

    const prodCheck = await checkForUpdate({
      channel: 'production',
      apiClient: { get: vi.fn(async () => { throw Object.assign(new Error('Not found'), { response: { status: 404 } }); }) },
      plugin: {
        getInstalled: vi.fn(async () => ({ versionName: '1.0.77', versionCode: 10077 })),
        fetchText: vi.fn(async () => ({ text: PROD_1077 })),
      },
    });
    expect(prodCheck.state).toBe('latest');
  });

  it('TEST 13: Direct staging .apk release URL supports in-app downloadUpdate while /actions/ falls back to browser', async () => {
    const directStaging = {
      ...STAGING_1079,
      versionName: '1.0.81',
      versionCode: 10081,
      sha256: 'd'.repeat(64),
      size: 6519510,
      downloadUrl: 'https://github.com/Deepak-G-T/tamiltunes/releases/download/staging-v1.0.81/app-release.apk',
    };

    expect(isDirectApkDownloadUrl(directStaging.downloadUrl)).toBe(true);
    expect(isDirectApkDownloadUrl(STAGING_1079.downloadUrl)).toBe(false);
    expect(isDirectApkDownloadUrl('https://evil.example/app-release.apk')).toBe(false);

    expect(canDownloadDirectly(directStaging)).toBe(true);
    expect(canDownloadDirectly(STAGING_1079)).toBe(false);
    expect(canDownloadDirectly({ ...directStaging, sha256: '' })).toBe(false);

    const download = vi.fn(async () => {});
    const addListener = vi.fn(async () => ({ remove: vi.fn() }));
    await downloadUpdate(directStaging, vi.fn(), { download, addListener });
    expect(download).toHaveBeenCalledWith({
      url: directStaging.downloadUrl,
      sha256: directStaging.sha256,
      size: directStaging.size,
    });
  });
});
