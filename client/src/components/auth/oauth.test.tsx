import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp, signIn, validToken } from '../../test/renderApp';
import { store } from '../../redux/store';
import { clearAuth } from '../../redux/slices/authSlice';
import { startOAuthSignIn, takeHashParam, takeOAuthNonce } from '../../api/oauth';

const reply = (status: number, body: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => structuredClone(body),
});

// A small API stand-in: each path answers from the table, anything else is a 404.
const stubApi = (routes: Record<string, (init?: RequestInit) => ReturnType<typeof reply>>) => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const key = `${init?.method ?? 'GET'} ${path}`;
    return (routes[key] ?? (() => reply(404, { message: 'Not found' })))(init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  store.dispatch(clearAuth());
  window.history.replaceState(null, '', '/');
});

describe('Google and GitHub sign-in', () => {
  it('shows no extra buttons while no provider is turned on', async () => {
    stubApi({ 'GET /api/auth/providers': () => reply(200, { providers: {} }) });
    renderApp('/login');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /continue with/i })).not.toBeInTheDocument();
  });

  it('offers only the turned-on providers', async () => {
    stubApi({
      'GET /api/auth/providers': () => reply(200, { providers: { google: true, github: false } }),
    });
    renderApp('/login');
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Continue with GitHub' })).not.toBeInTheDocument();
  });

  it('starts at the server with the hash of a nonce that only this tab keeps', async () => {
    const url = new URL(await startOAuthSignIn('github'));
    expect(url.pathname).toBe('/api/auth/oauth/github/start');
    const nonce = sessionStorage.getItem('tf_oauth_nonce')!;
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce)),
    );
    const expected = btoa(String.fromCharCode(...digest))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(url.searchParams.get('b')).toBe(expected);
    expect(url.toString()).not.toContain(nonce);
    expect(takeOAuthNonce()).toBe(nonce);
    expect(sessionStorage.getItem('tf_oauth_nonce')).toBeNull();
  });

  it('explains a failed provider sign-in from the redirect and clears it from the address bar', async () => {
    stubApi({});
    window.history.replaceState(null, '', '/login#oauth_error=email-in-use');
    renderApp('/login');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /An account already uses that email/,
    );
    expect(window.location.hash).toBe('');
  });

  it('trades the one-time code for a session and opens the workspace', async () => {
    const code = 'a'.repeat(43);
    // A token the app accepts as unexpired, so the workspace it opens keeps the session.
    const session = validToken();
    const fetchMock = stubApi({
      'POST /api/auth/oauth/exchange': () => reply(200, { token: session }),
    });
    sessionStorage.setItem('tf_oauth_nonce', 'k'.repeat(43));
    window.history.replaceState(null, '', `/oauth/callback#code=${code}`);
    renderApp('/oauth/callback');
    // The page is lazy-loaded; allow for a slow CI runner.
    await waitFor(() => expect(localStorage.getItem('token')).toBe(session), {
      timeout: 5000,
    });
    expect(window.location.hash).toBe('');
    const exchange = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/exchange'));
    expect(JSON.parse(String(exchange?.[1]?.body))).toEqual({ code, nonce: 'k'.repeat(43) });
    expect(sessionStorage.getItem('tf_oauth_nonce')).toBeNull();
    expect(store.getState().auth.token).toBe(session);
  });

  it('shows an alert with a way back when the code is missing or expired', async () => {
    stubApi({
      'POST /api/auth/oauth/exchange': () =>
        reply(400, { message: 'This sign-in link expired. Try again.' }),
    });
    window.history.replaceState(null, '', '/oauth/callback#code=broken');
    const { unmount } = renderApp('/oauth/callback');
    expect(await screen.findByRole('alert')).toHaveTextContent(/missing or broken/);
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toBeInTheDocument();
    unmount();

    window.history.replaceState(null, '', `/oauth/callback#code=${'b'.repeat(43)}`);
    renderApp('/oauth/callback');
    expect(await screen.findByRole('alert')).toHaveTextContent('This sign-in link expired');
    expect(localStorage.getItem('token')).toBeNull();
  });
});

describe('Settings sign-in methods', () => {
  const methods = (overrides: Record<string, unknown> = {}) => ({
    hasPassword: true,
    providers: { google: true, github: true },
    identities: [{ provider: 'google', email: 'pat@example.com', linkedAt: '2026-12-02' }],
    ...overrides,
  });

  it('lists methods, disconnects one and announces it', async () => {
    signIn();
    let current = methods();
    const fetchMock = stubApi({
      'GET /api/auth/identities': () => reply(200, current),
      'DELETE /api/auth/identities/google': () => {
        current = methods({ identities: [] });
        return reply(200, { message: 'Disconnected' });
      },
    });
    renderApp('/settings');
    const panel = (await screen.findByRole('heading', { name: 'Sign-in methods' })).parentElement!;
    expect(within(panel).getByText('connected as pat@example.com')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Connect GitHub' })).toBeEnabled();
    await userEvent.click(within(panel).getByRole('button', { name: 'Disconnect Google' }));
    expect(await within(panel).findByRole('status')).toHaveTextContent('Google disconnected.');
    expect(within(panel).getByRole('button', { name: 'Connect Google' })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([, init]) => (init as RequestInit | undefined)?.method === 'DELETE',
      ),
    ).toBe(true);
  });

  it('will not let the only sign-in method be disconnected', async () => {
    signIn();
    stubApi({
      'GET /api/auth/identities': () => reply(200, methods({ hasPassword: false })),
    });
    renderApp('/settings');
    const button = await screen.findByRole('button', { name: 'Disconnect Google' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/only way to sign in/);
  });

  it('confirms a connect flow from this tab, then announces it', async () => {
    signIn();
    sessionStorage.setItem('tf_oauth_nonce', 'k'.repeat(43));
    const fetchMock = stubApi({
      'POST /api/auth/oauth/link/complete': () =>
        reply(200, { provider: 'google', message: 'Connected' }),
      'GET /api/auth/identities': () => reply(200, methods()),
    });
    window.history.replaceState(null, '', `/settings#link_code=${'c'.repeat(43)}`);
    renderApp('/settings');
    const panel = (await screen.findByRole('heading', { name: 'Sign-in methods' })).parentElement!;
    await waitFor(
      () => expect(within(panel).getByRole('status')).toHaveTextContent('Google connected.'),
      { timeout: 5000 },
    );
    expect(window.location.hash).toBe('');
    const complete = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/link/complete'));
    expect(JSON.parse(String(complete?.[1]?.body))).toEqual({
      code: 'c'.repeat(43),
      nonce: 'k'.repeat(43),
    });
  });

  it('explains a connect link opened in another tab or account', async () => {
    signIn();
    stubApi({
      'POST /api/auth/oauth/link/complete': () =>
        reply(400, { code: 'session-mismatch', message: 'expired' }),
      'GET /api/auth/identities': () => reply(200, methods()),
    });
    window.history.replaceState(null, '', `/settings#link_code=${'c'.repeat(43)}`);
    renderApp('/settings');
    expect(
      await screen.findByText(/opened in a different tab or account/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  it('keeps showing a connected provider after the owner turns that provider off', async () => {
    signIn();
    stubApi({
      'GET /api/auth/identities': () =>
        reply(200, methods({ providers: { google: false, github: false } })),
    });
    renderApp('/settings');
    expect(await screen.findByRole('button', { name: 'Disconnect Google' })).toBeEnabled();
  });

  it('stays hidden while no provider is turned on', async () => {
    signIn();
    stubApi({
      'GET /api/auth/identities': () =>
        reply(200, methods({ providers: { google: false, github: false }, identities: [] })),
    });
    renderApp('/settings');
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Sign-in methods' })).not.toBeInTheDocument();
  });
});

it('removes only the requested key from the address-bar fragment', () => {
  window.history.replaceState(null, '', '/settings#link_code=abc&other=1');
  expect(takeHashParam('link_code')).toBe('abc');
  expect(window.location.hash).toBe('#other=1');
  expect(takeHashParam('missing')).toBeNull();
  expect(window.location.hash).toBe('#other=1');
});
