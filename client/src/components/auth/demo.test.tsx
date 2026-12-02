import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp, signIn, stubTaskApi } from '../../test/renderApp';
import { setToken } from '../../redux/slices/authSlice';
import { expireSession } from '../../utils/session';
import { store } from '../../redux/store';
import { clearAuth } from '../../redux/slices/authSlice';
import { isDemoToken, tokenExpiry } from '../../utils/session';

const demoToken = (expSeconds = Math.floor(Date.now() / 1000) + 7200) =>
  'header.' + btoa(JSON.stringify({ id: 'd', v: 0, demo: true, exp: expSeconds })) + '.sig';
const reply = (status: number, body: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => structuredClone(body),
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  store.dispatch(clearAuth());
});

describe('Try the demo', () => {
  it('opens a private sample workspace from the landing page and says it is a demo', async () => {
    const { fetchMock } = stubTaskApi();
    const token = demoToken();
    const fallback = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      String(url).endsWith('/api/auth/demo')
        ? reply(201, { token, expiresAt: new Date().toISOString() })
        : fallback(url, init),
    );
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Try the demo' }));
    await waitFor(() => expect(localStorage.getItem('token')).toBe(token), { timeout: 5000 });
    const banner = await screen.findByRole('region', { name: 'Demo workspace' }, { timeout: 5000 });
    expect(banner).toHaveTextContent(/sample data/);
    expect(banner).toHaveTextContent(/no AI key is needed/);
    expect(screen.getByRole('link', { name: 'Create a free account' })).toBeInTheDocument();
  });

  it('explains when the demo is busy and stays on the page', async () => {
    const { fetchMock } = stubTaskApi();
    const fallback = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      String(url).endsWith('/api/auth/demo')
        ? reply(503, { message: 'The demo is busy right now. Try again in a few minutes.' })
        : fallback(url, init),
    );
    renderApp('/login');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Just looking? Try the demo' }),
    );
    expect(await screen.findByText(/The demo is busy right now/)).toBeInTheDocument();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('reads the demo flag and expiry from a token for display only', () => {
    expect(isDemoToken(demoToken(1_900_000_000))).toBe(true);
    expect(tokenExpiry(demoToken(1_900_000_000))?.getTime()).toBe(1_900_000_000_000);
    expect(isDemoToken('not.a.token')).toBe(false);
    expect(isDemoToken('header.' + btoa(JSON.stringify({ id: 'u' })) + '.sig')).toBe(false);
  });

  it('never offers the demo to someone signed in to a real account', async () => {
    stubTaskApi();
    signIn();
    renderApp('/login');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /demo/i })).not.toBeInTheDocument();
  });

  it('reopens a demo that is still running instead of starting another', async () => {
    const { fetchMock } = stubTaskApi();
    const token = demoToken();
    store.dispatch(setToken(token));
    localStorage.setItem('token', token);
    renderApp('/login');
    await userEvent.click(await screen.findByRole('button', { name: 'Back to your demo' }));
    expect(
      await screen.findByRole('region', { name: 'Demo workspace' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/auth/demo'))).toBe(
      false,
    );
  });

  it('says the demo ended, not that the session expired, when a demo times out', async () => {
    stubTaskApi();
    const token = demoToken();
    store.dispatch(setToken(token));
    localStorage.setItem('token', token);
    expireSession(store.dispatch);
    renderApp('/login');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Your demo has ended/);
    expect(screen.getByRole('button', { name: 'Just looking? Try the demo' })).toBeEnabled();
  });
});
