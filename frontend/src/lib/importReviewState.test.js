import { describe, it, expect } from 'vitest';
import {
  buildReviewItems,
  acceptItem,
  skipItem,
  pickAlternative,
  acceptAllMatched,
  dedupeAcceptedBySongGroup,
  escapeCsvCell,
  exportUnmatchedCsv,
  markImportedDescription,
  isImportedPlaylist,
} from './importReviewState';

describe('importReviewState', () => {
  const sampleResults = [
    {
      row: { title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
      status: 'matched',
      confidence: 0.96,
      best: { id: 's1', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', albumDisplay: null, groupKey: 'munbe vaa@@shreya ghoshal' },
      alternatives: [{ id: 's2', title: 'Munbe Vaa (Reprise)', artist: 'Shreya Ghoshal', groupKey: 'munbe vaa::reprise@@shreya ghoshal' }],
    },
    {
      row: { title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
      status: 'matched',
      confidence: 0.95,
      best: { id: 's1_dup', title: 'Munbe Vaa', artist: 'Shreya Ghoshal', albumDisplay: null, groupKey: 'munbe vaa@@shreya ghoshal' },
      alternatives: [],
    },
    {
      row: { title: 'Ambiguous Song', artist: 'Unknown' },
      status: 'ambiguous',
      confidence: 0.62,
      best: { id: 'a1', title: 'Ambiguous Song', artist: 'Someone', albumDisplay: 'Film A', groupKey: 'ambiguous@@someone' },
      alternatives: [{ id: 'a2', title: 'Ambiguous Song Alt', artist: 'Other', groupKey: 'ambiguous alt@@other' }],
    },
    {
      row: { title: '=CMD|calc!A0', artist: '+malicious', album: '-foo' },
      status: 'not_found',
      confidence: 0,
      best: null,
      alternatives: [],
    },
  ];

  it('supports accept, skip, pickAlternative, and bulk acceptAllMatched', () => {
    let items = buildReviewItems(sampleResults);
    expect(items[0].action).toBe('pending');
    expect(items[3].action).toBe('skip');

    items = acceptAllMatched(items);
    expect(items[0].action).toBe('accept');
    expect(items[2].action).toBe('pending'); // ambiguous stays pending until manually decided

    items = pickAlternative(items, items[2].key, items[2].alternatives[0]);
    expect(items[2].action).toBe('accept');
    expect(items[2].selectedSong.id).toBe('a2');

    items = skipItem(items, items[2].key);
    expect(items[2].action).toBe('skip');

    items = acceptItem(items, items[2].key);
    expect(items[2].action).toBe('accept');
  });

  it('dedupes accepted songs by song group', () => {
    let items = buildReviewItems(sampleResults);
    items = acceptAllMatched(items);
    const { songs, duplicatesSkipped } = dedupeAcceptedBySongGroup(items);
    expect(songs).toHaveLength(1);
    expect(duplicatesSkipped).toBe(1);
  });

  it('escapes formula injection cells starting with = + - @ in unmatched CSV export', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+1234')).toBe("'+1234");
    expect(escapeCsvCell('-cmd')).toBe("'-cmd");
    expect(escapeCsvCell('@user')).toBe("'@user");
    expect(escapeCsvCell('Plain, Title')).toBe('"Plain, Title"');

    const items = buildReviewItems(sampleResults);
    const csv = exportUnmatchedCsv(items);
    expect(csv).toContain("'=CMD|calc!A0");
    expect(csv).toContain("'+malicious");
    expect(csv).toContain("'-foo");
  });

  it('marks imported playlists using description prefix (no DB migration)', () => {
    const desc = markImportedDescription('My Spotify mix');
    expect(isImportedPlaylist({ description: desc })).toBe(true);
    expect(isImportedPlaylist({ description: 'Regular playlist' })).toBe(false);
  });
});
