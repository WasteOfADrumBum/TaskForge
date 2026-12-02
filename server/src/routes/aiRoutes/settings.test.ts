jest.mock('../../services/aiKeyService', () => {
  const actual = jest.requireActual('../../services/aiKeyService');
  return {
    AiKeyUnavailableError: actual.AiKeyUnavailableError,
    listSavedKeys: jest.fn(async () => []),
    saveKey: jest.fn(),
    deleteKey: jest.fn(),
    readSavedKey: jest.fn(),
    savingKeysAvailable: jest.fn(() => true),
  };
});
jest.mock('../../services/demoService', () => ({ isDemoAccount: jest.fn(async () => false) }));
jest.mock('../../ai/keyedProviders', () => ({
  ...jest.requireActual('../../ai/keyedProviders'),
  listProviderModels: jest.fn(),
}));
jest.mock('../../models/userModel', () => ({
  ...jest.requireActual('../../models/userModel'),
  User: { findById: jest.fn(), updateOne: jest.fn() },
}));

import request from 'supertest';
import app from '../../app';
import { AIProviderError } from '../../ai/errors';
import { listProviderModels } from '../../ai/keyedProviders';
import { User } from '../../models/userModel';
import {
  AiKeyUnavailableError,
  listSavedKeys,
  readSavedKey,
  saveKey,
} from '../../services/aiKeyService';
import { isDemoAccount } from '../../services/demoService';
import { signSessionToken } from '../../services/sessionService';

const key = 'test-provider-key-0123456789abcdef';
const auth = { Authorization: `Bearer ${signSessionToken('0123456789abcdef01234567', 0)}` };
const lean = (value: unknown) => ({ select: () => ({ lean: async () => value }) }) as never;

describe('AI provider settings API', () => {
  beforeEach(() => jest.clearAllMocks());

  it('needs a signed-in user', async () => {
    expect((await request(app).get('/api/ai/settings')).status).toBe(401);
  });

  it('shows the choice and saved keys by provider and last four only', async () => {
    jest
      .mocked(User.findById)
      .mockReturnValueOnce(lean({ aiSettings: { provider: 'openai', model: 'gpt-a' } }));
    jest
      .mocked(listSavedKeys)
      .mockResolvedValueOnce([{ provider: 'openai', last4: 'cdef', savedAt: new Date(0) }]);
    const response = await request(app).get('/api/ai/settings').set(auth);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      selected: { provider: 'openai', model: 'gpt-a' },
      savedKeys: [{ provider: 'openai', last4: 'cdef' }],
      canSaveKeys: true,
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('saves the choice and refuses unknown options or odd model names', async () => {
    const ok = await request(app)
      .put('/api/ai/settings')
      .set(auth)
      .send({ provider: 'anthropic', model: 'claude-haiku-5-5' });
    expect(ok.status).toBe(200);
    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: '0123456789abcdef01234567' },
      { $set: { aiSettings: { provider: 'anthropic', model: 'claude-haiku-5-5' } } },
    );
    for (const body of [{ provider: 'deepseek' }, { provider: 'openai', model: '../x' }]) {
      expect((await request(app).put('/api/ai/settings').set(auth).send(body)).status).toBe(400);
    }
  });

  it('saves a key without ever echoing it, and refuses demos and an unset secret', async () => {
    jest.mocked(saveKey).mockResolvedValueOnce({ provider: 'xai', last4: 'cdef' });
    const saved = await request(app).put('/api/ai/keys/xai').set(auth).send({ key });
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.body)).not.toContain(key);
    expect(saveKey).toHaveBeenCalledWith('0123456789abcdef01234567', 'xai', key);

    expect((await request(app).put('/api/ai/keys/xai').set(auth).send({ key: 'x' })).status).toBe(
      400,
    );
    expect((await request(app).put('/api/ai/keys/other').set(auth).send({ key })).status).toBe(404);

    jest.mocked(saveKey).mockRejectedValueOnce(new AiKeyUnavailableError('not-configured'));
    const unset = await request(app).put('/api/ai/keys/xai').set(auth).send({ key });
    expect(unset.status).toBe(503);
    expect(unset.body.message).toMatch(/This tab only/);

    jest.mocked(isDemoAccount).mockResolvedValueOnce(true);
    expect((await request(app).put('/api/ai/keys/xai').set(auth).send({ key })).status).toBe(403);
  });

  it('tests a connection with the given key or the saved one, and explains a rejected key', async () => {
    jest.mocked(listProviderModels).mockResolvedValueOnce(['gpt-a']);
    const given = await request(app).post('/api/ai/test/openai').set(auth).send({ key });
    expect(given.body).toEqual({ ok: true, models: ['gpt-a'] });
    expect(listProviderModels).toHaveBeenCalledWith('openai', key);

    jest.mocked(readSavedKey).mockResolvedValueOnce(key);
    jest.mocked(listProviderModels).mockRejectedValueOnce(new AIProviderError('KEY_REJECTED'));
    const rejected = await request(app).post('/api/ai/test/openai').set(auth).send({});
    expect(rejected.body).toMatchObject({ ok: false, code: 'KEY_REJECTED' });
    expect(JSON.stringify(rejected.body)).not.toContain(key);

    jest.mocked(readSavedKey).mockResolvedValueOnce(null);
    expect((await request(app).post('/api/ai/test/openai').set(auth).send({})).status).toBe(400);
  });
});
