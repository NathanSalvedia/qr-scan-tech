import { Request, Response, NextFunction } from 'express';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  keyByEmail?: boolean;
  message?: string;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return String(forwarded[0]).split(',')[0].trim();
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

/**
 * Lightweight sliding-window rate limiter middleware for auth & OTP routes.
 * Note: On serverless platforms (e.g., Vercel), each warm instance maintains its own
 * in-memory store; for strict multi-region global quotas, pair with an external store.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const store = new Map<string, RateLimitBucket>();
  const {
    windowMs,
    max,
    keyPrefix,
    keyByEmail = false,
    message = 'Too many requests. Please wait a few minutes and try again.',
  } = options;

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    pruneExpired(store, now);

    const ip = getClientIp(req);
    const rawEmail =
      keyByEmail && typeof req.body?.email === 'string'
        ? req.body.email.toLowerCase().trim()
        : '';
    const key = rawEmail ? `${keyPrefix}:${ip}:${rawEmail}` : `${keyPrefix}:${ip}`;

    let bucket = store.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      store.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, max - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > max) {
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

// Per-account failed OTP attempt tracker (invalidates active OTP after max failed tries)
const otpAttemptStore = new Map<string, RateLimitBucket>();
const OTP_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export function recordFailedOtpAttempt(
  email: string,
  mode: string,
  maxAttempts = 5
): { locked: boolean; attempts: number; remaining: number } {
  const now = Date.now();
  pruneExpired(otpAttemptStore, now);

  const key = `${email.toLowerCase().trim()}:${mode}`;
  let bucket = otpAttemptStore.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + OTP_ATTEMPT_WINDOW_MS };
    otpAttemptStore.set(key, bucket);
  }

  bucket.count += 1;
  const locked = bucket.count >= maxAttempts;
  const remaining = Math.max(0, maxAttempts - bucket.count);

  if (locked) {
    otpAttemptStore.delete(key);
  }

  return { locked, attempts: bucket.count, remaining };
}

export function clearOtpAttempts(email: string, mode: string) {
  otpAttemptStore.delete(`${email.toLowerCase().trim()}:${mode}`);
}
