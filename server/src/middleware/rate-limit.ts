import { Request, Response, NextFunction } from 'express';
import { and, eq, gt, sql } from 'drizzle-orm';
import { db, ensureSecuritySchema } from '../db/index.js';
import { otps } from '../db/schema.js';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  keyByEmail?: boolean;
  keyByUserId?: boolean;
  message?: string;
}

/**
 * Resolves the trusted client IP.
 * Never trusts client-spoofable leftmost X-Forwarded-For values:
 * - On Vercel, prefers Vercel's edge-injected `x-vercel-forwarded-for`.
 * - Otherwise uses Express `req.ip` (configured with `app.set('trust proxy', 1)`).
 */
export function getClientIp(req: Request): string {
  const vercelForwarded = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelForwarded === 'string' && vercelForwarded.trim()) {
    const parts = vercelForwarded
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function pruneExpired(store: Map<string, RateLimitBucket>, now: number) {
  if (store.size < 1000) return;
  for (const [key, bucket] of store.entries()) {
    if (bucket.resetAt <= now) {
      store.delete(key);
    }
  }
}

async function incrementDbRateLimit(
  key: string,
  windowMs: number
): Promise<{ count: number; resetAtMs: number }> {
  await ensureSecuritySchema();
  const nextReset = new Date(Date.now() + windowMs);

  const result: any = await db.execute(sql`
    INSERT INTO rate_limits (key, count, reset_at)
    VALUES (${key}, 1, ${nextReset})
    ON CONFLICT (key) DO UPDATE
    SET
      count = CASE
        WHEN rate_limits.reset_at <= NOW() THEN 1
        ELSE rate_limits.count + 1
      END,
      reset_at = CASE
        WHEN rate_limits.reset_at <= NOW() THEN EXCLUDED.reset_at
        ELSE rate_limits.reset_at
      END
    RETURNING count, reset_at;
  `);

  const row = result?.rows ? result.rows[0] : result?.[0];
  const count = Number(row?.count ?? 1);
  const resetAtMs = row?.reset_at
    ? new Date(row.reset_at).getTime()
    : nextReset.getTime();

  // Opportunistic lightweight cleanup (1% of requests) so table stays tiny
  if (Math.random() < 0.01) {
    db.execute(sql`DELETE FROM rate_limits WHERE reset_at < NOW() - INTERVAL '1 hour'`).catch(
      () => {}
    );
  }

  return { count, resetAtMs };
}

/**
 * Serverless-safe rate limiter backed by Neon PostgreSQL (`rate_limits` table),
 * with an automatic in-memory fallback if the database is transiently unreachable.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const fallbackStore = new Map<string, RateLimitBucket>();
  const {
    windowMs,
    max,
    keyPrefix,
    keyByEmail = false,
    keyByUserId = false,
    message = 'Too many requests. Please wait a few minutes and try again.',
  } = options;

  return async (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const ip = getClientIp(req);
    const rawEmail =
      keyByEmail && typeof req.body?.email === 'string'
        ? req.body.email.toLowerCase().trim()
        : '';
    const authUserId = keyByUserId ? String((req as any).user?.id || '') : '';

    let key = `${keyPrefix}:${ip}`;
    if (authUserId) {
      key = `${keyPrefix}:u:${authUserId}`;
    } else if (rawEmail) {
      key = `${keyPrefix}:${ip}:${rawEmail}`;
    }
    key = key.slice(0, 255);

    let count = 1;
    let resetAtMs = now + windowMs;

    try {
      const dbBucket = await incrementDbRateLimit(key, windowMs);
      count = dbBucket.count;
      resetAtMs = dbBucket.resetAtMs;
    } catch (err: any) {
      console.warn('[RateLimit] Falling back to in-memory bucket:', err?.message || err);
      pruneExpired(fallbackStore, now);
      let bucket = fallbackStore.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs };
        fallbackStore.set(key, bucket);
      }
      bucket.count += 1;
      count = bucket.count;
      resetAtMs = bucket.resetAt;
    }

    const remaining = Math.max(0, max - count);
    const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - now) / 1000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(resetAtMs / 1000)));

    if (count > max) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        message,
        retryAfterSeconds: retryAfterSec,
      });
    }

    next();
  };
}

/**
 * DB-backed failed OTP attempt tracker.
 * Atomically increments `otps.attempts` on active unused OTPs for (email, mode)
 * and invalidates them (`is_used = true`) once `maxAttempts` is reached.
 */
export async function recordFailedOtpAttempt(
  email: string,
  mode: string,
  maxAttempts = 5
): Promise<{ locked: boolean; attempts: number; remaining: number }> {
  const cleanEmail = email.toLowerCase().trim();
  const now = new Date();

  const updatedRows = await db
    .update(otps)
    .set({
      attempts: sql`${otps.attempts} + 1`,
      isUsed: sql`CASE WHEN ${otps.attempts} + 1 >= ${maxAttempts} THEN true ELSE ${otps.isUsed} END`,
    })
    .where(
      and(
        eq(otps.email, cleanEmail),
        eq(otps.mode, mode),
        eq(otps.isUsed, false),
        gt(otps.expiresAt, now)
      )
    )
    .returning({ attempts: otps.attempts, isUsed: otps.isUsed });

  if (updatedRows.length === 0) {
    return { locked: false, attempts: 0, remaining: maxAttempts };
  }

  const maxRecorded = Math.max(...updatedRows.map((r) => Number(r.attempts || 0)));
  const locked = maxRecorded >= maxAttempts || updatedRows.every((r) => r.isUsed);
  const remaining = Math.max(0, maxAttempts - maxRecorded);

  return { locked, attempts: maxRecorded, remaining };
}
