import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { JioSaavnProvider } from '../src/services/music/jiosaavnProvider.js';
import {
  buildSearchQueryVariants,
  detectLanguage,
  normalizeSearchLang,
  groupSearchResults,
} from '../src/services/music/searchHelpers.js';
import { phoneticText } from '../src/services/related/identity.js';

const DEFAULT_QUERIES = [
  'kaavaalaa',
  'saree ke fall sa',
  'ragalai',
  'naayak',
  'kodaana kodi',
  'vaa chellam',
];

function hasTitleOrAlbumMatch(song, variants) {
  const titlePhon = phoneticText(song?.title || '').replace(/\s+/g, '');
  const albumPhon = phoneticText(song?.album || '').replace(/\s+/g, '');
  for (const v of variants) {
    const vPhon = phoneticText(v || '').replace(/\s+/g, '');
    if (!vPhon) continue;
    if (titlePhon.includes(vPhon) || vPhon.includes(titlePhon) && titlePhon.length >= 4) return true;
    if (albumPhon.includes(vPhon)) return true;
  }
  return false;
}

/**
 * Classifies a search query's coverage through the provider -> playable -> language -> rank/limit funnel.
 * Failure classifications:
 *   found | not_in_provider | unplayable | wrong_language_label | hidden_by_filter | cut_by_limit | spelling_mismatch
 */
export function analyzeSearchFunnel({ query, lang = 'all', limit = 25, rawCandidates = [], finalSongs = null }) {
  const normLang = normalizeSearchLang(lang);
  const variants = buildSearchQueryVariants(query);

  const playable = rawCandidates.filter((s) => s && s.isPlayable !== false && Boolean(s.streamUrl));
  const afterLang = normLang === 'all'
    ? playable
    : playable.filter((s) => detectLanguage(s) === normLang);

  const ranked = finalSongs ?? groupSearchResults(afterLang, query, { limit, lang: normLang });

  const matchedRaw = rawCandidates.filter((s) => hasTitleOrAlbumMatch(s, variants));
  const matchedPlayable = playable.filter((s) => hasTitleOrAlbumMatch(s, variants));
  const matchedAfterLang = afterLang.filter((s) => hasTitleOrAlbumMatch(s, variants));
  const matchedFinal = ranked.filter((s) => hasTitleOrAlbumMatch(s, variants));

  let classification = 'found';
  if (rawCandidates.length === 0) {
    classification = 'not_in_provider';
  } else if (matchedFinal.length > 0 || (ranked.length > 0 && matchedPlayable.length === 0 && matchedRaw.length === 0 && ranked[0]?.title)) {
    // If final results exist and either matched title/album or returned top relevant hits without dropping a matched candidate
    classification = matchedFinal.length > 0 ? 'found' : 'spelling_mismatch';
  } else if (playable.length === 0 || (matchedRaw.length > 0 && matchedPlayable.length === 0)) {
    classification = 'unplayable';
  } else if (normLang !== 'all' && matchedPlayable.length > 0 && matchedAfterLang.length === 0) {
    classification = 'wrong_language_label';
  } else if (matchedAfterLang.length > 0 && matchedFinal.length === 0) {
    classification = afterLang.length > limit ? 'cut_by_limit' : 'hidden_by_filter';
  } else if (ranked.length === 0) {
    classification = 'hidden_by_filter';
  } else {
    classification = 'spelling_mismatch';
  }

  return {
    query,
    lang: normLang,
    funnel: {
      raw: rawCandidates.length,
      playable: playable.length,
      afterLang: afterLang.length,
      final: ranked.length,
    },
    classification,
    topTitles: ranked.slice(0, 5).map((s) => `${s.title} [${detectLanguage(s)}]`),
  };
}

export async function runLiveFunnel(queries, { lang = 'all', limit = 25 } = {}) {
  const provider = new JioSaavnProvider();
  const reports = [];
  for (const query of queries) {
    const rawById = new Map();
    let fetchFailures = 0;
    let fetchCalls = 0;
    const origFetch = provider._fetchDirect.bind(provider);
    provider._fetchDirect = async (call, params) => {
      fetchCalls += 1;
      try {
        const res = await origFetch(call, params);
        if (!res) fetchFailures += 1;
        if (call === 'song.getDetails' && res) {
          const list = Array.isArray(res.songs) ? res.songs : Object.values(res).filter((v) => v && typeof v === 'object' && v.id);
          for (const item of list) rawById.set(item.id, provider._normalizeSong(item));
        }
        return res;
      } catch (e) {
        fetchFailures += 1;
        throw e;
      }
    };

    try {
      const finalSongs = await provider.searchSongs(query, limit, { lang });
      const report = analyzeSearchFunnel({ query, lang, limit, rawCandidates: [...rawById.values()], finalSongs });
      if (rawById.size === 0 && fetchCalls > 0 && fetchFailures === fetchCalls) {
        report.classification = 'provider_unreachable';
      }
      reports.push(report);
    } catch (err) {
      reports.push({
        query,
        lang: normalizeSearchLang(lang),
        funnel: { raw: 0, playable: 0, afterLang: 0, final: 0 },
        classification: 'provider_unreachable',
        error: err.message,
        topTitles: [],
      });
    } finally {
      provider._fetchDirect = origFetch;
    }
  }
  return reports;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const args = process.argv.slice(2);
  let lang = 'all';
  const queries = [];
  for (const a of args) {
    if (a.startsWith('--lang=')) lang = a.slice('--lang='.length);
    else queries.push(a);
  }
  const list = queries.length ? queries : DEFAULT_QUERIES;
  const reports = await runLiveFunnel(list, { lang });
  for (const r of reports) {
    console.log(
      `[${r.classification}] "${r.query}" (lang=${r.lang}) | raw=${r.funnel.raw} -> playable=${r.funnel.playable} -> afterLang=${r.funnel.afterLang} -> final=${r.funnel.final}` +
      (r.error ? ` | error=${r.error}` : '')
    );
    if (r.topTitles.length) console.log(`  top: ${r.topTitles.join(' | ')}`);
  }
}
