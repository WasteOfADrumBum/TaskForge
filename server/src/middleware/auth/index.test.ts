jest.mock('../../services/sessionService', () => ({
  ...jest.requireActual('../../services/sessionService'),
  findSessionVersion: jest.fn(),
}));

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { findSessionVersion, signSessionToken } from '../../services/sessionService';
import { requireAuth } from '.';

const app = express();
app.get('/private', requireAuth, (req, res) => res.json({ userId: req.userId }));

const userId = '507f1f77bcf86cd799439011';
const call = (token: string) =>
  request(app).get('/private').set('Authorization', `Bearer ${token}`);
const mockedVersion = jest.mocked(findSessionVersion);

describe('requireAuth session version', () => {
  beforeEach(() => jest.clearAllMocks());

  it('accepts a token whose version matches the account', async () => {
    mockedVersion.mockResolvedValueOnce(2);
    const response = await call(signSessionToken(userId, 2));
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ userId });
    expect(mockedVersion).toHaveBeenCalledWith(userId);
  });

  it('rejects a token issued before the latest password reset', async () => {
    mockedVersion.mockResolvedValueOnce(1);
    const response = await call(signSessionToken(userId, 0));
    expect(response.status).toBe(401);
    expect(response.body).toEqual({ message: 'Invalid or expired token' });
  });

  it('treats a token without a version as version 0', async () => {
    const legacy = jwt.sign({ id: userId }, 'test-jwt-secret');
    mockedVersion.mockResolvedValueOnce(0);
    expect((await call(legacy)).status).toBe(200);
    mockedVersion.mockResolvedValueOnce(1);
    expect((await call(legacy)).status).toBe(401);
  });

  it('rejects a version ahead of the account', async () => {
    mockedVersion.mockResolvedValueOnce(0);
    expect((await call(signSessionToken(userId, 5))).status).toBe(401);
  });

  it('fails closed when the version lookup fails', async () => {
    mockedVersion.mockRejectedValueOnce(new Error('down'));
    const response = await call(signSessionToken(userId, 0));
    expect(response.status).toBe(503);
    expect(response.body.message).toMatch(/unavailable/i);
  });

  it('does not look up the version for a bad signature or a token without an id', async () => {
    expect((await call(jwt.sign({ id: userId }, 'wrong-secret'))).status).toBe(401);
    expect((await call(jwt.sign({ sub: userId }, 'test-jwt-secret'))).status).toBe(401);
    expect((await call(jwt.sign({ id: 42 }, 'test-jwt-secret'))).status).toBe(401);
    expect(mockedVersion).not.toHaveBeenCalled();
  });
});
