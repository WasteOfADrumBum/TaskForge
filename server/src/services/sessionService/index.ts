import jwt from 'jsonwebtoken';
import { requireEnv } from '../../config/env';
import { User } from '../../models/userModel';
import { isObjectIdString } from '../../utils/objectId';

export const SESSION_TTL = '7d';

// Sign-in tokens carry the account's tokenVersion as `v`. Completing a password reset bumps the
// stored version, so every token issued before the reset stops working (KAN-82).
// A demo session (KAN-87) carries `demo: true` and expires with its throwaway account.
export const signSessionToken = (
  userId: string,
  tokenVersion = 0,
  demo?: { expiresInSeconds: number },
) =>
  jwt.sign(
    demo ? { id: userId, v: tokenVersion, demo: true } : { id: userId, v: tokenVersion },
    requireEnv('JWT_SECRET'),
    { expiresIn: demo ? demo.expiresInSeconds : SESSION_TTL },
  );

// A token minted before KAN-82 has no `v`; it counts as version 0, so existing sign-ins keep
// working until the account's first reset.
export const readTokenVersion = (payload: { v?: unknown }) =>
  typeof payload.v === 'number' && Number.isInteger(payload.v) && payload.v >= 0 ? payload.v : 0;

// The account's current version. An id with no account record has nothing to revoke and counts
// as version 0, which keeps the behaviour from before KAN-82 for such tokens.
export const findSessionVersion = async (userId: string): Promise<number> => {
  if (!isObjectIdString(userId)) return 0;
  const user = await User.findById(userId).select('tokenVersion').lean<{ tokenVersion?: number }>();
  return user?.tokenVersion ?? 0;
};

// A demo session (KAN-87) works only while its throwaway account exists, so nothing can be written
// for an account the sweep has already removed.
export const demoAccountActive = async (userId: string): Promise<boolean> => {
  if (!isObjectIdString(userId)) return false;
  return Boolean(await User.exists({ _id: userId, demoExpiresAt: { $type: 'date' } }));
};
