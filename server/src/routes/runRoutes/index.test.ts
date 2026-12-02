jest.mock('../../services/aiKeyService', () => ({
  readSavedKeyState: jest.fn(async () => ({ state: 'missing' })),
}));
jest.mock('../../models/userModel', () => ({
  ...jest.requireActual('../../models/userModel'),
  User: { findById: jest.fn(() => ({ select: () => ({ lean: async () => null }) })) },
}));
jest.mock('../../services/demoService', () => ({ isDemoAccount: jest.fn(async () => false) }));
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import routes from './index';
import { runExecutor, RunExecutionError } from '../../services/runService/execution';
jest.mock('../../services/runService/execution', () => {
  const actual = jest.requireActual('../../services/runService/execution');
  return { ...actual, runExecutor: { execute: jest.fn(), cancel: jest.fn() } };
});
import {
  createOwnedRun,
  getOwnedRun,
  listOwnedRuns,
  RunInputError,
} from '../../services/runService';
jest.mock('../../services/runService', () => {
  const actual = jest.requireActual('../../services/runService');
  return { ...actual, createOwnedRun: jest.fn(), getOwnedRun: jest.fn(), listOwnedRuns: jest.fn() };
});
const app = express();
app.use(express.json());
app.use('/api/runs', routes);
const owner = '507f1f77bcf86cd799439011';
const id = '507f1f77bcf86cd799439012';
const agent = '507f1f77bcf86cd799439013';
const auth = { Authorization: `Bearer ${jwt.sign({ id: owner }, 'test-jwt-secret')}` };
const body = { taskId: id, agentId: agent, input: 'Synthetic input' };
const key = 'synthetic-key-1234';
beforeEach(() => jest.clearAllMocks());
it('requires authentication before any run access', async () => {
  expect((await request(app).get('/api/runs')).status).toBe(401);
  expect(listOwnedRuns).not.toHaveBeenCalled();
});
it.each([
  [],
  null,
  {},
  { ...body, input: '' },
  { ...body, input: 'x'.repeat(8001) },
  { ...body, taskId: 'invalid' },
  { ...body, agentId: {} },
])('rejects invalid creation %s before services', async (value) => {
  expect(
    (
      await request(app)
        .post('/api/runs')
        .set(auth)
        .set('Idempotency-Key', key)
        .set('Content-Type', 'application/json')
        .send(JSON.stringify(value))
    ).status,
  ).toBe(400);
  expect(createOwnedRun).not.toHaveBeenCalled();
});
it('requires a stable valid idempotency header', async () => {
  expect((await request(app).post('/api/runs').set(auth).send(body)).status).toBe(400);
  expect(createOwnedRun).not.toHaveBeenCalled();
});
it('passes only allowed owner-controlled fields and returns the idempotent HTTP status', async () => {
  jest.mocked(createOwnedRun).mockResolvedValue({ run: { _id: id }, created: false } as never);
  const response = await request(app)
    .post('/api/runs')
    .set(auth)
    .set('Idempotency-Key', key)
    .send({ ...body, owner: agent, context: { injected: true }, status: 'approved' });
  expect(response.status).toBe(200);
  expect(createOwnedRun).toHaveBeenCalledWith(owner, { ...body, idempotencyKey: key });
});
it('returns typed idempotency conflicts and generic unexpected errors', async () => {
  jest.mocked(createOwnedRun).mockRejectedValueOnce(new RunInputError(409, 'Conflict'));
  expect(
    (await request(app).post('/api/runs').set(auth).set('Idempotency-Key', key).send(body)).status,
  ).toBe(409);
  jest.mocked(createOwnedRun).mockRejectedValueOnce(new Error('private DB details'));
  expect(
    (await request(app).post('/api/runs').set(auth).set('Idempotency-Key', key).send(body)).body,
  ).toEqual({ message: 'Server error' });
});
it('lists only owner records without caching private run data', async () => {
  jest.mocked(listOwnedRuns).mockResolvedValue([] as never);
  const response = await request(app).get('/api/runs').set(auth);
  expect(response.body).toEqual({ runs: [] });
  expect(response.headers['cache-control']).toBe('no-store');
  expect(listOwnedRuns).toHaveBeenCalledWith(owner);
});
it('hides malformed IDs without service work', async () => {
  expect((await request(app).get('/api/runs/not-an-id').set(auth)).status).toBe(404);
  expect(getOwnedRun).not.toHaveBeenCalled();
});
it('passes only explicit mode and owner to safeguarded execution, with an owned cancellation signal', async () => {
  jest
    .mocked(runExecutor.execute)
    .mockResolvedValue({ _id: id, status: 'awaiting-approval' } as never);
  const response = await request(app)
    .post(`/api/runs/${id}/execute`)
    .set(auth)
    .send({ mode: 'demo', permissions: ['shell.execute'], owner: agent, context: 'injected' });
  expect(response.status).toBe(200);
  expect(runExecutor.execute).toHaveBeenCalledWith(
    owner,
    id,
    'demo',
    expect.any(AbortSignal),
    false,
    'draft',
    undefined,
    { providerKey: undefined },
  );
  expect(response.headers['cache-control']).toBe('no-store');
});
it('maps foreign execution to404 and unavailable modes to503 without exposing raw errors', async () => {
  jest
    .mocked(runExecutor.execute)
    .mockRejectedValueOnce(new RunExecutionError(404, 'Run not found'))
    .mockRejectedValueOnce(
      new RunExecutionError(503, 'Selected run execution mode is unavailable'),
    );
  expect(
    (await request(app).post(`/api/runs/${id}/execute`).set(auth).send({ mode: 'demo' })).status,
  ).toBe(404);
  expect(
    (await request(app).post(`/api/runs/${id}/execute`).set(auth).send({ mode: 'local' })).status,
  ).toBe(503);
});
it('passes only explicitly selected workflow alongside owned mode/context flags', async () => {
  jest.mocked(runExecutor.execute).mockResolvedValue({
    _id: id,
    status: 'awaiting-approval',
    workflow: 'chief-of-staff',
  } as never);
  const response = await request(app)
    .post(`/api/runs/${id}/execute`)
    .set(auth)
    .send({
      mode: 'demo',
      workflow: 'chief-of-staff',
      includeProject: true,
      owner: agent,
      proposal: { agentId: agent },
      context: 'injected',
    });
  expect(response.status).toBe(200);
  expect(runExecutor.execute).toHaveBeenCalledWith(
    owner,
    id,
    'demo',
    expect.any(AbortSignal),
    true,
    'chief-of-staff',
    undefined,
    { providerKey: undefined },
  );
  expect(response.headers['cache-control']).toBe('no-store');
});

it('passes a visitor key from its header straight to execution and never echoes it', async () => {
  const providerKey = 'test-provider-key-0123456789abcdef';
  jest.mocked(runExecutor.execute).mockResolvedValueOnce({ _id: id } as never);
  const ok = await request(app)
    .post(`/api/runs/${id}/execute`)
    .set(auth)
    .set('X-AI-Provider-Key', providerKey)
    .send({ mode: 'hosted' });
  expect(ok.status).toBe(200);
  expect(runExecutor.execute).toHaveBeenLastCalledWith(
    owner,
    id,
    'hosted',
    expect.any(AbortSignal),
    false,
    'draft',
    undefined,
    { providerKey },
  );
  jest
    .mocked(runExecutor.execute)
    .mockRejectedValueOnce(new Error('upstream failure mentioning ' + providerKey));
  const failed = await request(app)
    .post(`/api/runs/${id}/execute`)
    .set(auth)
    .set('X-AI-Provider-Key', providerKey)
    .send({ mode: 'hosted' });
  expect(failed.status).toBe(503);
  expect(JSON.stringify(failed.body)).not.toContain(providerKey);
  expect(JSON.stringify(failed.headers)).not.toContain(providerKey);
});
it('maps the hosted free-tier limit to 429', async () => {
  jest
    .mocked(runExecutor.execute)
    .mockRejectedValueOnce(new RunExecutionError(429, 'Hosted limit reached'));
  const response = await request(app)
    .post(`/api/runs/${id}/execute`)
    .set(auth)
    .send({ mode: 'hosted' });
  expect(response.status).toBe(429);
  expect(response.body).toEqual({ message: 'Hosted limit reached' });
});

it('keeps a demo account off the site hosted quota but allows its own key', async () => {
  const { isDemoAccount } = jest.requireMock('../../services/demoService') as {
    isDemoAccount: jest.Mock;
  };
  isDemoAccount.mockResolvedValueOnce(true);
  const refused = await request(app)
    .post(`/api/runs/${id}/execute`)
    .set(auth)
    .send({ mode: 'hosted' });
  expect(refused.status).toBe(403);
  expect(refused.body.message).toMatch(/demo runs simulation only/i);
  expect(runExecutor.execute).not.toHaveBeenCalled();

  // With the visitor's own key, the check is skipped and the run goes ahead.
  jest.mocked(runExecutor.execute).mockResolvedValueOnce({ id } as never);
  const own = await request(app)
    .post(`/api/runs/${id}/execute`)
    .set(auth)
    .set('X-AI-Provider-Key', 'test-provider-key-0123456789abcdef')
    .send({ mode: 'hosted' });
  expect(own.status).toBe(200);
  expect(isDemoAccount).toHaveBeenCalledTimes(1);
});

describe('runs on the chosen bring-your-own-key provider (KAN-85)', () => {
  const ownKey = 'test-provider-key-0123456789abcdef';
  const lean = (value: unknown) => ({ select: () => ({ lean: async () => value }) }) as never;

  it('uses a tab-only key and model from the request', async () => {
    jest.mocked(runExecutor.execute).mockResolvedValueOnce({ id } as never);
    const response = await request(app)
      .post(`/api/runs/${id}/execute`)
      .set(auth)
      .set('X-AI-Provider', 'anthropic')
      .set('X-AI-Provider-Key', ownKey)
      .set('X-AI-Model', 'claude-haiku-5-5')
      .send({ mode: 'hosted' });
    expect(response.status).toBe(200);
    expect(jest.mocked(runExecutor.execute).mock.calls[0][7]).toEqual({
      ownProvider: { provider: 'anthropic', apiKey: ownKey, model: 'claude-haiku-5-5' },
    });
    expect(JSON.stringify(response.body)).not.toContain(ownKey);
  });

  it('falls back to the saved key and the model chosen in Settings', async () => {
    const { readSavedKeyState } = jest.requireMock('../../services/aiKeyService') as {
      readSavedKeyState: jest.Mock;
    };
    const { User } = jest.requireMock('../../models/userModel') as {
      User: { findById: jest.Mock };
    };
    readSavedKeyState.mockResolvedValueOnce({ key: ownKey });
    User.findById.mockReturnValueOnce(lean({ aiSettings: { provider: 'xai', model: 'grok-4' } }));
    jest.mocked(runExecutor.execute).mockResolvedValueOnce({ id } as never);
    const response = await request(app)
      .post(`/api/runs/${id}/execute`)
      .set(auth)
      .set('X-AI-Provider', 'xai')
      .send({ mode: 'hosted' });
    expect(response.status).toBe(200);
    expect(jest.mocked(runExecutor.execute).mock.calls[0][7]).toEqual({
      ownProvider: { provider: 'xai', apiKey: ownKey, model: 'grok-4' },
    });
  });

  it('says what is missing instead of running', async () => {
    const missingKey = await request(app)
      .post(`/api/runs/${id}/execute`)
      .set(auth)
      .set('X-AI-Provider', 'openai')
      .send({ mode: 'hosted' });
    // The refusal goes through the executor, after its ownership check, so it is audited.
    expect(jest.mocked(runExecutor.execute).mock.calls[0][7]).toEqual({
      ownProviderError: 'Add a ChatGPT key in Settings first',
    });
    const unknown = await request(app)
      .post(`/api/runs/${id}/execute`)
      .set(auth)
      .set('X-AI-Provider', 'deepseek')
      .send({ mode: 'hosted' });
    expect(jest.mocked(runExecutor.execute).mock.calls[1][7]).toEqual({
      ownProviderError: 'Choose a supported AI provider',
    });
    void missingKey;
    void unknown;
  });

  it('says when a saved key can no longer be opened', async () => {
    const { readSavedKeyState } = jest.requireMock('../../services/aiKeyService') as {
      readSavedKeyState: jest.Mock;
    };
    readSavedKeyState.mockResolvedValueOnce({ state: 'unreadable' });
    await request(app)
      .post(`/api/runs/${id}/execute`)
      .set(auth)
      .set('X-AI-Provider', 'meta')
      .send({ mode: 'hosted' });
    expect(jest.mocked(runExecutor.execute).mock.calls[0][7]).toEqual({
      ownProviderError: 'Your saved Muse key can no longer be opened. Save it again in Settings.',
    });
  });

  it('follows the saved Settings choice when the page names no provider', async () => {
    const { readSavedKeyState } = jest.requireMock('../../services/aiKeyService') as {
      readSavedKeyState: jest.Mock;
    };
    const { User } = jest.requireMock('../../models/userModel') as {
      User: { findById: jest.Mock };
    };
    jest.mocked(runExecutor.execute).mockResolvedValue({ id } as never);
    // A saved provider choice is used even when the request does not name it.
    readSavedKeyState.mockResolvedValueOnce({ key: ownKey });
    User.findById.mockReturnValueOnce(
      lean({ aiSettings: { provider: 'anthropic', model: 'claude-haiku-5-5' } }),
    );
    await request(app).post(`/api/runs/${id}/execute`).set(auth).send({ mode: 'hosted' });
    expect(jest.mocked(runExecutor.execute).mock.calls[0][7]).toEqual({
      ownProvider: { provider: 'anthropic', apiKey: ownKey, model: 'claude-haiku-5-5' },
    });
    // Simulation only in Settings refuses a hosted run.
    User.findById.mockReturnValueOnce(lean({ aiSettings: { provider: 'simulation' } }));
    await request(app).post(`/api/runs/${id}/execute`).set(auth).send({ mode: 'hosted' });
    expect(jest.mocked(runExecutor.execute).mock.calls[1][7]).toEqual({
      ownProviderError:
        'Your AI setting is Simulation only. Change it in Settings to use a hosted model.',
    });
    // Free, or no choice yet, uses the site's free tier.
    User.findById.mockReturnValueOnce(lean({ aiSettings: { provider: 'free' } }));
    await request(app).post(`/api/runs/${id}/execute`).set(auth).send({ mode: 'hosted' });
    expect(jest.mocked(runExecutor.execute).mock.calls[2][7]).toEqual({ providerKey: undefined });
    jest.mocked(runExecutor.execute).mockReset();
  });
});

describe('browser relay endpoints (KAN-86)', () => {
  const savedWait = process.env.BROWSER_PROMPT_WAIT_MS;
  beforeAll(() => {
    process.env.BROWSER_PROMPT_WAIT_MS = '300';
  });
  afterAll(() => {
    if (savedWait === undefined) delete process.env.BROWSER_PROMPT_WAIT_MS;
    else process.env.BROWSER_PROMPT_WAIT_MS = savedWait;
  });
  const { browserRelay, browserRelayKey } = jest.requireActual(
    '../../ai/browserRelay',
  ) as typeof import('../../ai/browserRelay');
  const signal = () => new AbortController().signal;

  it('gives only the run owner the waiting prompt and takes back one answer', async () => {
    expect((await request(app).get(`/api/runs/${id}/browser-prompt`).set(auth)).status).toBe(204);
    const waiting = browserRelay
      .adapterFor(browserRelayKey(owner, id))
      .chat([{ role: 'user', content: 'Draft it' }], { signal: signal() });
    const prompt = await request(app).get(`/api/runs/${id}/browser-prompt`).set(auth);
    expect(prompt.status).toBe(200);
    expect(prompt.headers['cache-control']).toBe('no-store');
    expect(prompt.body.prompt).toMatchObject({ kind: 'chat', messages: [{ content: 'Draft it' }] });
    const other = { Authorization: `Bearer ${jwt.sign({ id: agent }, 'test-jwt-secret')}` };
    expect((await request(app).get(`/api/runs/${id}/browser-prompt`).set(other)).status).toBe(204);
    const { attemptId } = prompt.body.prompt as { attemptId: string };
    expect(
      (
        await request(app)
          .post(`/api/runs/${id}/browser-result`)
          .set(other)
          .send({ attemptId, text: 'Not yours' })
      ).status,
    ).toBe(409);
    expect(
      (await request(app).post(`/api/runs/${id}/browser-result`).set(auth).send({ attemptId }))
        .status,
    ).toBe(400);
    const answered = await request(app)
      .post(`/api/runs/${id}/browser-result`)
      .set(auth)
      .send({ attemptId, text: 'Local draft' });
    expect(answered.status).toBe(204);
    await expect(waiting).resolves.toBe('Local draft');
    expect(
      (
        await request(app)
          .post(`/api/runs/${id}/browser-result`)
          .set(auth)
          .send({ attemptId, text: 'Again' })
      ).status,
    ).toBe(409);
  });

  it('waits briefly for a prompt that arrives, and matches the run id in any case', async () => {
    const pending = request(app).get(`/api/runs/${id.toUpperCase()}/browser-prompt`).set(auth);
    const waiting = browserRelay
      .adapterFor(browserRelayKey(owner, id))
      .chat([{ role: 'user', content: 'Later' }], { signal: signal() });
    const response = await pending;
    expect(response.status).toBe(200);
    const { attemptId } = response.body.prompt as { attemptId: string };
    expect(
      (
        await request(app)
          .post(`/api/runs/${id.toUpperCase()}/browser-result`)
          .set(auth)
          .send({ attemptId, text: 'Done' })
      ).status,
    ).toBe(204);
    await expect(waiting).resolves.toBe('Done');
  });

  it('runs local mode only when Settings choose a local model', async () => {
    const { User } = jest.requireMock('../../models/userModel') as {
      User: { findById: jest.Mock };
    };
    const lean = (value: unknown) => ({ select: () => ({ lean: async () => value }) }) as never;
    jest.mocked(runExecutor.execute).mockResolvedValue({ id } as never);
    await request(app).post(`/api/runs/${id}/execute`).set(auth).send({ mode: 'browser' });
    expect(jest.mocked(runExecutor.execute).mock.calls[0][7]).toEqual({
      ownProviderError: 'Choose a local model in Settings to run drafts on your computer.',
    });
    User.findById.mockReturnValueOnce(
      lean({ aiSettings: { provider: 'local', model: 'llama3.2' } }),
    );
    await request(app).post(`/api/runs/${id}/execute`).set(auth).send({ mode: 'browser' });
    expect(jest.mocked(runExecutor.execute).mock.calls[1][7]).toEqual({ providerKey: undefined });
    jest.mocked(runExecutor.execute).mockReset();
  });

  it('requires a signed-in user and a well-formed run id', async () => {
    expect((await request(app).get(`/api/runs/${id}/browser-prompt`)).status).toBe(401);
    expect((await request(app).get('/api/runs/not-an-id/browser-prompt').set(auth)).status).toBe(
      404,
    );
  });
});
