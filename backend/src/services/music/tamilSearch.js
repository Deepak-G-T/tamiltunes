/**
 * Tamil-aware text normalization, conservative stopword removal, and spelling synonym expansion
 * informed by the Tamil Songs Corpus (`stopwords_ta.txt` & `synonyms.txt`).
 * Preserves original Tamil text for display; used only to improve search query variants and matching.
 */

const TAMIL_STOPWORDS = new Set([
  'ஒரு', 'என்று', 'மற்றும்', 'இந்த', 'இது', 'என்ற', 'கொண்டு', 'என்பது',
  'பல', 'ஆகும்', 'அல்லது', 'அவர்', 'நான்', 'உள்ள', 'அந்த', 'இவர்',
  'என', 'மிகவும்', 'முதல்', 'போது', 'வரை', 'பற்றி', 'உடன்', 'ஆனால்',
  'அது', 'என்ன', 'எந்த', 'மேலும்', 'அவர்கள்', 'இருந்து', 'வேண்டும்',
]);

// Canonical Tamil spelling groups from tamil-songs-corpus-master/synonyms.txt
const TAMIL_SYNONYM_GROUPS = [
  ['ஹாரிஸ்', 'ஹரிஸ்', '௧ாரிஸ்', 'ஹரிஷ்'],
  ['லாரன்ஸ்', 'லோரன்ஸ்'],
  ['ஜி.வி', 'ஜீ.வி'],
  ['ஆண்டனி', 'அண்டனி'],
  ['இம்மான்', 'இமான்', 'இமாண்'],
  ['ஜெயராஜ்', 'ஜயராஜ்'],
  ['ஷரத்தா', 'ஷ்ரத்தா'],
  ['ஆர்யன்', 'ஆரியன்'],
  ['அஜித்', 'அசித்'],
  ['த்ரிஷா', 'திரிஷா'],
  ['ஷெட்டி', 'செட்டி'],
  ['தேவயே', 'தேவையே'],
  ['அம்மா', 'தாய்', 'அன்னை'],
  ['மதன் கார்க்கி', 'மாதன் கார்க்கி'],
];

const SYNONYM_LOOKUP = new Map();
for (const group of TAMIL_SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const term of group) {
    SYNONYM_LOOKUP.set(term.normalize('NFC'), { canonical, group });
  }
}

export function normalizeTamilText(text) {
  return String(text || '')
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripTamilStopwords(text) {
  const normalized = normalizeTamilText(text);
  if (!normalized) return '';
  const tokens = normalized.split(' ').filter(Boolean);
  const kept = tokens.filter((t) => !TAMIL_STOPWORDS.has(t));
  // Never return empty if every token is a stopword (preserves short/title queries)
  return (kept.length > 0 ? kept : tokens).join(' ');
}

export function expandTamilSynonyms(text) {
  const normalized = normalizeTamilText(text);
  if (!normalized) return [];
  const variants = new Set([normalized]);
  let canonicalForm = normalized;

  for (const [term, { canonical, group }] of SYNONYM_LOOKUP.entries()) {
    if (normalized.includes(term)) {
      canonicalForm = canonicalForm.replaceAll(term, canonical);
      variants.add(normalized.replaceAll(term, canonical));
      for (const alt of group.slice(0, 2)) {
        variants.add(normalized.replaceAll(term, alt));
      }
    }
  }
  variants.add(canonicalForm);

  return [...variants];
}
