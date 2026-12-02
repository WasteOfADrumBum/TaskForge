jest.mock('../../models/userModel', () => ({
  OAUTH_PROVIDERS: ['google', 'github'],
  User: {
    findOne: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
    collection: { createIndex: jest.fn(async () => 'ok') },
  },
}));
jest.mock('../../models/oauthTicketModel', () => ({
  OAuthTicket: { create: jest.fn(), findOneAndDelete: jest.fn() },
}));

import { createHash } from 'node:crypto';
import { OAuthTicket } from '../../models/oauthTicketModel';
import { User } from '../../models/userModel';
import {
  OAuthError,
  authorizeUrl,
  consumeTicket,
  enabledProviders,
  fetchIdentity,
  hashNonce,
  hashTicket,
  issueTicket,
  linkIdentity,
  newFlow,
  openState,
  readCookie,
  readOAuthConfig,
  resolveSignIn,
  sealState,
  stateCookieHeader,
  unlinkIdentity,
  type OAuthConfig,
} from '.';

const env = {
  OAUTH_CALLBACK_BASE: 'https://api.example.com/',
  APP_URL: 'https://app.example.com/somewhere',
  GOOGLE_CLIENT_ID: 'google-client-id.apps',
  GOOGLE_CLIENT_SECRET: 'google-secret',
  GITHUB_CLIENT_ID: 'Iv1.github-client',
  GITHUB_CLIENT_SECRET: 'github-secret',
} as NodeJS.ProcessEnv;
const config = readOAuthConfig(env) as OAuthConfig;

const json = (body: unknown, ok = true) =>
  ({ ok, text: async () => JSON.stringify(body) }) as Response;
const userDoc = (fields: Record<string, unknown>) => {
  const doc: Record<string, unknown> = {
    _id: 'u1',
    identities: [],
    emailVerified: false,
    save: jest.fn().mockResolvedValue(undefined),
    set: jest.fn((key: string, value: unknown) => {
      doc[key] = value;
    }),
    ...fields,
  };
  return doc;
};

describe('oauthService config', () => {
  it('stays off until the callback base, the app URL and a provider client are set', () => {
    expect(readOAuthConfig({})).toBeNull();
    expect(readOAuthConfig({ ...env, OAUTH_CALLBACK_BASE: '' })).toBeNull();
    expect(readOAuthConfig({ ...env, APP_URL: 'http://evil.example' })).toBeNull();
    expect(
      readOAuthConfig({ ...env, GOOGLE_CLIENT_SECRET: '', GITHUB_CLIENT_ID: 'bad id!' }),
    ).toBeNull();
    expect(config).toEqual({
      callbackBase: 'https://api.example.com',
      appUrl: 'https://app.example.com',
      clients: {
        google: { clientId: 'google-client-id.apps', clientSecret: 'google-secret' },
        github: { clientId: 'Iv1.github-client', clientSecret: 'github-secret' },
      },
    });
    expect(enabledProviders(readOAuthConfig({ ...env, GITHUB_CLIENT_SECRET: '' }))).toEqual({
      google: true,
      github: false,
    });
    expect(enabledProviders(null)).toEqual({ google: false, github: false });
  });
});

describe('oauthService state cookie', () => {
  it('round-trips a signed flow and rejects tampering, expiry and malformed values', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const flow = newFlow(
      'github',
      'link',
      'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      'u1',
      now,
    );
    const sealed = sealState(flow);
    expect(openState(sealed, now)).toEqual(flow);
    const [payload, signature] = sealed.split('.');
    const forged = Buffer.from(JSON.stringify({ ...flow, userId: 'u2' })).toString('base64url');
    expect(openState(`${forged}.${signature}`, now)).toBeNull();
    expect(openState(`${payload}.${signature}x`, now)).toBeNull();
    expect(openState(`${sealed}.extra`, now)).toBeNull();
    expect(openState(sealed, now + 11 * 60_000)).toBeNull();
    expect(openState(undefined, now)).toBeNull();
    expect(openState('x'.repeat(3000), now)).toBeNull();
    const noUser = sealState({ ...flow, userId: undefined });
    expect(openState(noUser, now)).toBeNull();
    const unbound = sealState({ ...flow, binding: 'short' });
    expect(openState(unbound, now)).toBeNull();
  });

  it('builds an HttpOnly, SameSite=Lax cookie scoped to the OAuth path and reads it back', () => {
    expect(stateCookieHeader('v', 600, true)).toBe(
      'tf_oauth=v; Path=/api/auth/oauth; Max-Age=600; HttpOnly; SameSite=Lax; Secure',
    );
    expect(stateCookieHeader('v', 0, false)).not.toContain('Secure');
    expect(readCookie('a=1; tf_oauth=abc.def; b=2', 'tf_oauth')).toBe('abc.def');
    expect(readCookie(undefined, 'tf_oauth')).toBeUndefined();
  });
});

describe('oauthService authorize URL', () => {
  it('sends state and an S256 PKCE challenge to the exact registered callback', () => {
    const flow = newFlow('google', 'signin', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
    const url = new URL(authorizeUrl(config, flow));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('google-client-id.apps');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://api.example.com/api/auth/oauth/google/callback',
    );
    expect(url.searchParams.get('state')).toBe(flow.state);
    expect(url.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(flow.verifier).digest('base64url'),
    );
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.toString()).not.toContain('google-secret');
    expect(
      new URL(
        authorizeUrl(
          config,
          newFlow('github', 'signin', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'),
        ),
      ).hostname,
    ).toBe('github.com');
  });
});

describe('oauthService identity', () => {
  it('reads a verified Google account and sends the PKCE verifier with the code', async () => {
    const flow = newFlow('google', 'signin', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(json({ access_token: 'at' }))
      .mockResolvedValueOnce(json({ sub: '123', email: 'Pat@Example.com', email_verified: true }));
    await expect(fetchIdentity(config, flow, 'code-1', fetchFn)).resolves.toEqual({
      provider: 'google',
      subject: '123',
      email: 'pat@example.com',
      emailAuthoritative: false,
    });
    const body = new URLSearchParams(fetchFn.mock.calls[0][1].body);
    expect(body.get('code_verifier')).toBe(flow.verifier);
    expect(body.get('code')).toBe('code-1');
    expect(fetchFn.mock.calls[1][1].headers.authorization).toBe('Bearer at');
  });

  it('trusts the email for joining accounts only on Gmail or a matching Workspace domain', async () => {
    const flow = newFlow('google', 'signin', 'B'.repeat(43));
    const read = async (info: Record<string, unknown>) =>
      fetchIdentity(
        config,
        flow,
        'c',
        jest
          .fn()
          .mockResolvedValueOnce(json({ access_token: 'at' }))
          .mockResolvedValueOnce(json({ sub: '1', email_verified: true, ...info })),
      );
    expect((await read({ email: 'pat@gmail.com' })).emailAuthoritative).toBe(true);
    expect((await read({ email: 'pat@corp.com', hd: 'corp.com' })).emailAuthoritative).toBe(true);
    expect((await read({ email: 'pat@corp.com', hd: 'other.com' })).emailAuthoritative).toBe(false);
    expect((await read({ email: 'pat@corp.com' })).emailAuthoritative).toBe(false);
  });

  it('refuses an unverified Google email and maps provider failures to one code', async () => {
    const flow = newFlow('google', 'signin', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
    const unverified = jest
      .fn()
      .mockResolvedValueOnce(json({ access_token: 'at' }))
      .mockResolvedValueOnce(json({ sub: '1', email: 'pat@example.com', email_verified: false }));
    await expect(fetchIdentity(config, flow, 'c', unverified)).rejects.toMatchObject({
      code: 'email-unverified',
    });
    const denied = jest.fn().mockResolvedValueOnce(json({ error: 'bad' }, false));
    await expect(fetchIdentity(config, flow, 'c', denied)).rejects.toMatchObject({
      code: 'provider-error',
    });
    const offline = jest.fn().mockRejectedValueOnce(new Error('network'));
    await expect(fetchIdentity(config, flow, 'c', offline)).rejects.toMatchObject({
      code: 'provider-error',
    });
  });

  it('uses the primary verified GitHub email and the numeric account id', async () => {
    const flow = newFlow('github', 'signin', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(json({ access_token: 'gt' }))
      .mockResolvedValueOnce(json({ id: 42, login: 'pat' }))
      .mockResolvedValueOnce(
        json([
          { email: 'old@example.com', primary: false, verified: true },
          { email: 'pat@example.com', primary: true, verified: true },
        ]),
      );
    await expect(fetchIdentity(config, flow, 'c', fetchFn)).resolves.toEqual({
      provider: 'github',
      subject: '42',
      email: 'pat@example.com',
    });
    const unverified = jest
      .fn()
      .mockResolvedValueOnce(json({ access_token: 'gt' }))
      .mockResolvedValueOnce(json({ id: 42 }))
      .mockResolvedValueOnce(json([{ email: 'pat@example.com', primary: true, verified: false }]));
    await expect(fetchIdentity(config, flow, 'c', unverified)).rejects.toBeInstanceOf(OAuthError);
  });
});

describe('oauthService accounts', () => {
  beforeEach(() => jest.clearAllMocks());
  const identity = {
    provider: 'google' as const,
    subject: 's1',
    email: 'pat@example.com',
    emailAuthoritative: true,
  };
  const stored = { provider: 'google', subject: 's1', email: 'pat@example.com' };
  const now = new Date('2026-12-02T12:00:00Z');
  const pushed = (modifiedCount: number) =>
    jest.mocked(User.updateOne).mockResolvedValueOnce({ modifiedCount } as never);

  it('ensures the unique identity index, then signs in the account already linked', async () => {
    const known = userDoc({});
    jest.mocked(User.findOne).mockResolvedValueOnce(known as never);
    await expect(resolveSignIn(identity, now)).resolves.toBe(known);
    expect(User.collection.createIndex).toHaveBeenCalledWith(
      { 'identities.provider': 1, 'identities.subject': 1 },
      expect.objectContaining({ unique: true }),
    );
    expect(User.findOne).toHaveBeenCalledWith({
      identities: { $elemMatch: { provider: 'google', subject: 's1' } },
    });
  });

  it('joins a verified account by email only when the provider controls the email domain', async () => {
    const verified = userDoc({ emailVerified: true });
    jest
      .mocked(User.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(verified as never);
    pushed(1);
    await expect(resolveSignIn(identity, now)).resolves.toBe(verified);
    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: 'u1', 'identities.provider': { $ne: 'google' } },
      { $push: { identities: { ...stored, linkedAt: now } } },
    );

    jest
      .mocked(User.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(userDoc({ emailVerified: true }) as never);
    await expect(
      resolveSignIn({ ...identity, emailAuthoritative: false }, now),
    ).rejects.toMatchObject({ code: 'connect-in-settings' });
  });

  it('never joins an unverified account, or one that already has this provider', async () => {
    jest
      .mocked(User.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(userDoc({ emailVerified: false, password: 'hash' }) as never);
    await expect(resolveSignIn(identity, now)).rejects.toMatchObject({ code: 'email-in-use' });
    jest
      .mocked(User.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(
        userDoc({ emailVerified: true, identities: [{ provider: 'google' }] }) as never,
      );
    await expect(resolveSignIn(identity, now)).rejects.toMatchObject({
      code: 'provider-already-linked',
    });
    expect(User.updateOne).not.toHaveBeenCalled();
  });

  it('creates a verified, password-less account and recovers from a first-sign-in race', async () => {
    jest.mocked(User.findOne).mockResolvedValue(null);
    jest.mocked(User.create).mockResolvedValueOnce({ _id: 'new' } as never);
    await resolveSignIn(identity, now);
    expect(User.create).toHaveBeenCalledWith({
      email: 'pat@example.com',
      emailVerified: true,
      identities: [{ ...stored, linkedAt: now }],
    });
    const raced = userDoc({ _id: 'other-tab' });
    jest
      .mocked(User.create)
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }));
    jest
      .mocked(User.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(raced as never);
    await expect(resolveSignIn(identity, now)).resolves.toBe(raced);
    jest.mocked(User.findOne).mockReset().mockResolvedValue(null);
    jest
      .mocked(User.create)
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }));
    await expect(resolveSignIn(identity, now)).rejects.toMatchObject({ code: 'email-in-use' });
  });

  it('connects an outside account to the user unless someone else has it', async () => {
    jest.mocked(User.findOne).mockResolvedValueOnce(userDoc({ _id: 'other' }) as never);
    await expect(linkIdentity('u1', identity, now)).rejects.toMatchObject({
      code: 'identity-in-use',
    });
    const select = (value: unknown) => ({ select: jest.fn().mockResolvedValue(value) }) as never;
    jest.mocked(User.findOne).mockResolvedValueOnce(null);
    jest.mocked(User.findById).mockReturnValueOnce(select({ _id: 'u1' }));
    pushed(1);
    await expect(linkIdentity('u1', identity, now)).resolves.toBeUndefined();
    jest.mocked(User.findOne).mockResolvedValueOnce(null);
    jest.mocked(User.findById).mockReturnValueOnce(select({ _id: 'u1' }));
    pushed(0);
    await expect(linkIdentity('u1', identity, now)).rejects.toMatchObject({
      code: 'provider-already-linked',
    });
    jest.mocked(User.findOne).mockResolvedValueOnce(null);
    jest.mocked(User.findById).mockReturnValueOnce(select({ _id: 'u1' }));
    jest
      .mocked(User.updateOne)
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }));
    await expect(linkIdentity('u1', identity, now)).rejects.toMatchObject({
      code: 'identity-in-use',
    });
    jest.mocked(User.findOne).mockResolvedValueOnce(null);
    jest.mocked(User.findById).mockReturnValueOnce(select(null));
    await expect(linkIdentity('gone', identity, now)).rejects.toMatchObject({
      code: 'account-missing',
    });
  });

  it('never removes the last way to sign in', async () => {
    const onlyGoogle = userDoc({ identities: [{ provider: 'google' }] });
    jest.mocked(User.findById).mockResolvedValueOnce(onlyGoogle as never);
    await expect(unlinkIdentity('u1', 'google')).resolves.toBe('last-method');
    const withPassword = userDoc({ password: 'hash', identities: [{ provider: 'google' }] });
    jest.mocked(User.findById).mockResolvedValueOnce(withPassword as never);
    await expect(unlinkIdentity('u1', 'google')).resolves.toBe('removed');
    expect(withPassword.identities).toEqual([]);
    jest.mocked(User.findById).mockResolvedValueOnce(withPassword as never);
    await expect(unlinkIdentity('u1', 'github')).resolves.toBe('not-linked');
  });
});

describe('oauthService tickets', () => {
  beforeEach(() => jest.clearAllMocks());
  const nonce = 'N'.repeat(43);

  it('stores only a hash of a short-lived, browser-bound ticket and redeems it once', async () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const ticket = await issueTicket('u1', 'session', { binding: hashNonce(nonce) }, now);
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(OAuthTicket.create).toHaveBeenCalledWith({
      tokenHash: hashTicket(ticket),
      user: 'u1',
      kind: 'session',
      binding: hashNonce(nonce),
      expiresAt: new Date(now + 2 * 60_000),
    });
    expect(JSON.stringify(jest.mocked(OAuthTicket.create).mock.calls)).not.toContain(ticket);

    jest.mocked(OAuthTicket.findOneAndDelete).mockResolvedValueOnce({ user: 'u1' } as never);
    const at = new Date(now);
    await expect(consumeTicket(ticket, 'session', { nonce }, at)).resolves.toEqual({
      userId: 'u1',
    });
    expect(OAuthTicket.findOneAndDelete).toHaveBeenCalledWith({
      tokenHash: hashTicket(ticket),
      kind: 'session',
      expiresAt: { $gt: at },
      binding: hashNonce(nonce),
    });
    // No nonce, or a malformed ticket, never reaches the database.
    await expect(consumeTicket(ticket, 'session')).resolves.toBeNull();
    await expect(consumeTicket({ $ne: 1 }, 'session', { nonce })).resolves.toBeNull();
    expect(OAuthTicket.findOneAndDelete).toHaveBeenCalledTimes(1);
  });

  it('carries a pending link for the same user and returns its identity', async () => {
    const identity = { provider: 'github' as const, subject: '42', email: 'pat@example.com' };
    await issueTicket('u1', 'pending-link', { binding: hashNonce(nonce), identity });
    expect(jest.mocked(OAuthTicket.create).mock.calls[0][0]).toMatchObject({
      kind: 'pending-link',
      identity,
    });
    jest
      .mocked(OAuthTicket.findOneAndDelete)
      .mockResolvedValueOnce({ user: 'u1', identity } as never);
    await expect(
      consumeTicket('T'.repeat(43), 'pending-link', { nonce, userId: 'u1' }),
    ).resolves.toEqual({ userId: 'u1', identity });
    expect(jest.mocked(OAuthTicket.findOneAndDelete).mock.calls[0][0]).toMatchObject({
      user: 'u1',
      binding: hashNonce(nonce),
    });
  });
});
