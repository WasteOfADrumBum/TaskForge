import type { Request, Response } from 'express';
import {
  OAuthError,
  STATE_COOKIE,
  STATE_TTL_SECONDS,
  authorizeUrl,
  consumeTicket,
  enabledProviders,
  fetchIdentity,
  isOAuthProvider,
  isBindingShape,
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
} from '../../services/oauthService';
import { User } from '../../models/userModel';
import { isDemoAccount } from '../../services/demoService';
import { signSessionToken } from '../../services/sessionService';

// Google and GitHub sign-in (KAN-84). Every browser-facing failure redirects back to the app
// with a fixed error code; provider messages, codes and tokens are never echoed or logged.

const secureCookie = (config: OAuthConfig) => config.callbackBase.startsWith('https://');

const clearState = (res: Response, config: OAuthConfig) =>
  res.append('Set-Cookie', stateCookieHeader('', 0, secureCookie(config)));

const backToApp = (res: Response, url: string) => {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  return res.redirect(303, url);
};

export const listProviders = (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  return res.json({ providers: enabledProviders() });
};

export const start = async (req: Request, res: Response) => {
  const config = readOAuthConfig();
  const provider = req.params.provider;
  if (!config) return res.status(404).json({ message: 'Sign-in with this provider is off' });
  const linking = req.query.link !== undefined;
  const failTo = linking ? 'settings' : 'login';
  if (!isOAuthProvider(provider) || !config.clients[provider]) {
    return backToApp(res, `${config.appUrl}/${failTo}#oauth_error=provider-disabled`);
  }
  // The app's tab sends the hash of a nonce it keeps; the finished flow only works in that tab.
  const binding = req.query.b;
  if (!isBindingShape(binding)) {
    return backToApp(res, `${config.appUrl}/${failTo}#oauth_error=invalid-state`);
  }
  let userId: string | undefined;
  if (linking) {
    // A link ticket comes from POST /:provider/link, which the signed-in user called.
    userId = (await consumeTicket(req.query.link, 'link'))?.userId;
    if (!userId) return backToApp(res, `${config.appUrl}/settings#oauth_error=invalid-state`);
  }
  const flow = newFlow(provider, userId ? 'link' : 'signin', binding, userId);
  res.append(
    'Set-Cookie',
    stateCookieHeader(sealState(flow), STATE_TTL_SECONDS, secureCookie(config)),
  );
  return backToApp(res, authorizeUrl(config, flow));
};

export const callback = async (req: Request, res: Response) => {
  const config = readOAuthConfig();
  if (!config) return res.status(404).json({ message: 'Sign-in with this provider is off' });
  const flow = openState(readCookie(req.header('cookie'), STATE_COOKIE));
  clearState(res, config);
  const failTo = flow?.mode === 'link' ? 'settings' : 'login';
  const fail = (code: string) => backToApp(res, `${config.appUrl}/${failTo}#oauth_error=${code}`);

  const { state, code, error } = req.query;
  if (!flow || flow.provider !== req.params.provider || typeof state !== 'string') {
    return fail('invalid-state');
  }
  if (state !== flow.state) return fail('invalid-state');
  if (typeof error === 'string') return fail('cancelled');
  if (typeof code !== 'string' || !code || code.length > 2048) return fail('provider-error');

  try {
    const identity = await fetchIdentity(config, flow, code);
    if (flow.mode === 'link' && flow.userId) {
      // Nothing is linked yet: the signed-in app in the tab that started this confirms it, so a
      // connect link sent to someone else cannot attach their account to the sender's.
      const ticket = await issueTicket(flow.userId, 'pending-link', {
        binding: flow.binding,
        identity,
      });
      return backToApp(res, `${config.appUrl}/settings#link_code=${ticket}`);
    }
    const user = await resolveSignIn(identity);
    const ticket = await issueTicket(String(user._id), 'session', { binding: flow.binding });
    return backToApp(res, `${config.appUrl}/oauth/callback#code=${ticket}`);
  } catch (caught) {
    if (caught instanceof OAuthError) return fail(caught.code);
    console.error('OAuth callback failed');
    return fail('provider-error');
  }
};

// The browser trades the one-time code from the redirect for a normal TaskForge session.
export const exchange = async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const body: unknown = req.body;
  const { code, nonce } =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  try {
    const userId = (await consumeTicket(code, 'session', { nonce }))?.userId;
    if (!userId) return res.status(400).json({ message: 'This sign-in link expired. Try again.' });
    const user = await User.findById(userId).select('tokenVersion');
    if (!user) return res.status(400).json({ message: 'This sign-in link expired. Try again.' });
    return res.json({
      message: 'Logged in successfully',
      token: signSessionToken(userId, user.tokenVersion ?? 0),
    });
  } catch {
    return res.status(500).json({ message: 'Server error' });
  }
};

export const startLink = async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const config = readOAuthConfig();
  const provider = req.params.provider;
  if (!config || !isOAuthProvider(provider) || !config.clients[provider]) {
    return res.status(404).json({ message: 'Sign-in with this provider is off' });
  }
  try {
    // A demo account is deleted after two hours, so it cannot keep a sign-in method (KAN-87).
    if (await isDemoAccount(String(req.userId))) {
      return res.status(403).json({ message: 'Create an account to connect Google or GitHub.' });
    }
    const ticket = await issueTicket(String(req.userId), 'link');
    return res.json({
      url: `${config.callbackBase}/api/auth/oauth/${provider}/start?link=${ticket}`,
    });
  } catch {
    return res.status(500).json({ message: 'Server error' });
  }
};

// The signed-in app confirms a finished connect flow from its own tab (bound by its nonce) and
// for its own account.
export const completeLink = async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const body: unknown = req.body;
  const { code, nonce } =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  try {
    const ticket = await consumeTicket(code, 'pending-link', {
      nonce,
      userId: String(req.userId),
    });
    if (!ticket?.identity) {
      return res
        .status(400)
        .json({ code: 'session-mismatch', message: 'This connect link expired. Try again.' });
    }
    await linkIdentity(ticket.userId, ticket.identity);
    return res.json({ provider: ticket.identity.provider, message: 'Connected' });
  } catch (caught) {
    if (caught instanceof OAuthError) {
      return res.status(409).json({ code: caught.code, message: caught.code });
    }
    return res.status(500).json({ message: 'Server error' });
  }
};

export const listIdentities = async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  try {
    const user = await User.findById(req.userId).select('password identities');
    if (!user) return res.status(404).json({ message: 'Account not found' });
    return res.json({
      hasPassword: Boolean(user.password),
      providers: enabledProviders(),
      identities: user.identities.map((entry) => ({
        provider: entry.provider,
        email: entry.email,
        linkedAt: entry.linkedAt,
      })),
    });
  } catch {
    return res.status(500).json({ message: 'Server error' });
  }
};

export const removeIdentity = async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const provider = req.params.provider;
  if (!isOAuthProvider(provider)) return res.status(404).json({ message: 'Unknown provider' });
  try {
    const result = await unlinkIdentity(String(req.userId), provider);
    if (result === 'missing') return res.status(404).json({ message: 'Account not found' });
    if (result === 'not-linked') return res.status(404).json({ message: 'Not connected' });
    if (result === 'last-method') {
      return res.status(409).json({
        message: 'Set a password first, so you can still sign in after disconnecting.',
      });
    }
    return res.status(200).json({ message: 'Disconnected' });
  } catch {
    return res.status(500).json({ message: 'Server error' });
  }
};
