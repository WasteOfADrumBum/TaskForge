jest.mock('../../middleware/authRateLimit', () => ({
  createAuthRateLimiters: () => ({
    login: [],
    register: [],
    forgotPassword: [],
    resetPassword: [],
    oauth: [],
    oauthStart: [],
    demo: [],
  }),
}));
jest.mock('../../models/userModel', () => ({
  OAUTH_PROVIDERS: ['google', 'github'],
  User: {
    findOne: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
    collection: { createIndex: jest.fn() },
  },
}));
jest.mock('../../models/oauthTicketModel', () => ({
  OAuthTicket: { create: jest.fn(), findOneAndDelete: jest.fn() },
}));
jest.mock('../../services/demoService', () => ({ isDemoAccount: jest.fn() }));
jest.mock('../../services/authService', () => ({
  createUser: jest.fn(),
  findUserByEmail: jest.fn(),
}));

import request from 'supertest';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import app from '../../app';
import { OAuthTicket } from '../../models/oauthTicketModel';
import { User } from '../../models/userModel';
import { findUserByEmail } from '../../services/authService';
import { hashNonce } from '../../services/oauthService';
import { signSessionToken } from '../../services/sessionService';

// The browser tab's nonce and the hash it sends to /start.
const nonce = 'n'.repeat(43);
const binding = hashNonce(nonce);

const ENV_KEYS = [
  'OAUTH_CALLBACK_BASE',
  'APP_URL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const enable = () =>
  Object.assign(process.env, {
    OAUTH_CALLBACK_BASE: 'https://api.example.com',
    APP_URL: 'https://app.example.com',
    GOOGLE_CLIENT_ID: 'google-client-id.apps',
    GOOGLE_CLIENT_SECRET: 'google-secret',
  });
const json = (body: unknown, ok = true) =>
  ({ ok, text: async () => JSON.stringify(body) }) as Response;

// Start a flow and return its state cookie and state value, as a browser would carry them.
const startFlow = async (path = `/api/auth/oauth/google/start?b=${binding}`) => {
  const response = await request(app).get(path);
  const cookie = ([] as string[]).concat(response.headers['set-cookie'] ?? [])[0] ?? '';
  const state = new URL(response.headers.location).searchParams.get('state');
  return { response, cookie: cookie.split(';')[0], state };
};

describe('Google and GitHub sign-in routes', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.restoreAllMocks();
    ENV_KEYS.forEach((key) => delete process.env[key]);
  });
  afterAll(() => {
    ENV_KEYS.forEach((key) =>
      saved[key] === undefined ? delete process.env[key] : (process.env[key] = saved[key]),
    );
  });

  it('is off, and says so, until the owner sets the provider settings', async () => {
    expect((await request(app).get('/api/auth/providers')).body).toEqual({
      providers: { google: false, github: false },
    });
    expect((await request(app).get(`/api/auth/oauth/google/start?b=${binding}`)).status).toBe(404);
    enable();
    expect((await request(app).get('/api/auth/providers')).body).toEqual({
      providers: { google: true, github: false },
    });
    const github = await request(app).get(`/api/auth/oauth/github/start?b=${binding}`);
    expect(github.status).toBe(303);
    expect(github.headers.location).toBe(
      'https://app.example.com/login#oauth_error=provider-disabled',
    );
  });

  it('starts at Google with a signed, HttpOnly state cookie', async () => {
    enable();
    const { response, state } = await startFlow();
    expect(response.status).toBe(303);
    expect(response.headers.location).toMatch(/^https:\/\/accounts\.google\.com\//);
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const header = ([] as string[]).concat(response.headers['set-cookie'])[0];
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/SameSite=Lax/);
    expect(header).toMatch(/Secure/);
    expect(header).toMatch(/Path=\/api\/auth\/oauth/);
    expect(response.headers['cache-control']).toBe('no-store');
    const unbound = await request(app).get('/api/auth/oauth/google/start');
    expect(unbound.headers.location).toBe(
      'https://app.example.com/login#oauth_error=invalid-state',
    );
  });

  it('refuses a callback without the cookie, with a changed state, or after the user cancels', async () => {
    enable();
    const noCookie = await request(app).get('/api/auth/oauth/google/callback?state=x&code=y');
    expect(noCookie.headers.location).toBe(
      'https://app.example.com/login#oauth_error=invalid-state',
    );
    const { cookie, state } = await startFlow();
    const changed = await request(app)
      .get('/api/auth/oauth/google/callback?state=other&code=y')
      .set('Cookie', cookie);
    expect(changed.headers.location).toContain('oauth_error=invalid-state');
    const wrongProvider = await request(app)
      .get(`/api/auth/oauth/github/callback?state=${state}&code=y`)
      .set('Cookie', cookie);
    expect(wrongProvider.headers.location).toContain('oauth_error=invalid-state');
    const cancelled = await request(app)
      .get(`/api/auth/oauth/google/callback?state=${state}&error=access_denied`)
      .set('Cookie', cookie);
    expect(cancelled.headers.location).toBe('https://app.example.com/login#oauth_error=cancelled');
    expect(([] as string[]).concat(cancelled.headers['set-cookie'])[0]).toMatch(/Max-Age=0/);
  });

  it('signs a new Google user in through a one-time code that becomes a normal session', async () => {
    enable();
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ access_token: 'provider-access' }))
      .mockResolvedValueOnce(json({ sub: 'g-1', email: 'pat@example.com', email_verified: true }));
    jest.mocked(User.findOne).mockResolvedValue(null);
    jest.mocked(User.create).mockResolvedValueOnce({ _id: 'u-new' } as never);
    const { cookie, state } = await startFlow();
    const callback = await request(app)
      .get(`/api/auth/oauth/google/callback?state=${state}&code=auth-code`)
      .set('Cookie', cookie);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(callback.status).toBe(303);
    const location = new URL(callback.headers.location);
    expect(location.origin + location.pathname).toBe('https://app.example.com/oauth/callback');
    const code = new URLSearchParams(location.hash.slice(1)).get('code');
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(callback.headers.location).not.toContain('provider-access');
    expect(callback.headers['referrer-policy']).toBe('no-referrer');

    jest.mocked(OAuthTicket.findOneAndDelete).mockResolvedValueOnce({ user: 'u-new' } as never);
    jest.mocked(User.findById).mockReturnValueOnce({
      select: jest.fn().mockResolvedValue({ tokenVersion: 3 }),
    } as never);
    expect(jest.mocked(OAuthTicket.create).mock.calls[0][0]).toMatchObject({
      kind: 'session',
      binding,
    });
    // Without this tab's nonce (someone else's browser), the code is refused before any lookup.
    const foreign = await request(app).post('/api/auth/oauth/exchange').send({ code });
    expect(foreign.status).toBe(400);
    expect(OAuthTicket.findOneAndDelete).not.toHaveBeenCalled();
    const exchanged = await request(app).post('/api/auth/oauth/exchange').send({ code, nonce });
    expect(exchanged.status).toBe(200);
    const payload = jwt.verify(exchanged.body.token, 'test-jwt-secret') as JwtPayload;
    expect(payload).toMatchObject({ id: 'u-new', v: 3 });

    jest.mocked(OAuthTicket.findOneAndDelete).mockResolvedValueOnce(null);
    expect((await request(app).post('/api/auth/oauth/exchange').send({ code, nonce })).status).toBe(
      400,
    );
  });

  it('sends a sign-in for an unverified password account back with a fixed error', async () => {
    enable();
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ access_token: 'a' }))
      .mockResolvedValueOnce(json({ sub: 'g-2', email: 'pat@example.com', email_verified: true }));
    jest
      .mocked(User.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ emailVerified: false, identities: [] } as never);
    const { cookie, state } = await startFlow();
    const callback = await request(app)
      .get(`/api/auth/oauth/google/callback?state=${state}&code=c`)
      .set('Cookie', cookie);
    expect(callback.headers.location).toBe(
      'https://app.example.com/login#oauth_error=email-in-use',
    );
    expect(User.create).not.toHaveBeenCalled();
  });

  it('connects Google from Settings only after the same signed-in tab confirms it', async () => {
    enable();
    expect((await request(app).post('/api/auth/oauth/google/link')).status).toBe(401);
    const token = signSessionToken('u1', 0);
    const link = await request(app)
      .post('/api/auth/oauth/google/link')
      .set('Authorization', `Bearer ${token}`);
    expect(link.status).toBe(200);
    expect(link.body.url).toMatch(
      /^https:\/\/api\.example\.com\/api\/auth\/oauth\/google\/start\?link=[A-Za-z0-9_-]{43}$/,
    );
    expect(jest.mocked(OAuthTicket.create).mock.calls[0][0]).toMatchObject({
      user: 'u1',
      kind: 'link',
    });

    const stale = await request(app).get(`/api/auth/oauth/google/start?link=bad&b=${binding}`);
    expect(stale.headers.location).toBe(
      'https://app.example.com/settings#oauth_error=invalid-state',
    );

    jest.mocked(OAuthTicket.findOneAndDelete).mockResolvedValueOnce({ user: 'u1' } as never);
    const linkPath = new URL(link.body.url);
    const { cookie, state } = await startFlow(
      `${linkPath.pathname}${linkPath.search}&b=${binding}`,
    );
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ access_token: 'a' }))
      .mockResolvedValueOnce(json({ sub: 'g-3', email: 'work@example.com', email_verified: true }));
    const callback = await request(app)
      .get(`/api/auth/oauth/google/callback?state=${state}&code=c`)
      .set('Cookie', cookie);
    // Nothing is linked by the callback itself.
    expect(User.updateOne).not.toHaveBeenCalled();
    const location = new URL(callback.headers.location);
    expect(location.origin + location.pathname).toBe('https://app.example.com/settings');
    const linkCode = new URLSearchParams(location.hash.slice(1)).get('link_code');
    expect(linkCode).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(jest.mocked(OAuthTicket.create).mock.calls.at(-1)?.[0]).toMatchObject({
      user: 'u1',
      kind: 'pending-link',
      binding,
      identity: { provider: 'google', subject: 'g-3', email: 'work@example.com' },
    });

    // Another account's session cannot confirm it: the ticket lookup is scoped to the caller.
    jest.mocked(OAuthTicket.findOneAndDelete).mockResolvedValueOnce(null);
    const otherUser = await request(app)
      .post('/api/auth/oauth/link/complete')
      .set('Authorization', `Bearer ${signSessionToken('u2', 0)}`)
      .send({ code: linkCode, nonce });
    expect(otherUser.status).toBe(400);
    expect(jest.mocked(OAuthTicket.findOneAndDelete).mock.calls.at(-1)?.[0]).toMatchObject({
      user: 'u2',
      kind: 'pending-link',
      binding,
    });

    jest.mocked(OAuthTicket.findOneAndDelete).mockResolvedValueOnce({
      user: 'u1',
      identity: { provider: 'google', subject: 'g-3', email: 'work@example.com' },
    } as never);
    jest.mocked(User.findOne).mockResolvedValueOnce(null);
    jest.mocked(User.findById).mockReturnValueOnce({
      select: jest.fn().mockResolvedValue({ _id: 'u1' }),
    } as never);
    jest.mocked(User.updateOne).mockResolvedValueOnce({ modifiedCount: 1 } as never);
    const confirmed = await request(app)
      .post('/api/auth/oauth/link/complete')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: linkCode, nonce });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body).toEqual({ provider: 'google', message: 'Connected' });
  });

  it('lists sign-in methods and refuses to remove the last one', async () => {
    enable();
    const token = signSessionToken('u1', 0);
    jest.mocked(User.findById).mockReturnValueOnce({
      select: jest.fn().mockResolvedValue({
        password: undefined,
        identities: [{ provider: 'google', subject: 's', email: 'p@example.com', linkedAt: 'd' }],
      }),
    } as never);
    const list = await request(app)
      .get('/api/auth/identities')
      .set('Authorization', `Bearer ${token}`);
    expect(list.body).toEqual({
      hasPassword: false,
      providers: { google: true, github: false },
      identities: [{ provider: 'google', email: 'p@example.com', linkedAt: 'd' }],
    });
    expect(JSON.stringify(list.body)).not.toContain('"s"');

    jest.mocked(User.findById).mockResolvedValueOnce({
      identities: [{ provider: 'google' }],
      set: jest.fn(),
      save: jest.fn(),
    } as never);
    const remove = await request(app)
      .delete('/api/auth/identities/google')
      .set('Authorization', `Bearer ${token}`);
    expect(remove.status).toBe(409);
  });

  it('treats password sign-in to a Google-only account as invalid credentials', async () => {
    jest.mocked(findUserByEmail).mockResolvedValueOnce({
      id: 'u1',
      email: 'pat@example.com',
      password: undefined,
    } as never);
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'pat@example.com', password: 'whatever-password' });
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ message: 'Invalid credentials' });
  });
});
