import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { requireEnv } from '../../config/env';
import { findSessionVersion, readTokenVersion } from '../../services/sessionService';

interface AuthTokenPayload {
  id: string;
  v?: unknown;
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
  return next();
};
