import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp, stubTaskApi } from '../../test/renderApp';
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
});
