import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { requireEnv } from '../../config/env';
import { OAuthTicket } from '../../models/oauthTicketModel';
import { User, OAUTH_PROVIDERS, type OAuthProvider } from '../../models/userModel';
import { readAppUrl } from '../mailService';

// Google and GitHub sign-in on TaskForge's own server (KAN-84). No outside auth vendor: the
// authorization-code flow with PKCE runs here, and sessions stay TaskForge's own JWTs.

export const isOAuthProvider = (value: unknown): value is OAuthProvider =>
  typeof value === 'string' && (OAUTH_PROVIDERS as readonly string[]).includes(value);

interface ProviderEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
}
const ENDPOINTS: Record<OAuthProvider, ProviderEndpoints> = {
  google: {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
  },
  github: {
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
  },
};

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}
export interface OAuthConfig {
  callbackBase: string;
  appUrl: string;
  clients: Partial<Record<OAuthProvider, OAuthClient>>;
}

const readClient = (id?: string, secret?: string): OAuthClient | undefined => {
  const clientId = id?.trim();
  const clientSecret = secret?.trim();
  if (!clientId || !clientSecret) return undefined;
  if (!/^[\w.-]{8,200}$/.test(clientId) || clientSecret.length > 200) return undefined;
  return { clientId, clientSecret };
};

// Off unless the callback base, the app URL and at least one provider's client are configured.
export const readOAuthConfig = (env: NodeJS.ProcessEnv = process.env): OAuthConfig | null => {
  const callbackBase = readAppUrl(env.OAUTH_CALLBACK_BASE?.trim());
  const appUrl = readAppUrl(env.APP_URL?.trim());
  if (!callbackBase || !appUrl) return null;
  const clients: OAuthConfig['clients'] = {};
  const google = readClient(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  const github = readClient(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET);
  if (google) clients.google = google;
  if (github) clients.github = github;
  return Object.keys(clients).length ? { callbackBase, appUrl, clients } : null;
};

export const enabledProviders = (config = readOAuthConfig()) =>
  Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, !!config?.clients[p]])) as Record<
    OAuthProvider,
    boolean
  >;

export const callbackUrl = (config: OAuthConfig, provider: OAuthProvider) =>
  `${config.callbackBase}/api/auth/oauth/${provider}/callback`;

// --- Signed state cookie -------------------------------------------------------------------
// The flow's state, PKCE verifier and mode live in an HttpOnly cookie on the API, signed with a
// key derived from JWT_SECRET, so nothing has to be stored server-side between the two legs.
export const STATE_COOKIE = 'tf_oauth';
export const STATE_TTL_SECONDS = 600;
export interface OAuthState {
  state: string;
  verifier: string;
  provider: OAuthProvider;
  mode: 'signin' | 'link';
  userId?: string;
  exp: number;
}
const stateKey = () =>
  createHmac('sha256', requireEnv('JWT_SECRET')).update('taskforge-oauth-state-v1').digest();
const b64 = (value: Buffer | string) => Buffer.from(value).toString('base64url');

export const sealState = (value: OAuthState) => {
  const payload = b64(JSON.stringify(value));
  const signature = createHmac('sha256', stateKey()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
};

export const openState = (cookie: string | undefined, now = Date.now()): OAuthState | null => {
  if (!cookie || cookie.length > 2048) return null;
  const [payload, signature, extra] = cookie.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const expected = createHmac('sha256', stateKey()).update(payload).digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as OAuthState;
    if (
      typeof value.state !== 'string' ||
      typeof value.verifier !== 'string' ||
      !isOAuthProvider(value.provider) ||
      (value.mode !== 'signin' && value.mode !== 'link') ||
      (value.mode === 'link' && typeof value.userId !== 'string') ||
      typeof value.exp !== 'number' ||
      value.exp * 1000 < now
    )
      return null;
    return value;
  } catch {
    return null;
  }
};

export const readCookie = (header: string | undefined, name: string) => {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
};

export const stateCookieHeader = (value: string, maxAge: number, secure: boolean) =>
  [
    `${STATE_COOKIE}=${value}`,
    'Path=/api/auth/oauth',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ].join('; ');

// --- Authorization request ------------------------------------------------------------------
export const newFlow = (
  provider: OAuthProvider,
  mode: OAuthState['mode'],
  userId?: string,
  now = Date.now(),
): OAuthState => ({
  state: randomBytes(32).toString('base64url'),
  verifier: randomBytes(48).toString('base64url'),
  provider,
  mode,
  ...(userId && { userId }),
  exp: Math.floor(now / 1000) + STATE_TTL_SECONDS,
});

export const authorizeUrl = (config: OAuthConfig, flow: OAuthState) => {
  const client = config.clients[flow.provider];
  if (!client) throw new OAuthError('provider-disabled');
  const endpoints = ENDPOINTS[flow.provider];
  const url = new URL(endpoints.authorizeUrl);
  url.searchParams.set('client_id', client.clientId);
  url.searchParams.set('redirect_uri', callbackUrl(config, flow.provider));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', endpoints.scope);
  url.searchParams.set('state', flow.state);
  url.searchParams.set(
    'code_challenge',
    createHash('sha256').update(flow.verifier).digest('base64url'),
  );
  url.searchParams.set('code_challenge_method', 'S256');
  if (flow.provider === 'google') url.searchParams.set('prompt', 'select_account');
  if (flow.provider === 'github') url.searchParams.set('allow_signup', 'true');
  return url.toString();
};

// --- Errors shown to the user (fixed codes only; never provider text) -----------------------
export const OAUTH_ERROR_CODES = [
  'provider-disabled',
  'cancelled',
  'invalid-state',
  'provider-error',
  'email-unverified',
  'email-in-use',
  'identity-in-use',
  'account-missing',
] as const;
export type OAuthErrorCode = (typeof OAUTH_ERROR_CODES)[number];
export class OAuthError extends Error {
  constructor(public readonly code: OAuthErrorCode) {
    super(code);
    this.name = 'OAuthError';
  }
}

// --- Code exchange and identity --------------------------------------------------------------
export interface ProviderIdentity {
  provider: OAuthProvider;
  subject: string;
  email: string;
}
type Fetch = typeof globalThis.fetch;
const TIMEOUT_MS = 10_000;

const readJsonResponse = async (response: Response): Promise<Record<string, unknown>> => {
  if (!response.ok) throw new OAuthError('provider-error');
  const text = await response.text();
  if (text.length > 64 * 1024) throw new OAuthError('provider-error');
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new OAuthError('provider-error');
    return value as Record<string, unknown>;
  } catch {
    throw new OAuthError('provider-error');
  }
};

const call = async (fetchFn: Fetch, url: string, init: RequestInit) => {
  try {
    return await fetchFn(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new OAuthError('provider-error');
  }
};

const normalizeEmail = (value: unknown) =>
  typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    ? value.trim().toLowerCase()
    : null;

export const fetchIdentity = async (
  config: OAuthConfig,
  flow: OAuthState,
  code: string,
  fetchFn: Fetch = globalThis.fetch,
): Promise<ProviderIdentity> => {
  const client = config.clients[flow.provider];
  if (!client) throw new OAuthError('provider-disabled');
  const token = await readJsonResponse(
    await call(fetchFn, ENDPOINTS[flow.provider].tokenUrl, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: client.clientId,
        client_secret: client.clientSecret,
        code,
        code_verifier: flow.verifier,
        redirect_uri: callbackUrl(config, flow.provider),
        grant_type: 'authorization_code',
      }).toString(),
    }),
  );
  const accessToken = token.access_token;
  if (typeof accessToken !== 'string' || !accessToken || accessToken.length > 4096)
    throw new OAuthError('provider-error');
  const auth = { authorization: `Bearer ${accessToken}`, accept: 'application/json' };

  if (flow.provider === 'google') {
    const info = await readJsonResponse(
      await call(fetchFn, 'https://openidconnect.googleapis.com/v1/userinfo', { headers: auth }),
    );
    const email = normalizeEmail(info.email);
    if (typeof info.sub !== 'string' || !info.sub || info.sub.length > 200)
      throw new OAuthError('provider-error');
    if (!email || info.email_verified !== true) throw new OAuthError('email-unverified');
    return { provider: 'google', subject: info.sub, email };
  }

  const headers = { ...auth, 'user-agent': 'TaskForge', 'x-github-api-version': '2022-11-28' };
  const user = await readJsonResponse(
    await call(fetchFn, 'https://api.github.com/user', { headers }),
  );
  if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id))
    throw new OAuthError('provider-error');
  const emailsResponse = await call(fetchFn, 'https://api.github.com/user/emails', { headers });
  if (!emailsResponse.ok) throw new OAuthError('provider-error');
  let emails: unknown;
  try {
    emails = JSON.parse(await emailsResponse.text());
  } catch {
    throw new OAuthError('provider-error');
  }
  const primary = Array.isArray(emails)
    ? (emails as Array<Record<string, unknown>>).find(
        (entry) => entry && entry.primary === true && entry.verified === true,
      )
    : undefined;
  const email = normalizeEmail(primary?.email);
  if (!email) throw new OAuthError('email-unverified');
  return { provider: 'github', subject: String(user.id), email };
};

// --- Account resolution ---------------------------------------------------------------------
type UserDoc = NonNullable<Awaited<ReturnType<typeof User.findById>>>;

// Sign-in: match the outside account first, then a verified TaskForge account with the same
// email, else create one. An unverified account with that email (for example one registered
// with a password, which TaskForge never confirms) is never linked automatically: that would let
// whoever registered the address first take over the real owner's sign-in.
export const resolveSignIn = async (identity: ProviderIdentity, now = new Date()) => {
  const known = await User.findOne({
    identities: { $elemMatch: { provider: identity.provider, subject: identity.subject } },
  });
  if (known) return known;
  const existing = await User.findOne({ email: identity.email });
  if (existing) {
    if (!existing.emailVerified) throw new OAuthError('email-in-use');
    if (existing.identities.some((entry) => entry.provider === identity.provider))
      throw new OAuthError('email-in-use');
    existing.identities.push({ ...identity, linkedAt: now });
    await existing.save();
    return existing;
  }
  try {
    return await User.create({
      email: identity.email,
      emailVerified: true,
      identities: [{ ...identity, linkedAt: now }],
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 11000)
      throw new OAuthError('email-in-use');
    throw error;
  }
};

// Connect from Settings: the signed-in user proved who they are, so link any outside account
// that is not already linked to someone else.
export const linkIdentity = async (
  userId: string,
  identity: ProviderIdentity,
  now = new Date(),
): Promise<UserDoc> => {
  const owner = await User.findOne({
    identities: { $elemMatch: { provider: identity.provider, subject: identity.subject } },
  });
  if (owner && String(owner._id) !== userId) throw new OAuthError('identity-in-use');
  const user = await User.findById(userId);
  if (!user) throw new OAuthError('account-missing');
  if (owner) return user;
  if (user.identities.some((entry) => entry.provider === identity.provider))
    throw new OAuthError('identity-in-use');
  user.identities.push({ ...identity, linkedAt: now });
  try {
    await user.save();
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 11000)
      throw new OAuthError('identity-in-use');
    throw error;
  }
  return user;
};

// --- One-time tickets -------------------------------------------------------------------------
const TICKET_TTL_MS = { session: 2 * 60_000, link: 5 * 60_000 } as const;
export const hashTicket = (ticket: string) => createHash('sha256').update(ticket).digest('hex');
export const isTicketShape = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export const issueTicket = async (userId: string, kind: 'session' | 'link', now = Date.now()) => {
  const ticket = randomBytes(32).toString('base64url');
  await OAuthTicket.create({
    tokenHash: hashTicket(ticket),
    user: userId,
    kind,
    expiresAt: new Date(now + TICKET_TTL_MS[kind]),
  });
  return ticket;
};

export const consumeTicket = async (
  ticket: unknown,
  kind: 'session' | 'link',
  now = new Date(),
): Promise<string | null> => {
  if (!isTicketShape(ticket)) return null;
  const record = await OAuthTicket.findOneAndDelete({
    tokenHash: hashTicket(ticket),
    kind,
    expiresAt: { $gt: now },
  });
  return record ? String(record.user) : null;
};

// Remove a sign-in method, but never the last way in.
export const unlinkIdentity = async (userId: string, provider: OAuthProvider) => {
  const user = await User.findById(userId);
  if (!user) return 'missing' as const;
  const remaining = user.identities.filter((entry) => entry.provider !== provider);
  if (remaining.length === user.identities.length) return 'not-linked' as const;
  if (!user.password && remaining.length === 0) return 'last-method' as const;
  user.set('identities', remaining);
  await user.save();
  return 'removed' as const;
};
