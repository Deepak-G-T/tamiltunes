import { z } from 'zod';
import { musicService } from '../services/music/providerManager.js';
import { matchImportRows, IMPORT_MAX_ROWS } from '../services/import/matchService.js';

export const importMatchSchema = z.object({
  rows: z
    .array(
      z.object({
        title: z.string().trim().min(1, 'Row title is required').max(200),
        artist: z.string().trim().max(200).optional(),
        album: z.string().trim().max(200).optional(),
      })
    )
    .min(1, 'At least one row is required')
    .max(IMPORT_MAX_ROWS, `Maximum ${IMPORT_MAX_ROWS} rows per import`),
});

export const matchImportController = async (req, res, next) => {
  try {
    const { rows } = req.body;
    // Never log row contents (privacy & log hygiene)
    const results = await matchImportRows(rows, { provider: musicService });
    const summary = {
      total: results.length,
      matched: results.filter((r) => r.status === 'matched').length,
      ambiguous: results.filter((r) => r.status === 'ambiguous').length,
      not_found: results.filter((r) => r.status === 'not_found').length,
    };
    return res.json({ success: true, summary, results });
  } catch (err) {
    return next(err);
  }
};
