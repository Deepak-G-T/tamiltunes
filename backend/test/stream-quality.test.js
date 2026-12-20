import assert from 'node:assert/strict';
import CryptoJS from 'crypto-js';
import {
  deriveSaavnVariants,
  decryptMediaVariants,
  decryptMediaUrl,
  JioSaavnProvider,
} from '../src/services/music/jiosaavnProvider.js';

const encryptSaavnUrl = (plainUrl) => {
  const key = CryptoJS.enc.Utf8.parse('38346591');
  return CryptoJS.DES.encrypt(plainUrl, key, {
    mode: CryptoJS.mode.ECB,
    padding: CryptoJS.pad.Pkcs7,
  }).toString();
};

// 1. Decrypted _96.mp4 exposes low, normal, and high variants when 320kbps is supported
{
  const enc = encryptSaavnUrl('https://aac.saavncdn.com/123/abc_96.mp4');
  const variants = decryptMediaVariants(enc, true);
  assert.equal(variants.low, 'https://aac.saavncdn.com/123/abc_96.mp4');
  assert.equal(variants.normal, 'https://aac.saavncdn.com/123/abc_160.mp4');
  assert.equal(variants.high, 'https://aac.saavncdn.com/123/abc_320.mp4');
  assert.equal(decryptMediaUrl(enc, true), 'https://aac.saavncdn.com/123/abc_320.mp4');
}

// 2. When provider explicitly marks 320kbps="false", high is null (never fabricated) and default falls back to _160.mp4
{
  const provider = new JioSaavnProvider();
  const enc = encryptSaavnUrl('https://aac.saavncdn.com/123/def_96.mp4');
  const song = provider._formatSong({
    id: 'no320',
    song: 'Track Without 320',
    '320kbps': 'false',
    encrypted_media_url: enc,
    duration: 200,
  });

  assert.equal(song.streamVariants.low, 'https://aac.saavncdn.com/123/def_96.mp4');
  assert.equal(song.streamVariants.normal, 'https://aac.saavncdn.com/123/def_160.mp4');
  assert.equal(song.streamVariants.high, null);
  assert.equal(song.streamUrl, 'https://aac.saavncdn.com/123/def_160.mp4');
}

// 3. Non-tiered preview URLs do not fabricate _96/_160/_320 suffixes
{
  const derived = deriveSaavnVariants('https://preview.saavncdn.com/clip.mp3', true);
  assert.equal(derived.low, null);
  assert.equal(derived.normal, null);
  assert.equal(derived.high, null);
  assert.equal(derived.defaultUrl, 'https://preview.saavncdn.com/clip.mp3');
}

console.log('✓ stream-quality: JioSaavn _96/_160/_320 variants, 320kbps=false guard, and fallback verified');
