import {spotifyCallback} from './controllers/directImportController.js';
import { initMonitoring } from './monitoring.js';
import { songVideoRoutes, adminVideoRoutes } from './routes/songVideoRoutes.js';
import express from 'express';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { config } from './config/env.js';
import { db } from './prisma/client.js';
import { musicService } from './services/music/providerManager.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import { getReadinessState } from './startup.js';
import { errorHandler } from './middleware/errorHandler.js';
import { loginGate } from './middleware/auth.js';

// Route imports
import authRoutes from './routes/authRoutes.js';
import musicRoutes from './routes/musicRoutes.js';
import playlistRoutes from './routes/playlistRoutes.js';
import favoriteRoutes from './routes/favoriteRoutes.js';
import historyRoutes from './routes/historyRoutes.js';
import profileRoutes from './routes/profileRoutes.js';
import userRoutes from './routes/userRoutes.js';
import relatedRoutes from './routes/relatedRoutes.js';
import meRoutes from './routes/meRoutes.js';
import homeRoutes from './routes/homeRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import themeRoutes from './routes/themeRoutes.js';
import songReportRoutes from './routes/songReportRoutes.js';
import discoveryRoutes from './routes/discoveryRoutes.js';
import { getDiscoveryAiHealth } from './controllers/discoveryController.js';
import appUpdateRoutes from './routes/appUpdateRoutes.js';
import importRoutes from './routes/importRoutes.js';
import v2CatalogRoutes from './routes/v2CatalogRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initMonitoring(); // error reporting: on only when SENTRY_DSN is set
const app = express();

// Behind Render/Vercel proxies: needed so rate limiting sees the real client IP
app.set('trust proxy', config.trustProxy);

// Security Middlewares
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use((req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

// Allowed origins whitelist
const ALLOWED_ORIGINS = [
  'https://in-five-11.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5173'
];

const customOrigins = config.corsOrigin ? config.corsOrigin.split(',').map((o) => o.trim()) : [];

// Build preview regex strictly from VERCEL_TEAM_SLUG without guessing
export const getPreviewRegex = (teamSlug = config.vercelTeamSlug) => {
  if (!teamSlug) return null;
  const escapedSlug = teamSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^https:\\/\\/(?:in-five-11|frontend)(?:-[a-zA-Z0-9_-]+)?-${escapedSlug}\\.vercel\\.app$`);
};

export const isOriginAllowed = (origin, teamSlug = config.vercelTeamSlug) => {
  if (!origin) return true; // Server-to-server, curl, mobile native
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  if (customOrigins.includes(origin)) return true;
  const previewRegex = getPreviewRegex(teamSlug);
  if (previewRegex && previewRegex.test(origin)) return true;
  return false;
};

app.use(cors({
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  credentials: true
}));

app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    if (req.headers.range || req.path.includes('/stream') || req.path.startsWith('/audio') || req.path.startsWith('/local-songs')) {
      return false;
    }
    const ct = String(res.getHeader('Content-Type') || '');
    if (/^(?:audio|video)\//i.test(ct)) return false;
    return compression.filter(req, res);
  },
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Apply rate limiter to /api
app.use('/api', apiLimiter);

// Trimmed health check handler returning status, uptime, and in-memory readiness
const healthHandler = (req, res) => {
  const readiness = getReadinessState();
  res.json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    ready: readiness.ready,
    db: readiness.db
  });
};

// Expose both /health and /api/health
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

// Public Auth Routes & Health
app.get('/api/playlists/import/spotify/callback', spotifyCallback);
app.use('/api/app', appUpdateRoutes);
app.use('/api/auth', authRoutes);
app.get('/api/discovery/ai-health', getDiscoveryAiHealth);
// Protected resource routes gated by loginGate (enforces 401 when REQUIRE_LOGIN=true)
app.use('/api/music', loginGate, musicRoutes);
app.use('/api/v2', loginGate, v2CatalogRoutes);
app.use('/api/playlists', loginGate, playlistRoutes);
app.use('/api/favorites', loginGate, favoriteRoutes);
app.use('/api/history', loginGate, historyRoutes);
app.use('/api', loginGate, relatedRoutes);
app.use('/api/me', loginGate, meRoutes);
app.use('/api/home', loginGate, homeRoutes);
app.use('/api/discovery', loginGate, discoveryRoutes);
app.use('/api/import', loginGate, importRoutes);
app.use('/api/profile', loginGate, profileRoutes);
app.use('/api/users', loginGate, userRoutes);
app.use('/api/theme', loginGate, themeRoutes);
app.use('/api', loginGate, songReportRoutes);
app.use('/api', loginGate, songVideoRoutes);
app.use('/api/admin/videos', adminVideoRoutes);
app.use('/api/admin', adminRoutes);

// 404 Handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Endpoint ${req.method} ${req.originalUrl} not found`
  });
});

// Centralized Error Handler
app.use(errorHandler);

export default app;
