import { authenticatedFetch, readAuthenticatedJson } from './authenticatedFetch';
import { API_URL, authHeaders, getErrorMessage } from './http';

// Settings › AI provider (KAN-85). Saved keys go to the server only to be encrypted there; the
// server never sends a key back, only its provider, last four characters and saved date.
export type KeyedProvider = 'anthropic' | 'openai' | 'gemini' | 'xai' | 'meta';
export type AiChoice = 'simulation' | 'free' | 'local' | KeyedProvider;
export interface SavedKey {
  provider: KeyedProvider;
  last4: string;
  savedAt: string;
  // Stored but no longer readable (the server secret changed); save it again.
  unreadable?: true;
}
export interface AiSettings {
  selected: { provider: AiChoice; model?: string };
  savedKeys: SavedKey[];
  canSaveKeys: boolean;
  freeAvailable: boolean;
}
export type ConnectionResult =
  { ok: true; models: string[] } | { ok: false; code?: string; message: string };

const call = async <T>(
  token: string,
  path: string,
  init: RequestInit,
  fallback: string,
): Promise<T> => {
  const response = await authenticatedFetch(API_URL + path, {
    ...init,
    headers: authHeaders(token),
  });
  if (!response.ok) throw new Error(await getErrorMessage(response, fallback, token));
  return readAuthenticatedJson<T>(response, token);
};

export const getAiSettings = (token: string, signal?: AbortSignal) =>
  call<AiSettings>(token, '/api/ai/settings', { signal }, 'Unable to load AI settings');

export const setAiChoice = (token: string, provider: AiChoice, model?: string) =>
  call<{ selected: AiSettings['selected'] }>(
    token,
    '/api/ai/settings',
    { method: 'PUT', body: JSON.stringify({ provider, ...(model && { model }) }) },
    'Unable to save your choice',
  );

export const saveAiKey = (token: string, provider: KeyedProvider, key: string) =>
  call<{ provider: KeyedProvider; last4: string }>(
    token,
    '/api/ai/keys/' + provider,
    { method: 'PUT', body: JSON.stringify({ key }) },
    'Unable to save the key',
  );

export const deleteAiKey = (token: string, provider: KeyedProvider) =>
  call<{ message: string }>(
    token,
    '/api/ai/keys/' + provider,
    { method: 'DELETE' },
    'Unable to delete the key',
  );

// With a key: test that key (kept only in this tab). Without: test the saved key.
export const testAiConnection = (token: string, provider: KeyedProvider, key?: string) =>
  call<ConnectionResult>(
    token,
    '/api/ai/test/' + provider,
    { method: 'POST', body: JSON.stringify(key ? { key } : {}) },
    'Unable to test the connection',
  );
