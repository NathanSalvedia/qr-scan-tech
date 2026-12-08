import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { sql } from 'drizzle-orm';
import authRouter from './routes/auth.js';
import dashboardRouter from './routes/dashboard.js';
import boxesRouter from './routes/boxes.js';
import techniciansRouter from './routes/technicians.js';
import logsRouter from './routes/logs.js';
import settingsRouter from './routes/settings.js';
import subscribersRouter from './routes/subscribers.js';
import { getJwtSecret } from './middleware/auth.js';
import { db, syncNeonToLocal } from './db/index.js';

// Load environment variables from root .env
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

// Fail fast if JWT_SECRET is missing; warn if weak
const configuredJwtSecret = getJwtSecret();
if (configuredJwtSecret.length < 32 || configuredJwtSecret === 'secret') {
  console.warn(
    '⚠️ [SECURITY] JWT_SECRET is shorter than 32 characters or uses a weak value. Rotate it to a strong random secret for production.'
  );
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;

const isProductionEnv =
  process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const buildAllowedOrigins = (): Set<string> => {
  const origins = new Set<string>([
    'https://qr-scan-tech.vercel.app',
  ]);
  if (process.env.VERCEL_URL) {
    origins.add(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    origins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const raw of process.env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = raw.trim().replace(/\/+$/, '');
      if (trimmed) origins.add(trimmed);
    }
  }
  return origins;
};

const allowedOrigins = buildAllowedOrigins();
const DEV_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i;

// Security Headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Origin-restricted CORS (allows mobile native clients without an Origin header)
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.has(normalized)) {
        return callback(null, true);
      }
      if (!isProductionEnv && DEV_ORIGIN_REGEX.test(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Client-Platform',
      'Bypass-Tunnel-Reminder',
    ],
  })
);

// Route-scoped JSON limits: 10mb ONLY on /api/logs (for base64 field audit photos), 512kb everywhere else
const standardJsonParser = express.json({ limit: '512kb' });
const largeLogJsonParser = express.json({ limit: '10mb' });

app.use('/api/logs', largeLogJsonParser);
app.use((req, res, next) => {
  if (req.path.startsWith('/api/logs')) return next();
  return standardJsonParser(req, res, next);
});

// Automatically mirror Neon -> Local PostgreSQL after any write operation (POST / PUT / PATCH / DELETE)
if (!process.env.VERCEL) {
  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          setTimeout(() => {
            syncNeonToLocal(false).catch(() => {});
          }, 200);
        }
      });
    }
    next();
  });
}

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/boxes', boxesRouter);
app.use('/api/technicians', techniciansRouter);
app.use('/api/logs', logsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/subscribers', subscribersRouter);

// Health check endpoints (minimal liveness probe — no schema/credentials metadata)
const handleHealthCheck = async (_req: express.Request, res: express.Response) => {
  try {
    await db.execute(sql`SELECT 1`);
    return res.status(200).json({
      status: 'ok',
      service: 'qr-scan-tech-backend',
      timestamp: new Date().toISOString(),
      database: 'connected',
    });
  } catch (err: any) {
    console.error('Health check DB probe failed:', err?.message || err);
    return res.status(503).json({
      status: 'degraded',
      service: 'qr-scan-tech-backend',
      timestamp: new Date().toISOString(),
      database: 'unavailable',
    });
  }
};

app.get('/health', handleHealthCheck);
app.get('/api/health', handleHealthCheck);

// Start Express Server explicitly when running directly (standalone / local dev)
if (!process.env.VERCEL) {
  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`🚀 Backend server is running on http://localhost:${PORT}`);
    console.log(`🔐 Auth API: http://localhost:${PORT}/api/auth`);
    console.log(`📊 Dashboard API: http://localhost:${PORT}/api/dashboard`);
    console.log(`📦 Boxes API: http://localhost:${PORT}/api/boxes`);
    console.log(`👷 Technicians API: http://localhost:${PORT}/api/technicians`);
    console.log(`📋 Activity Logs API: http://localhost:${PORT}/api/logs`);

    // Initial sync from Neon Cloud -> Local PostgreSQL 18 on startup
    syncNeonToLocal(true).catch(() => {});

    // Keep Local PostgreSQL 18 in sync with Neon Cloud every 15 seconds
    setInterval(() => {
      syncNeonToLocal(false).catch(() => {});
    }, 15000);
  });
}

export default app;
