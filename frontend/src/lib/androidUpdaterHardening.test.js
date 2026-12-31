import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  UPDATE_HISTORY_LIMIT,
  formatUpdateStatus,
  parseVersionInfo,
  shouldNotifyUpdate,
  updateErrorMessage,
} from './appUpdate';
import { getUpdateState, recordUpdateEvent, saveUpdateState } from './updateState';
import { notifyUpdateAvailable } from './updater';

const root = path.resolve(__dirname, '..', '..');

describe('Android auto-update hardening contract', () => {
  it('UpdateSheet enforces mandatory updates (hides Later and sets dismissible={!mandatory})', () => {
    const sheet = fs.readFileSync(path.join(root, 'src/components/native/UpdateSheet.jsx'), 'utf8');
    expect(sheet).toMatch(/if\s*\(\s*mandatory\s*\)\s*return;/);
    expect(sheet).toMatch(/dismissible=\{!mandatory\}/);
    expect(sheet).toMatch(/\{!mandatory\s*&&[\s\S]*data-testid="update-later"/);
    expect(sheet).toContain('data-testid="update-cancel-download"');
    expect(sheet).toContain('data-testid="update-verifying"');
    expect(sheet).toContain('data-testid="update-progress-text"');
  });

  it('BottomSheet respects dismissible=false for Escape, backdrop, swipe handle, and Close button', () => {
    const bs = fs.readFileSync(path.join(root, 'src/components/common/BottomSheet.jsx'), 'utf8');
    expect(bs).toMatch(/dismissible\s*=\s*true/);
    expect(bs).toMatch(/if\s*\(\s*dismissible\s*\)\s*onClose\(\)/);
    expect(bs).toMatch(/onClick=\{dismissible\s*\?\s*onClose\s*:\s*undefined\}/);
    expect(bs).toMatch(/\{dismissible\s*&&\s*\([\s\S]*aria-label="Close"/);
  });

  it('AppUpdaterPlugin.java validates package ID, downgrade, and signing certificate before install and deletes rejected APKs', () => {
    const java = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/tamiltunes/app/AppUpdaterPlugin.java'),
      'utf8'
    );
    expect(java).toMatch(/EXPECTED_PACKAGE\s*=\s*"com\.tamiltunes\.app"/);
    expect(java).toMatch(/getPackageArchiveInfo/);
    expect(java).toMatch(/GET_SIGNING_CERTIFICATES/);
    expect(java).toMatch(/GET_SIGNATURES/);
    expect(java).toMatch(/new UpdateException\("invalid_apk"\)/);
    expect(java).toMatch(/new UpdateException\("wrong_package"\)/);
    expect(java).toMatch(/new UpdateException\("downgrade"\)/);
    expect(java).toMatch(/new UpdateException\("signature_mismatch"\)/);
    expect(java).toMatch(/verifyApkBeforeInstall\(getContext\(\),\s*apk\)/);
    expect(java).toMatch(/apk\.delete\(\)/);
  });

  it('AppUpdaterPlugin.java implements smart quiet notifications, concurrency guard, and verifying phase', () => {
    const java = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/tamiltunes/app/AppUpdaterPlugin.java'),
      'utf8'
    );
    expect(java).toContain('UPDATE_CHANNEL_ID = "tamiltunes_updates"');
    expect(java).toContain('PREF_LAST_NOTIFIED_CODE');
    expect(java).toContain('POST_NOTIFICATIONS');
    expect(java).toContain('notifyUpdate(PluginCall call)');
    expect(java).toContain('consumePendingUpdateOpen(PluginCall call)');
    expect(java).toContain('handleOnNewIntent(Intent intent)');
    expect(java).toContain('EXTRA_OPEN_UPDATE_SHEET');
    expect(java).toContain('AtomicBoolean downloading');
    expect(java).toContain('p.put("phase", "downloading")');
    expect(java).toContain('verifying.put("phase", "verifying")');
    expect(updateErrorMessage('busy')).toMatch(/already in progress/i);
  });

  it('AppUpdateCard includes Update History panel and notification tap subscription', () => {
    const card = fs.readFileSync(path.join(root, 'src/components/native/AppUpdateCard.jsx'), 'utf8');
    expect(card).toContain('data-testid="toggle-update-history"');
    expect(card).toContain('data-testid="update-history-panel"');
    expect(card).toContain('consumePendingUpdateOpen');
    expect(card).toContain('subscribeOpenUpdateSheet');
  });

  it('preserves validated production downloadUrl in parseVersionInfo and rejects foreign hosts', () => {
    const goodUrl = 'https://github.com/Deepak-G-T/tamiltunes/releases/download/v1.0.83/app-release.apk';
    const parsed = parseVersionInfo({
      versionName: '1.0.83',
      versionCode: 10083,
      sha256: 'a'.repeat(64),
      size: 6550000,
      downloadUrl: goodUrl,
      changelog: ['v1.0.83'],
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.info.downloadUrl).toBe(goodUrl);

    const evil = parseVersionInfo({
      versionName: '1.0.83',
      versionCode: 10083,
      sha256: 'a'.repeat(64),
      size: 6550000,
      downloadUrl: 'https://evil.example/app-release.apk',
    });
    expect(evil.ok).toBe(true);
    expect(evil.info.downloadUrl).toBeUndefined();
  });

  it('smart notification gate pauses during playback and deduplicates per versionCode', async () => {
    expect(shouldNotifyUpdate({ native: false, versionCode: 10083, lastNotifiedCode: 0, isPlaying: false })).toBe(false);
    expect(shouldNotifyUpdate({ native: true, versionCode: 10083, lastNotifiedCode: 0, isPlaying: true })).toBe(false);
    expect(shouldNotifyUpdate({ native: true, versionCode: 10083, lastNotifiedCode: 10083, isPlaying: false })).toBe(false);
    expect(shouldNotifyUpdate({ native: true, versionCode: 10083, lastNotifiedCode: 10082, isPlaying: false })).toBe(true);

    saveUpdateState({ lastNotifiedCode: 0 });
    let called = 0;
    const plugin = {
      notifyUpdate: async () => { called += 1; return { shown: true }; },
    };
    const rPlaying = await notifyUpdateAvailable({ versionName: '1.0.83', versionCode: 10083 }, { native: true, isPlaying: true, plugin });
    expect(rPlaying.shown).toBe(false);
    expect(called).toBe(0);

    const rFirst = await notifyUpdateAvailable({ versionName: '1.0.83', versionCode: 10083 }, { native: true, isPlaying: false, plugin });
    expect(rFirst.shown).toBe(true);
    expect(called).toBe(1);

    const rDup = await notifyUpdateAvailable({ versionName: '1.0.83', versionCode: 10083 }, { native: true, isPlaying: false, plugin });
    expect(rDup.shown).toBe(false);
    expect(called).toBe(1);
  });

  it('local update history caps at UPDATE_HISTORY_LIMIT and formats status labels', () => {
    saveUpdateState({ history: [] });
    for (let i = 1; i <= UPDATE_HISTORY_LIMIT + 4; i += 1) {
      recordUpdateEvent({ versionName: `1.0.${i}`, versionCode: 10000 + i, status: 'available', timestamp: 1000 + i });
    }
    const state = getUpdateState();
    expect(state.history.length).toBe(UPDATE_HISTORY_LIMIT);
    expect(state.history[0].versionCode).toBe(10000 + UPDATE_HISTORY_LIMIT + 4);
    expect(formatUpdateStatus('downloaded')).toBe('Verified & ready');
    expect(formatUpdateStatus('install_opened')).toBe('Installer opened');
    expect(formatUpdateStatus('cancelled')).toBe('Cancelled');
  });

  it('build.gradle targets com.tamiltunes.app v1.0.84 (10084) and CHANGELOG_USER.md has 1.0.84 notes', () => {
    const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
    expect(gradle).toContain('applicationId "com.tamiltunes.app"');
    expect(gradle).toContain('?: "10084"');
    expect(gradle).toContain('?: "1.0.84"');

    const changelog = fs.readFileSync(path.join(root, '..', 'CHANGELOG_USER.md'), 'utf8');
    expect(changelog).toContain('## 1.0.84');
  });
});
