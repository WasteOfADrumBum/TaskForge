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
jest.mock('../../services/demoService', () => {
  const actual = jest.requireActual('../../services/demoService');
  return {
    DemoUnavailableError: actual.DemoUnavailableError,
    createDemoAccount: jest.fn(),
    isDemoAccount: jest.fn(),
  };
});

import request from 'supertest';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import app from '../../app';
import { DemoUnavailableError, createDemoAccount, isDemoAccount } from '../../services/demoService';
import { signSessionToken } from '../../services/sessionService';

describe('POST /api/auth/demo', () => {
  beforeEach(() => jest.resetAllMocks());

  it('returns a demo session that expires with the throwaway account', async () => {
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    jest
      .mocked(createDemoAccount)
      .mockResolvedValueOnce({ userId: '0123456789abcdef01234567', tokenVersion: 0, expiresAt });
    const response = await request(app).post('/api/auth/demo');
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.expiresAt).toBe(expiresAt.toISOString());
    const payload = jwt.verify(response.body.token, 'test-jwt-secret') as JwtPayload;
    expect(payload).toMatchObject({ id: '0123456789abcdef01234567', v: 0, demo: true });
    expect(Math.abs((payload.exp ?? 0) * 1000 - expiresAt.getTime())).toBeLessThan(5000);
  });

  it('explains when the demo is off or busy, and hides other failures', async () => {
    jest.mocked(createDemoAccount).mockRejectedValueOnce(new DemoUnavailableError('full'));
    const busy = await request(app).post('/api/auth/demo');
    expect(busy.status).toBe(503);
    expect(busy.body.message).toMatch(/busy/);
    jest.mocked(createDemoAccount).mockRejectedValueOnce(new DemoUnavailableError('off'));
    expect((await request(app).post('/api/auth/demo')).body.message).toMatch(/turned off/);
    jest.mocked(createDemoAccount).mockRejectedValueOnce(new Error('mongo detail'));
    const failed = await request(app).post('/api/auth/demo');
    expect(failed.status).toBe(500);
    expect(JSON.stringify(failed.body)).not.toContain('mongo');
  });

  it('keeps Google and GitHub off a demo account', async () => {
    Object.assign(process.env, {
      OAUTH_CALLBACK_BASE: 'https://api.example.com',
      APP_URL: 'https://app.example.com',
      GOOGLE_CLIENT_ID: 'google-client-id.apps',
      GOOGLE_CLIENT_SECRET: 'google-secret',
    });
    try {
      jest.mocked(isDemoAccount).mockResolvedValueOnce(true);
      const response = await request(app)
        .post('/api/auth/oauth/google/link')
        .set('Authorization', `Bearer ${signSessionToken('0123456789abcdef01234567', 0)}`);
      expect(response.status).toBe(403);
    } finally {
      for (const key of [
        'OAUTH_CALLBACK_BASE',
        'APP_URL',
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
      ])
        delete process.env[key];
    }
  });
});
