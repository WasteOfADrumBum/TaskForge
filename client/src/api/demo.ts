import { fetchApi, readApiJson } from './request';
import { API_URL } from './http';

// "Try the demo" (KAN-87): the server makes a private, two-hour sample workspace for this visitor.
export const startDemoSession = async (signal?: AbortSignal) => {
  const response = await fetchApi(
    API_URL + '/api/auth/demo',
    { method: 'POST', signal },
    { mutation: false },
  );
  const body = await readApiJson<{ token?: string; expiresAt?: string; message?: string }>(
    response,
  ).catch(() => ({}) as { token?: string; expiresAt?: string; message?: string });
  if (!response.ok || typeof body.token !== 'string') {
    throw new Error(body.message ?? 'The demo could not start. Try again in a moment.');
  }
  return body.token;
};
