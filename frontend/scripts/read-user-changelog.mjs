// Extracts plain user-facing release notes for a version from CHANGELOG_USER.md.
// Fails with exit code 1 if the version heading or its bullet points are missing.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function extractChangelogForVersion(markdown, versionName) {
  const cleanVer = String(versionName || '').trim().replace(/^v/, '');
  if (!cleanVer) throw new Error('Version name is required');

  const lines = String(markdown || '').split(/\r?\n/);
  const headingRe = new RegExp(`^##\\s+v?${cleanVer.replace(/\./g, '\\.')}(?:\\s|$)`);

  let inSection = false;
  const notes = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (/^##\s+/.test(line)) {
      if (inSection) break;
      if (headingRe.test(line)) inSection = true;
      continue;
    }
    if (!inSection) continue;
    if (/^[-*]\s+/.test(line)) {
      const text = line.replace(/^[-*]\s+/, '').trim();
      if (text) notes.push(`- ${text}`);
    }
  }

  if (!inSection || notes.length === 0) {
    throw new Error(`No release notes found for version ${cleanVer} in CHANGELOG_USER.md`);
  }

  return `${notes.join('\n')}\n`;
}

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const file = arg('file') || '../CHANGELOG_USER.md';
    const version = arg('version');
    const out = arg('out');
    const md = fs.readFileSync(file, 'utf8');
    const result = extractChangelogForVersion(md, version);
    if (out) fs.writeFileSync(out, result);
    else process.stdout.write(result);
  } catch (e) {
    console.error(`::error::${e.message}`);
    process.exit(1);
  }
}
