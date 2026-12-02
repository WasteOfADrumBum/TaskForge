import type { AppDispatch } from '../redux/store';
import {
  DEMO_ENDED_MESSAGE,
  sessionExpired,
  SESSION_EXPIRED_MESSAGE,
} from '../redux/slices/authSlice';
import { clearProviderKey } from './providerKey';

export { SESSION_EXPIRED_MESSAGE };

export class SessionExpiredError extends Error {
  constructor() {
    super(SESSION_EXPIRED_MESSAGE);
    this.name = 'SessionExpiredError';
  }
}

// This is a UI check only; the server still verifies the signature and expiration.
export const isTokenExpired = (token: string): boolean => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      exp?: number;
    };
    return (
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp * 1000 <= Date.now()
    );
  } catch {
    return true;
  }
};

const readPayload = (token: string): Record<string, unknown> | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const value: unknown = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

// A "Try the demo" session (KAN-87). Display only; the server enforces what a demo can do.
export const isDemoToken = (token: string) => readPayload(token)?.demo === true;
export const tokenExpiry = (token: string) => {
  const exp = readPayload(token)?.exp;
  return typeof exp === 'number' && Number.isFinite(exp) ? new Date(exp * 1000) : null;
};

export const expireSession = (dispatch: AppDispatch) => {
  const ended = isDemoToken(localStorage.getItem('token') ?? '');
  localStorage.removeItem('token');
  clearProviderKey();
  dispatch(sessionExpired(ended ? DEMO_ENDED_MESSAGE : undefined));
};
