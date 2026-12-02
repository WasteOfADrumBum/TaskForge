import { createHash } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { MemoryStore, rateLimit } from 'express-rate-limit';

const MINUTE = 60_000;
type TimingOptions = {
  loginAccountWindowMs?: number;
  registerAccountWindowMs?: number;
  loginCapacityWindowMs?: number;
  registerCapacityWindowMs?: number;
  forgotAccountWindowMs?: number;
  forgotCapacityWindowMs?: number;
  resetCapacityWindowMs?: number;
  oauthCapacityWindowMs?: number;
  oauthStartCapacityWindowMs?: number;
  demoCapacityWindowMs?: number;
  demoClientWindowMs?: number;
};

// Render's exact forwarded-header trust boundary is not established. Account keys
// never use IP/proxy headers, and the first limiter bounds rotating-account traffic.
const accountKey = (req: Request): string => {
  const body: unknown = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'invalid-account';
  const email = (body as Record<string, unknown>).email;
  if (typeof email !== 'string') return 'invalid-account';
  const normalized = email.trim().toLowerCase();
  if (
    normalized.length > 254 ||
    [...normalized].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) {
    return 'invalid-account';
  }
  return createHash('sha256').update(normalized).digest('hex');
};

// Best effort only, for the demo bucket: Render's proxy appends the address it saw as the last
// X-Forwarded-For entry (earlier entries are whatever the client sent). Hashed, never stored.
// If that hop is a shared edge address, clients behind it share one bucket.
export const demoClientKey = (req: Request): string => {
  const forwarded = req.headers['x-forwarded-for'];
  const chain = (Array.isArray(forwarded) ? forwarded.join(',') : (forwarded ?? '')).split(',');
  const last = chain[chain.length - 1]?.trim();
  const address = last || req.socket.remoteAddress || 'unknown';
  return createHash('sha256').update(address.slice(0, 64)).digest('hex');
};

// Each factory owns independent stores: no cross-endpoint counters or test bypass.
// MemoryStore resets at restart and is not shared across service instances.
export const createAuthRateLimiters = (timings: TimingOptions = {}) => {
  const stores: MemoryStore[] = [];
  const make = (
    identifier: string,
    windowMs: number,
    limit: number,
    keyGenerator: (req: Request) => string,
    skipSuccessfulRequests = false,
    skipFailedRequests = false,
  ): RequestHandler => {
    const store = new MemoryStore();
    stores.push(store);
    return rateLimit({
      identifier,
      windowMs,
      limit,
      store,
      keyGenerator,
      skipSuccessfulRequests,
      skipFailedRequests,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) => {
        const info = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit;
        const resetTime = info?.resetTime?.getTime() ?? Date.now() + windowMs;
        const retrySeconds = Math.max(1, Math.ceil((resetTime - Date.now()) / 1000));
        res.set('Retry-After', String(retrySeconds));
        res.set('Cache-Control', 'no-store');
        res.status(429).json({
          message: `Too many authentication attempts. Try again in ${retrySeconds} seconds.`,
        });
      },
    });
  };

  return {
    login: [
      make('login-capacity', timings.loginCapacityWindowMs ?? MINUTE, 120, () => 'capacity'),
      make('login-account', timings.loginAccountWindowMs ?? 15 * MINUTE, 10, accountKey, true),
    ],
    register: [
      make(
        'register-capacity',
        timings.registerCapacityWindowMs ?? 15 * MINUTE,
        20,
        () => 'capacity',
      ),
      make('register-account', timings.registerAccountWindowMs ?? 60 * MINUTE, 5, accountKey),
    ],
    // Few emails per account and a global ceiling keep the endpoint from being used to spam.
    forgotPassword: [
      make('forgot-capacity', timings.forgotCapacityWindowMs ?? 15 * MINUTE, 30, () => 'capacity'),
      make('forgot-account', timings.forgotAccountWindowMs ?? 60 * MINUTE, 3, accountKey),
    ],
    // Tokens carry 256 bits, so guessing is infeasible; this only bounds request volume.
    resetPassword: [
      make('reset-capacity', timings.resetCapacityWindowMs ?? 15 * MINUTE, 30, () => 'capacity'),
    ],
    // Demos: a per-client bucket stops one client from taking every slot; the overall bucket
    // bounds total creation. Refused requests (busy, off) do not use up the overall bucket.
    demo: [
      make('demo-client', timings.demoClientWindowMs ?? 60 * MINUTE, 10, demoClientKey),
      make(
        'demo-capacity',
        timings.demoCapacityWindowMs ?? 15 * MINUTE,
        60,
        () => 'capacity',
        false,
        true,
      ),
    ],
    // Google and GitHub sign-in: state, PKCE and 256-bit tickets stop guessing; these bound volume.
    // Starting a flow costs no database work, so it has its own bucket and cannot use up the one
    // that finishing sign-ins depends on.
    oauthStart: [
      make(
        'oauth-start-capacity',
        timings.oauthStartCapacityWindowMs ?? 15 * MINUTE,
        300,
        () => 'capacity',
      ),
    ],
    oauth: [
      make('oauth-capacity', timings.oauthCapacityWindowMs ?? 15 * MINUTE, 300, () => 'capacity'),
    ],
    shutdown: () => stores.forEach((store) => store.shutdown()),
  };
};
