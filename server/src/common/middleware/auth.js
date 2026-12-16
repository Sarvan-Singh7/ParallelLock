/**
 * auth.js – Authentication middleware
 *
 * - requireAuth: Enforces a valid HS256 JWT in Authorization: Bearer <token>. Returns 401 if missing/invalid.
 * - requireActiveUser: Verifies the authenticated user still exists in the database (rejects deleted users with 401).
 * - optionalAuth: Parses HS256 JWT if present; attaches user or sets req.user = null without failing.
 */
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { errors } from '../errors.js';
import { authRepo } from '../../modules/auth/auth.repo.js';

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice(7).trim();
}

export function requireAuth(req, _res, next) {
  const token = extractToken(req);
  if (!token) {
    return next(errors.unauthorized());
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!payload || !payload.sub) {
      return next(errors.unauthorized());
    }
    req.user = {
      id: payload.sub,
      name: payload.name,
    };
    next();
  } catch {
    next(errors.unauthorized());
  }
}

export async function requireActiveUser(req, _res, next) {
  if (!req.user?.id || !/^\d+$/.test(String(req.user.id))) {
    return next(errors.unauthorized());
  }

  try {
    const user = await authRepo.findById(req.user.id);
    if (!user) {
      return next(errors.unauthorized());
    }
    next();
  } catch {
    next(errors.unauthorized());
  }
}

export function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    req.user = {
      id: payload.sub,
      name: payload.name,
    };
  } catch {
    req.user = null;
  }
  next();
}
