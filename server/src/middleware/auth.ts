import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { db, ensureSecuritySchema } from '../db/index.js';
import { users } from '../db/schema.js';

export interface AuthUserPayload {
  id: string;
  email: string;
  role: 'user' | 'admin';
  tv?: number;
  iat?: number;
}

// Extend Express Request interface to include user
export interface AuthenticatedRequest extends Request {
  user?: AuthUserPayload;
}

/**
 * Resolves the required JWT signing secret from the environment.
 * Fails loudly instead of silently falling back to a hardcoded secret.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error(
      'FATAL: JWT_SECRET environment variable is missing. Refusing to sign or verify tokens.'
    );
  }
  return secret;
}

/**
 * 1. requireAuth Middleware
 * Verifies JWT token from Authorization header (Bearer <token>),
 * checks live user activation status, and enforces integer `token_version` revocation.
 */
export const requireAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Access Denied: No authorization token provided.',
    });
  }

  const token = authHeader.split(' ')[1];

  let jwtSecret: string;
  try {
    jwtSecret = getJwtSecret();
  } catch (configErr: any) {
    console.error(configErr.message);
    return res.status(500).json({
      success: false,
      message: 'Server authentication is not properly configured.',
    });
  }

  let decoded: AuthUserPayload;
  try {
    decoded = jwt.verify(token, jwtSecret) as AuthUserPayload;
  } catch {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token. Please log in again.',
    });
  }

  if (!decoded?.id) {
    return res.status(401).json({
      success: false,
      message: 'Invalid session token. Please log in again.',
    });
  }

  try {
    await ensureSecuritySchema();
    const [dbUser] = await db
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        tokenVersion: users.tokenVersion,
      })
      .from(users)
      .where(eq(users.id, decoded.id))
      .limit(1);

    if (!dbUser || !dbUser.isActive) {
      return res.status(401).json({
        success: false,
        code: 'ACCOUNT_INACTIVE',
        message: 'Your account is inactive or no longer authorized. Please contact an administrator.',
      });
    }

    const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 0;
    if (tokenTv !== dbUser.tokenVersion) {
      return res.status(401).json({
        success: false,
        code: 'TOKEN_REVOKED',
        message: 'Your session has been signed out or expired. Please log in again.',
      });
    }

    req.user = {
      id: dbUser.id,
      email: dbUser.email,
      role: dbUser.role,
      tv: dbUser.tokenVersion,
      iat: decoded.iat,
    };
    next();
  } catch (err: any) {
    console.error('[Auth] Session verification error:', err?.message || err);
    return res.status(503).json({
      success: false,
      message: 'Unable to verify session right now. Please try again.',
    });
  }
};

/**
 * 2. requireRole / requireAdmin Middleware (RBAC)
 * Ensures only users with the required role can proceed
 */
export const requireRole = (allowedRole: 'user' | 'admin') => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: Authentication required.',
      });
    }

    if (req.user.role !== allowedRole) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: This action requires '${allowedRole}' privileges.`,
      });
    }

    next();
  };
};

/**
 * Convenience helper for Admin-only routes
 */
export const requireAdmin = [requireAuth, requireRole('admin')];
