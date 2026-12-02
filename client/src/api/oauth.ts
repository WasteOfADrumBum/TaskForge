import { authenticatedFetch, readAuthenticatedJson } from './authenticatedFetch';
import { API_URL, authHeaders, getErrorMessage } from './http';
import { fetchApi, readApiJson } from './request';

// Google and GitHub sign-in (KAN-84). The flow runs on TaskForge's own server; these calls
// only ask which providers are on, trade the one-time code for a session, and manage links.
export type OAuthProvider = 'google' | 'github';
export type ProviderFlags = Record<OAuthProvider, boolean>;
export const OAUTH_PROVIDER_NAMES: Record<OAuthProvider, string> = {
  google: 'Google',
  github: 'GitHub',
};

export interface LinkedIdentity {
  provider: OAuthProvider;
  email?: string;
  linkedAt: string;
}
export interface SignInMethods {
  hasPassword: boolean;
  providers: ProviderFlags;
  identities: LinkedIdentity[];
}

export const oauthStartUrl = (provider: OAuthProvider) =>
  `${API_URL}/api/auth/oauth/${provider}/start`;

export const getOAuthProviders = async (signal?: AbortSignal): Promise<ProviderFlags> => {
  const response = await fetchApi(API_URL + '/api/auth/providers', { signal }, { mutation: false });
  if (!response.ok) return { google: false, github: false };
  const body = await readApiJson<{ providers?: Partial<ProviderFlags> }>(response);
  return { google: body.providers?.google === true, github: body.providers?.github === true };
};

export const exchangeOAuthCode = async (code: string, signal?: AbortSignal) => {
  const response = await fetchApi(
    API_URL + '/api/auth/oauth/exchange',
    {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    },
    { mutation: false },
  );
  const body = await readApiJson<{ token?: string; message?: string }>(response).catch(() => ({
    token: undefined,
    message: undefined,
  }));
  if (!response.ok || typeof body.token !== 'string') {
    throw new Error(body.message ?? 'This sign-in link expired. Try again.');
  }
  return body.token;
};

export const getSignInMethods = async (
  token: string,
  signal?: AbortSignal,
): Promise<SignInMethods> => {
  const response = await authenticatedFetch(API_URL + '/api/auth/identities', {
    signal,
    headers: authHeaders(token),
  });
  if (!response.ok)
    throw new Error(await getErrorMessage(response, 'Unable to load sign-in methods', token));
  return readAuthenticatedJson<SignInMethods>(response, token);
};

export const startOAuthLink = async (token: string, provider: OAuthProvider) => {
  const response = await authenticatedFetch(`${API_URL}/api/auth/oauth/${provider}/link`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!response.ok)
    throw new Error(await getErrorMessage(response, 'Unable to start connecting', token));
  const { url } = await readAuthenticatedJson<{ url: string }>(response, token);
  // Only ever leave for our own API's start page.
  if (!url.startsWith(`${API_URL}/api/auth/oauth/${provider}/start?link=`)) {
    throw new Error('Unable to start connecting');
  }
  return url;
};

export const removeSignInMethod = async (token: string, provider: OAuthProvider) => {
  const response = await authenticatedFetch(`${API_URL}/api/auth/identities/${provider}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok) throw new Error(await getErrorMessage(response, 'Unable to disconnect', token));
};

// Fixed codes the server puts in the redirect fragment; anything else is shown generically.
const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  'provider-disabled': 'That sign-in option is not turned on yet.',
  cancelled: 'Sign-in was cancelled. Nothing changed.',
  'invalid-state': 'That sign-in attempt expired or was opened in another tab. Try again.',
  'provider-error': 'The provider did not answer as expected. Try again in a moment.',
  'email-unverified':
    'That account has no verified email address. Verify it with the provider, or sign in another way.',
  'email-in-use':
    'An account already uses that email. Sign in with your password (or use “Forgot password?”), then connect this option in Settings.',
  'identity-in-use': 'That account is already connected to a different TaskForge account.',
  'account-missing': 'Your TaskForge account could not be found. Sign in again.',
};
export const describeOAuthError = (code: string | null) =>
  code ? (OAUTH_ERROR_MESSAGES[code] ?? 'Sign-in did not finish. Try again.') : null;

// Read and remove one key from the address-bar fragment, so it is not kept in history.
export const takeHashParam = (name: string) => {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const value = params.get(name);
  if (value !== null) {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
  }
  return value;
};
