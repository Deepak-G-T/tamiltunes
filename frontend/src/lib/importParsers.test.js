import { describe, it, expect } from 'vitest';
import {
  parseCsvText,
  parsePlainTextList,
  parseImportInput,
  validateImportFile,
  chunkRows,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
} from './importParsers';

describe('importParsers', () => {
  it('parses Spotify export CSV with BOM and quoted commas', () => {
    const csv = '\uFEFFTrack Name,Artist Name(s),Album Name\n'
      + '"Munbe Vaa","A.R. Rahman, Shreya Ghoshal","Sillunu Oru Kaadhal"\n'
      + '"Hukum - Thalaivar Alappara","Anirudh Ravichander","Jailer"';
    const res = parseCsvText(csv);
    expect(res.ok).toBe(true);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toEqual({
      title: 'Munbe Vaa',
      artist: 'A.R. Rahman, Shreya Ghoshal',
      album: 'Sillunu Oru Kaadhal',
    });
    expect(res.rows[1].artist).toBe('Anirudh Ravichander');
  });

  it('auto-detects generic CSV headers', () => {
    const csv = 'Song Name,Artist,Film\nVaseegara,Bombay Jayashri,Minnale';
    const res = parseImportInput(csv, 'list.csv');
    expect(res.ok).toBe(true);
    expect(res.rows[0]).toEqual({ title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale' });
  });

  it('parses pasted "Title - Artist" plain text lines', () => {
    const txt = 'Munbe Vaa - Shreya Ghoshal\nRowdy Baby – Dhanush\nVaseegara';
    const res = parsePlainTextList(txt);
    expect(res.ok).toBe(true);
    expect(res.rows).toEqual([
      { title: 'Munbe Vaa', artist: 'Shreya Ghoshal' },
      { title: 'Rowdy Baby', artist: 'Dhanush' },
      { title: 'Vaseegara' },
    ]);
  });

  it('rejects files over 1 MB and audio files', () => {
    expect(validateImportFile({ name: 'song.mp3', type: 'audio/mpeg', size: 100 }).ok).toBe(false);
    expect(validateImportFile({ name: 'list.csv', type: 'text/csv', size: MAX_IMPORT_BYTES + 1 }).ok).toBe(false);
    expect(validateImportFile({ name: 'list.csv', type: 'text/csv', size: 1024 }).ok).toBe(true);
  });

  it('rejects more than 300 rows and chunks into batches of 20', () => {
    const over = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `Song ${i}`).join('\n');
    expect(parsePlainTextList(over).ok).toBe(false);
    const exact = Array.from({ length: MAX_IMPORT_ROWS }, (_, i) => ({ title: `Song ${i}` }));
    expect(chunkRows(exact, 20)).toHaveLength(15);
  });
});
