import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..', '..');

describe('Android auto-update hardening contract', () => {
  it('UpdateSheet enforces mandatory updates (hides Later and sets dismissible={!mandatory})', () => {
    const sheet = fs.readFileSync(path.join(root, 'src/components/native/UpdateSheet.jsx'), 'utf8');
    expect(sheet).toMatch(/if\s*\(\s*mandatory\s*\)\s*return;/);
    expect(sheet).toMatch(/dismissible=\{!mandatory\}/);
    expect(sheet).toMatch(/\{!mandatory\s*&&\s*\([\s\S]*data-testid="update-later"/);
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
});
