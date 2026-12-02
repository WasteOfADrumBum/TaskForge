jest.mock('../../services/sessionService', () => ({
  ...jest.requireActual('../../services/sessionService'),
  findSessionVersion: async () => 0,
  demoAccountActive: jest.fn(async () => true),
}));

import express from 'express';
import request from 'supertest';
import { DEMO_BODY_MAX_BYTES, DEMO_WRITE_LIMIT, requireAuth } from '.';
import { demoAccountActive, signSessionToken } from '../../services/sessionService';

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(requireAuth);
app.all('/thing', (_req, res) => res.json({ ok: true }));

const demo = (id: string) => `Bearer ${signSessionToken(id, 0, { expiresInSeconds: 600 })}`;

describe('requireAuth for demo sessions', () => {
  it('rejects a demo token once its account is gone', async () => {
    jest.mocked(demoAccountActive).mockResolvedValueOnce(false);
    const response = await request(app)
      .get('/thing')
      .set('Authorization', demo('0'.repeat(24)));
    expect(response.status).toBe(401);
  });

  it('refuses large demo writes but lets reads through', async () => {
    const id = '1'.repeat(24);
    expect((await request(app).get('/thing').set('Authorization', demo(id))).status).toBe(200);
    const big = await request(app)
      .post('/thing')
      .set('Authorization', demo(id))
      .send({ text: 'x'.repeat(DEMO_BODY_MAX_BYTES) });
    expect(big.status).toBe(413);
  });

  it('caps the number of changes one demo can make', async () => {
    const id = '2'.repeat(24);
    for (let i = 0; i < DEMO_WRITE_LIMIT; i += 1) {
      const ok = await request(app).post('/thing').set('Authorization', demo(id)).send({});
      expect(ok.status).toBe(200);
    }
    const over = await request(app).post('/thing').set('Authorization', demo(id)).send({});
    expect(over.status).toBe(429);
    expect(over.body.message).toMatch(/limit of changes/);
    // A normal session is not limited this way.
    const normal = await request(app)
      .post('/thing')
      .set('Authorization', `Bearer ${signSessionToken(id, 0)}`)
      .send({});
    expect(normal.status).toBe(200);
  });
});
