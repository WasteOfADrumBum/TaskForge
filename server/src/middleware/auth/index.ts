import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { requireEnv } from '../../config/env';
import { MemoryStore, rateLimit } from 'express-rate-limit';
import {
  demoAccountActive,
  findSessionVersion,
  readTokenVersion,
} from '../../services/sessionService';

// A demo session (KAN-87) may change its sample workspace, within limits that keep one visitor
// from filling the free database: small request bodies and a bounded number of writes.
export const DEMO_WRITE_LIMIT = 150;
export const DEMO_BODY_MAX_BYTES = 16 * 1024;
const demoWrites = rateLimit({
  identifier: 'demo-writes',
  windowMs: 2 * 60 * 60 * 1000,
  limit: DEMO_WRITE_LIMIT,
  store: new MemoryStore(),
  keyGenerator: (req) => String(req.userId),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    message: 'This demo has reached its limit of changes. Create a free account to keep going.',
  },
});
const isWrite = (method: string) => !['GET', 'HEAD', 'OPTIONS'].includes(method);

interface AuthTokenPayload {
  id: string;
  v?: unknown;
  demo?: unknown;
}

const INVALID_TOKEN = { message: 'Invalid or expired token' };

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
  const authorization = req.header('Authorization');

  if (!authorization || !authorization.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  const token = authorization.slice(7).trim();

  if (!token) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  let payload: AuthTokenPayload;
  try {
    const decoded = jwt.verify(token, requireEnv('JWT_SECRET'));

    if (typeof decoded === 'string' || typeof decoded.id !== 'string' || !decoded.id) {
      return res.status(401).json(INVALID_TOKEN);
    }
    payload = decoded as AuthTokenPayload;
  } catch {
    return res.status(401).json(INVALID_TOKEN);
  }

  let currentVersion: number;
  try {
    currentVersion = await findSessionVersion(payload.id);
  } catch {
    // Fail closed: without the account's version a revoked token could slip through.
    return res.status(503).json({ message: 'Sign-in check is unavailable. Try again shortly.' });
  }

  // A token from before the account's latest password reset no longer signs anyone in.
  if (readTokenVersion(payload) !== currentVersion) {
    return res.status(401).json(INVALID_TOKEN);
  }

  req.userId = payload.id;
  if (payload.demo === true) {
    try {
      if (!(await demoAccountActive(payload.id))) return res.status(401).json(INVALID_TOKEN);
    } catch {
      return res.status(503).json({ message: 'Sign-in check is unavailable. Try again shortly.' });
    }
    if (isWrite(req.method)) {
      // A local model's answer (KAN-86) is bounded by the relay itself instead.
      const limit = req.originalUrl.split('?')[0].endsWith('/browser-result')
        ? 64 * 1024
        : DEMO_BODY_MAX_BYTES;
      if (Number(req.headers['content-length'] ?? 0) > limit) {
        return res.status(413).json({ message: 'That is too large for the demo.' });
      }
      return demoWrites(req, res, next);
    }
  }
  return next();
};
