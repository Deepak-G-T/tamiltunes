import { z } from 'zod';
import {
  preview,
  confirm,
  changeDestination,
} from '../services/playlistImport/directImport.js';
import {
  ImportError,
  connectSpotify,
  finishSpotify,
  pairSpotify,
} from '../services/playlistImport/playlistUrlResolver.js';
import { fetchSpotifyPublicPlaylist } from '../services/playlistImport/spotifyPublicEmbed.js';
import { validateBody } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { playlistImportLimiter } from '../middleware/rateLimiter.js';

export function registerDirectImports(router) {
  function post(path, schema, action) {
    router.post(
      '/import/' + path,
      requireAuth,
      playlistImportLimiter,
      validateBody(z.object(schema)),
      async (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        try {
          res.json({ success: true, ...(await action(req.user.id, req.body)) });
        } catch (err) {
          if (!(err instanceof ImportError)) return next(err);
          if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
          res.status(err.status).json({
            success: false,
            message: err.message,
            playlist: err.playlist,
          });
        }
      }
    );
  }
  const previewSchema = {
    url: z.string().trim().min(1).max(2048),
    playlistId: z.string().min(1).max(128).optional(),
    connected: z.boolean().optional(),
  };
  post('url', previewSchema, preview);
  post('preview', previewSchema, preview);
  post(
    'destination',
    {
      previewId: z.string().uuid(),
      playlistId: z.string().min(1).max(128).optional(),
    },
    changeDestination
  );
  post(
    'confirm',
    {
      previewId: z.string().uuid(),
      name: z.string().trim().min(1).max(100).optional(),
      description: z.string().trim().max(500).optional(),
      tamilOnly: z.boolean().optional().default(false),
      overrides: z
        .array(
          z.object({
            index: z.number().int().nonnegative(),
            songId: z.string().min(1).max(128).nullable(),
          })
        )
        .max(500)
        .optional(),
    },
    confirm
  );
  post(
    'spotify-public',
    { url: z.string().trim().min(1).max(2048) },
    (_userId, { url }) => fetchSpotifyPublicPlaylist(url)
  );
  post('spotify', {}, (userId) => ({ url: connectSpotify(userId) }));
  post(
    'spotify/pair',
    { pin: z.string().trim().length(12) },
    (userId, { pin }) => pairSpotify(userId, pin)
  );
}
// Spotify redirects without a TamilTune bearer token. The state is one-use.
// Pairing also requires the original signed-in user and a code from this browser.
export async function spotifyCallback(req, res) {
  res.set('Cache-Control', 'no-store').type('text');
  try {
    const pin = await finishSpotify(req.query);
    res.send(
      'Return to your TamilTune import window and enter this code within two minutes: ' +
        pin +
        '. Never share it.'
    );
  } catch {
    res
      .status(400)
      .send('Unable to authorize Spotify. Return to TamilTune and try again.');
  }
}
