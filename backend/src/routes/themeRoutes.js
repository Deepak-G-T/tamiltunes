import express from 'express';
import rateLimit from 'express-rate-limit';
import { getPaletteForImageUrl } from '../services/theme/paletteService.js';

const router = express.Router();

const themePaletteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?.id ? `u:${req.user.id}` : `ip:${req.ip}`),
  message: { success: false, message: 'Too many theme palette requests, please slow down' },
});

router.get('/palette', themePaletteLimiter, async (req, res) => {
  try {
    const { img } = req.query;
    const { palette, cached } = await getPaletteForImageUrl(img);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.json({ success: true, cached, palette });
  } catch (err) {
    const status = err?.status || 500;
    return res.status(status).json({
      success: false,
      message: err?.message || 'Failed to extract theme palette',
    });
  }
});

export default router;
