import { Run } from '../../models/runModel';
import * as permission from '../permissionService';
import * as audit from '../auditService';
import * as runs from './index';
import { createRunExecutor } from './execution';
import { browserRelayKey, createBrowserRelay } from '../../ai/browserRelay';
import type { AIProvider } from '../../ai/provider';
import { AIProviderError } from '../../ai/errors';
const owner = '507f1f77bcf86cd799439011';
const id = '507f1f77bcf86cd799439012';
const agent = '507f1f77bcf86cd799439013';
const initial = () =>
  new Run({
    _id: id,
    owner,
    task: id,
    agent,
    input: 'Synthetic private input',
    status: 'queued',
    version: 0,
    idempotencyKey: 'synthetic-key-1234',
    requestFingerprint: 'a'.repeat(64),
  });
const env = { ...process.env };
afterEach(() => {
  jest.restoreAllMocks();
  for (const key of ['NODE_ENV', 'AI_PROVIDER']) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
});
const fixture = (
  chat: AIProvider['chat'] = async () => ({
    value: 'Simulated draft',
    provider: 'demo',
    simulation: true,
    label: 'Simulation: no model',
  }),
  providerId: 'demo' | 'ollama' | 'gemini' | 'anthropic' | 'openai' = 'demo',
  executorOptions: { now?: () => number } = {},
) => {
  let state = initial();
  const authority = jest
    .spyOn(permission, 'authorizeRunDraft')
    .mockImplementation(
      async () =>
        ({ allowed: true, run: state, task: { _id: id }, agent: {}, project: null }) as never,
    );
  const denied = jest.spyOn(audit, 'recordRunDenial').mockResolvedValue({} as never);
  const claim = jest
    .spyOn(runs, 'claimRun')
    .mockImplementation(
      async (
        _owner,
        _id,
        _version,
        workMs = 30000,
        _now = new Date(),
        mode = null,
        _includeProject = false,
        workflow = 'draft',
      ) => {
        state = new Run({
          ...state.toObject(),
          status: 'running',
          version: 1,
          attemptId: 'test-attempt',
          workDeadline: new Date(Date.now() + workMs),
          leaseExpiresAt: new Date(Date.now() + workMs + 5000),
          executionMode: mode,
          workflow,
          context: {
            schemaVersion: 1,
            untrusted: true,
            sources: [
              {
                kind: 'task',
                id,
                updatedAt: '2026-01-01T00:00:00.000Z',
                title: 'Synthetic task',
                description: '',
                ...(workflow === 'chief-of-staff' ? { priority: 'medium', status: 'todo' } : {}),
              },
            ],
          },
        });
        return state;
      },
    );
  const complete = jest
    .spyOn(runs, 'completeRun')
    .mockImplementation((_owner, _id, _version, _attempt, result) => {
      state = new Run({ ...state.toObject(), status: 'awaiting-approval', version: 2, result });
      return Promise.resolve(state) as never;
    });
  const fail = jest
    .spyOn(runs, 'failRun')
    .mockImplementation((_owner, _id, _version, _from, _attempt, reason) => {
      if (state.version !== _version || state.status !== _from || state.attemptId !== _attempt)
        return Promise.resolve(null) as never;
      state = new Run({ ...state.toObject(), status: 'failed', version: 2, failureReason: reason });
      return Promise.resolve(state) as never;
    });
  jest.spyOn(runs, 'getOwnedRun').mockImplementation(() => Promise.resolve(state) as never);
  const modelCall = jest.fn(chat);
  const provider: AIProvider = {
    id: providerId,
    capabilities: { chat: true, structuredOutput: true, embeddings: false },
    chat: modelCall,
    structuredOutput: jest.fn(),
    embed: jest.fn(),
  };
  const resolve = jest.fn(() => provider);
  const executor = createRunExecutor({ providerForMode: resolve, ...executorOptions });
  return {
    authority,
    denied,
    claim,
    complete,
    fail,
    modelCall,
    resolve,
    executor,
    state: () => state,
    reset: () => {
      state = initial();
    },
  };
};
it('commits an audited claim and rechecks authority before a draft-only call and persistence', async () => {
  const f = fixture();
  const result = await f.executor.execute(owner, id, 'demo');
  expect(result.status).toBe('awaiting-approval');
  expect(result.result).toMatchObject({ text: 'Simulated draft', simulation: true });
  expect(f.authority).toHaveBeenCalledTimes(3);
  expect(f.claim).toHaveBeenCalledWith(
    owner,
    id,
    0,
    30000,
    expect.any(Date),
    'demo',
    false,
    'draft',
  );
  expect(f.claim.mock.invocationCallOrder[0]).toBeLessThan(f.modelCall.mock.invocationCallOrder[0]);
  expect(f.modelCall.mock.calls[0][0]).toEqual([
    expect.objectContaining({ role: 'system' }),
    {
      role: 'user',
      content: JSON.stringify({
        request: 'Synthetic private input',
        untrustedContext: f.state().context,
      }),
    },
  ]);
  expect(f.fail).not.toHaveBeenCalled();
});
it('requires explicit mode and never uses supplied capabilities/context', async () => {
  const f = fixture();
  await expect(f.executor.execute(owner, id, undefined)).rejects.toMatchObject({ status: 400 });
  expect(f.denied).toHaveBeenCalled();
  expect(f.resolve).not.toHaveBeenCalled();
  expect(f.claim).not.toHaveBeenCalled();
});
it('fails closed before model invocation when current permissions are denied', async () => {
  const f = fixture();
  f.authority.mockResolvedValue({ allowed: false, reason: 'missing-permission' });
  await expect(f.executor.execute(owner, id, 'demo')).rejects.toMatchObject({ status: 403 });
  expect(f.modelCall).not.toHaveBeenCalled();
  expect(f.claim).not.toHaveBeenCalled();
});
it('fails closed before a model call when the standalone audit write fails', async () => {
  const f = fixture();
  f.authority.mockResolvedValue({ allowed: false, reason: 'missing-permission' });
  f.denied.mockRejectedValue(new audit.AuditUnavailableError());
  await expect(f.executor.execute(owner, id, 'demo')).rejects.toThrow('Audit recording');
  expect(f.modelCall).not.toHaveBeenCalled();
});
it('fails closed before a model call when atomic claim/audit persistence fails', async () => {
  const f = fixture();
  f.claim.mockRejectedValue(new Error('DB audit failure'));
  await expect(f.executor.execute(owner, id, 'demo')).rejects.toMatchObject({ status: 503 });
  expect(f.modelCall).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
});
it.each([2, 3])(
  'rejects permissions revoked at check %s without accepting a result',
  async (check) => {
    const f = fixture();
    let calls = 0;
    f.authority.mockImplementation(async () =>
      ++calls === check
        ? { allowed: false, reason: 'missing-permission' }
        : ({ allowed: true, run: f.state(), task: { _id: id }, agent: {}, project: null } as never),
    );
    await expect(f.executor.execute(owner, id, 'demo')).rejects.toMatchObject({ status: 403 });
    expect(f.complete).not.toHaveBeenCalled();
    expect(f.fail).toHaveBeenCalledWith(
      owner,
      id,
      1,
      'running',
      'test-attempt',
      'permission-denied',
    );
    expect(f.modelCall).toHaveBeenCalledTimes(check === 2 ? 0 : 1);
  },
);
it('blocks local inference in production before resolving a provider', async () => {
  const f = fixture();
  process.env.NODE_ENV = 'production';
  await expect(f.executor.execute(owner, id, 'local')).rejects.toMatchObject({ status: 503 });
  expect(f.resolve).not.toHaveBeenCalled();
  expect(f.claim).not.toHaveBeenCalled();
});
it('repeated denied execution never changes an active attempt or kills its model call', async () => {
  let finish!: (value: Awaited<ReturnType<AIProvider['chat']>>) => void;
  const f = fixture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = f.executor.execute(owner, id, 'demo');
  while (!f.modelCall.mock.calls.length) await Promise.resolve();
  await expect(f.executor.execute(owner, id, 'demo')).rejects.toMatchObject({ status: 409 });
  expect(f.fail).not.toHaveBeenCalled();
  expect(f.state().version).toBe(1);
  finish({ value: 'Simulated draft', provider: 'demo', simulation: true, label: 'Simulation' });
  expect((await pending).status).toBe('awaiting-approval');
});
it('cancellation fences the persisted attempt before aborting local work', async () => {
  const f = fixture(
    (_messages, options) =>
      new Promise((_resolve, reject) =>
        options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), {
          once: true,
        }),
      ),
  );
  const pending = expect(f.executor.execute(owner, id, 'demo')).rejects.toMatchObject({
    status: 503,
  });
  while (!f.modelCall.mock.calls.length) await Promise.resolve();
  expect((await f.executor.cancel(owner, id)).status).toBe('failed');
  await pending;
  expect(f.complete).not.toHaveBeenCalled();
  expect(f.fail).toHaveBeenCalledWith(owner, id, 1, 'running', 'test-attempt', 'cancelled');
});
it('HTTP interruption retires the attempt and never persists later output', async () => {
  const caller = new AbortController();
  const f = fixture(
    (_messages, options) =>
      new Promise((_resolve, reject) =>
        options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), {
          once: true,
        }),
      ),
  );
  const pending = expect(
    f.executor.execute(owner, id, 'demo', caller.signal),
  ).rejects.toMatchObject({ status: 503 });
  while (!f.modelCall.mock.calls.length) await Promise.resolve();
  caller.abort();
  await pending;
  expect(f.fail).toHaveBeenCalledWith(owner, id, 1, 'running', 'test-attempt', 'interrupted');
  expect(f.complete).not.toHaveBeenCalled();
});

it('routes explicitly selected local drafts through the reused local adapter without simulation', async () => {
  process.env.NODE_ENV = 'development';
  const f = fixture(
    async () => ({
      value: 'Synthetic local draft',
      provider: 'ollama',
      simulation: false,
      label: 'Local fixture; no hosted provider',
    }),
    'ollama',
  );
  const result = await f.executor.execute(owner, id, 'local');
  expect(result.result).toMatchObject({
    provider: 'ollama',
    simulation: false,
    text: 'Synthetic local draft',
  });
  expect(result.executionMode).toBe('local');
  expect(f.claim).toHaveBeenCalledWith(
    owner,
    id,
    0,
    30000,
    expect.any(Date),
    'local',
    false,
    'draft',
  );
});

it('rejects disabled local configuration without claiming work or making network calls', async () => {
  const f = fixture();
  process.env.NODE_ENV = 'development';
  process.env.AI_PROVIDER = 'disabled';
  const network = jest.spyOn(globalThis, 'fetch');
  const executor = createRunExecutor();
  await expect(executor.execute(owner, id, 'local')).rejects.toMatchObject({ status: 503 });
  expect(f.claim).not.toHaveBeenCalled();
  expect(network).not.toHaveBeenCalled();
});

it('bounds an active draft and records expiry without accepting partial output', async () => {
  const f = fixture(
    (_messages, options) =>
      new Promise((_resolve, reject) =>
        options!.signal!.addEventListener('abort', () => reject(new Error('expired')), {
          once: true,
        }),
      ),
  );
  const provider: AIProvider = {
    id: 'demo',
    capabilities: { chat: true, structuredOutput: true, embeddings: false },
    chat: f.modelCall,
    structuredOutput: jest.fn(),
    embed: jest.fn(),
  };
  const executor = createRunExecutor({ providerForMode: () => provider, timeoutMs: 10 });
  await expect(executor.execute(owner, id, 'demo')).rejects.toMatchObject({ status: 503 });
  expect(f.complete).not.toHaveBeenCalled();
  expect(f.state().failureReason).toBe('expired');
});

it('awaits safe denial audit after a cancellation CAS miss without retiring active work', async () => {
  let finish!: (value: Awaited<ReturnType<AIProvider['chat']>>) => void;
  const f = fixture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const execution = f.executor.execute(owner, id, 'demo');
  while (!f.modelCall.mock.calls.length) await Promise.resolve();
  const signal = f.modelCall.mock.calls[0][1]!.signal!;
  f.fail.mockResolvedValueOnce(null);
  let acknowledge!: () => void;
  f.denied.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        acknowledge = () => resolve({} as never);
      }),
  );
  let settled = false;
  const cancellation = f.executor.cancel(owner, id).then(
    (value) => {
      settled = true;
      return value;
    },
    (error: unknown) => {
      settled = true;
      throw error;
    },
  );
  const rejected = expect(cancellation).rejects.toMatchObject({
    status: 409,
    message: 'Run state changed before cancellation',
  });
  while (!f.denied.mock.calls.length) await Promise.resolve();
  expect(settled).toBe(false);
  expect(f.denied).toHaveBeenCalledWith(owner, id, 'state-conflict', 'cancel');
  expect(f.fail).toHaveBeenCalledTimes(1);
  expect(f.fail).toHaveBeenCalledWith(owner, id, 1, 'running', 'test-attempt', 'cancelled');
  expect(signal.aborted).toBe(false);
  expect(f.state().status).toBe('running');
  expect(f.state().version).toBe(1);
  expect(f.complete).not.toHaveBeenCalled();
  acknowledge();
  await rejected;
  expect(signal.aborted).toBe(false);
  finish({ value: 'Simulated draft', provider: 'demo', simulation: true, label: 'Simulation' });
  expect((await execution).status).toBe('awaiting-approval');
});

it('fails a cancellation CAS miss safely when denial audit is unavailable', async () => {
  let finish!: (value: Awaited<ReturnType<AIProvider['chat']>>) => void;
  const f = fixture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const execution = f.executor.execute(owner, id, 'demo');
  while (!f.modelCall.mock.calls.length) await Promise.resolve();
  const signal = f.modelCall.mock.calls[0][1]!.signal!;
  f.fail.mockResolvedValueOnce(null);
  f.denied.mockRejectedValueOnce(new audit.AuditUnavailableError());
  await expect(f.executor.cancel(owner, id)).rejects.toBeInstanceOf(audit.AuditUnavailableError);
  expect(f.denied).toHaveBeenCalledWith(owner, id, 'state-conflict', 'cancel');
  expect(f.fail).toHaveBeenCalledTimes(1);
  expect(signal.aborted).toBe(false);
  expect(f.state().status).toBe('running');
  expect(f.state().version).toBe(1);
  expect(f.complete).not.toHaveBeenCalled();
  finish({ value: 'Simulated draft', provider: 'demo', simulation: true, label: 'Simulation' });
  expect((await execution).status).toBe('awaiting-approval');
});

it('records timer-driven expiry even when the wall clock remains before the work deadline', async () => {
  const beforeDeadline = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(beforeDeadline);
  const f = fixture(
    (_messages, options) =>
      new Promise((_resolve, reject) =>
        options!.signal!.addEventListener('abort', () => reject(new Error('expired')), {
          once: true,
        }),
      ),
  );
  const provider: AIProvider = {
    id: 'demo',
    capabilities: { chat: true, structuredOutput: true, embeddings: false },
    chat: f.modelCall,
    structuredOutput: jest.fn(),
    embed: jest.fn(),
  };
  const executor = createRunExecutor({ providerForMode: () => provider, timeoutMs: 10 });
  await expect(executor.execute(owner, id, 'demo')).rejects.toMatchObject({ status: 503 });
  expect(Date.now()).toBeLessThan(f.state().workDeadline!.getTime());
  expect(f.modelCall).toHaveBeenCalledTimes(1);
  expect(f.modelCall.mock.calls[0][1]!.signal!.aborted).toBe(true);
  expect(f.complete).not.toHaveBeenCalled();
  expect(f.state().failureReason).toBe('expired');
});
it.each([null, 'automatic', {}, [], 0, true])(
  'audits invalid workflow %s before claims or providers',
  async (workflow) => {
    const f = fixture();
    await expect(
      f.executor.execute(owner, id, 'demo', undefined, false, workflow),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.denied).toHaveBeenCalledWith(owner, id, 'invalid-workflow', 'execute');
    expect(f.claim).not.toHaveBeenCalled();
    expect(f.modelCall).not.toHaveBeenCalled();
  },
);
it('requires structured capability before claiming Chief of Staff work', async () => {
  const f = fixture();
  const provider: AIProvider = {
    id: 'demo',
    capabilities: { chat: true, structuredOutput: false, embeddings: false },
    chat: f.modelCall,
    structuredOutput: jest.fn(),
    embed: jest.fn(),
  };
  f.resolve.mockReturnValue(provider);
  await expect(
    f.executor.execute(owner, id, 'demo', undefined, false, 'chief-of-staff'),
  ).rejects.toMatchObject({ status: 503 });
  expect(f.claim).not.toHaveBeenCalled();
  expect(provider.chat).not.toHaveBeenCalled();
  expect(provider.structuredOutput).not.toHaveBeenCalled();
});
it('stores a separately reviewable Chief of Staff simulation proposal without chat/tool/task writes', async () => {
  const f = fixture();
  const structured = jest.fn().mockResolvedValue({
    value: { summary: 'Canned', simulated: true },
    provider: 'demo',
    simulation: true,
    label: 'Simulation: no model',
  });
  const provider: AIProvider = {
    id: 'demo',
    capabilities: { chat: true, structuredOutput: true, embeddings: false },
    chat: f.modelCall,
    structuredOutput: structured,
    embed: jest.fn(),
  };
  f.resolve.mockReturnValue(provider);
  const result = await f.executor.execute(owner, id, 'demo', undefined, false, 'chief-of-staff');
  expect(result.status).toBe('awaiting-approval');
  expect(result.workflow).toBe('chief-of-staff');
  expect(result.result).toMatchObject({
    proposal: { taskId: id, agentId: null, priority: 'medium' },
    simulation: true,
    provider: 'demo',
  });
  expect(result.result).toMatchObject({
    text: expect.stringContaining('no task changes are applied'),
  });
  expect(structured).toHaveBeenCalledTimes(1);
  expect(f.modelCall).not.toHaveBeenCalled();
  expect(f.complete).toHaveBeenCalledTimes(1);
  expect(f.claim.mock.calls[0][7]).toBe('chief-of-staff');
});

describe('hosted free-tier mode (KAN-83)', () => {
  const hostedChat: AIProvider['chat'] = async () => ({
    value: 'Hosted draft',
    provider: 'gemini',
    simulation: false,
    label: 'Hosted model draft (Google Gemini API).',
  });
  const ownKey = 'test-provider-key-0123456789abcdef';

  it('runs a hosted draft through the same audited claim and stores no key', async () => {
    const f = fixture(hostedChat, 'gemini');
    const result = await f.executor.execute(owner, id, 'hosted');
    expect(result.status).toBe('awaiting-approval');
    expect(result.result).toMatchObject({
      text: 'Hosted draft',
      provider: 'gemini',
      simulation: false,
    });
    expect(f.resolve).toHaveBeenCalledWith('hosted');
    expect(f.claim.mock.calls[0][5]).toBe('hosted');
  });

  it('builds a one-off provider from a visitor key and never persists or audits it', async () => {
    const f = fixture(hostedChat, 'gemini');
    const result = await f.executor.execute(
      owner,
      id,
      'hosted',
      undefined,
      false,
      'draft',
      undefined,
      { providerKey: ownKey },
    );
    expect(result.status).toBe('awaiting-approval');
    expect(f.resolve).toHaveBeenCalledWith('hosted', ownKey);
    const persisted = JSON.stringify([
      f.claim.mock.calls,
      f.complete.mock.calls,
      f.denied.mock.calls,
      f.state().toObject(),
    ]);
    expect(persisted).not.toContain(ownKey);
  });

  it('rejects a key outside hosted mode or in an unrecognized format before any claim', async () => {
    const f = fixture(hostedChat, 'gemini');
    await expect(
      f.executor.execute(owner, id, 'demo', undefined, false, 'draft', undefined, {
        providerKey: ownKey,
      }),
    ).rejects.toMatchObject({ status: 400, message: 'A provider key is used only in hosted mode' });
    await expect(
      f.executor.execute(owner, id, 'hosted', undefined, false, 'draft', undefined, {
        providerKey: 'bad key with spaces',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.claim).not.toHaveBeenCalled();
    expect(f.resolve).not.toHaveBeenCalled();
    expect(JSON.stringify(f.denied.mock.calls)).not.toContain(ownKey);
  });

  it('rejects hosted output that claims another provider', async () => {
    const f = fixture(
      async () => ({ value: 'x', provider: 'ollama', simulation: false, label: 'x' }),
      'gemini',
    );
    await expect(f.executor.execute(owner, id, 'hosted')).rejects.toMatchObject({ status: 503 });
    expect(f.complete).not.toHaveBeenCalled();
  });

  it('caps site-key hosted runs per owner per hour but not runs on a visitor key', async () => {
    let clock = 1_000_000;
    const f = fixture(hostedChat, 'gemini', { now: () => clock });
    for (let run = 0; run < 10; run += 1) {
      f.reset();
      await expect(f.executor.execute(owner, id, 'hosted')).resolves.toMatchObject({
        status: 'awaiting-approval',
      });
    }
    f.reset();
    await expect(f.executor.execute(owner, id, 'hosted')).rejects.toMatchObject({ status: 429 });
    f.reset();
    await expect(
      f.executor.execute(owner, id, 'hosted', undefined, false, 'draft', undefined, {
        providerKey: ownKey,
      }),
    ).resolves.toMatchObject({ status: 'awaiting-approval' });
    clock += 60 * 60 * 1000 + 1;
    f.reset();
    await expect(f.executor.execute(owner, id, 'hosted')).resolves.toMatchObject({
      status: 'awaiting-approval',
    });
  });

  it('gives hosted quota and key rejections a specific message after failing the run', async () => {
    const limited = fixture(async () => {
      throw new AIProviderError('RATE_LIMITED');
    }, 'gemini');
    await expect(limited.executor.execute(owner, id, 'hosted')).rejects.toMatchObject({
      status: 429,
      message: expect.stringMatching(/free-tier limit/),
    });
    expect(limited.fail).toHaveBeenCalled();
    const rejected = fixture(async () => {
      throw new AIProviderError('KEY_REJECTED');
    }, 'gemini');
    await expect(
      rejected.executor.execute(owner, id, 'hosted', undefined, false, 'draft', undefined, {
        providerKey: ownKey,
      }),
    ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/Check the key/) });
    expect(rejected.fail).toHaveBeenCalled();
  });

  it('runs on the chosen bring-your-own-key provider without the site quota or storing the key', async () => {
    const chosen = { provider: 'anthropic' as const, apiKey: ownKey, model: 'claude-haiku-5-5' };
    const claude: AIProvider['chat'] = async () => ({
      value: 'Claude draft',
      provider: 'anthropic',
      simulation: false,
      label: 'Hosted model draft (Anthropic Claude).',
    });
    const f = fixture(claude, 'anthropic');
    const result = await f.executor.execute(
      owner,
      id,
      'hosted',
      undefined,
      false,
      'draft',
      undefined,
      {
        ownProvider: chosen,
      },
    );
    expect(result.result).toMatchObject({ text: 'Claude draft', provider: 'anthropic' });
    expect(f.resolve).toHaveBeenCalledWith('hosted', ownKey);
    expect(
      JSON.stringify([f.claim.mock.calls, f.complete.mock.calls, f.state().toObject()]),
    ).not.toContain(ownKey);
  });

  it('rejects chosen-provider settings that are malformed or outside hosted mode', async () => {
    const f = fixture(hostedChat, 'gemini');
    for (const [mode, ownProvider] of [
      ['demo', { provider: 'openai', apiKey: ownKey, model: 'gpt-a' }],
      ['hosted', { provider: 'deepseek', apiKey: ownKey, model: 'x' }],
      ['hosted', { provider: 'openai', apiKey: 'bad key', model: 'gpt-a' }],
      ['hosted', { provider: 'openai', apiKey: ownKey, model: '../x' }],
    ] as const) {
      await expect(
        f.executor.execute(owner, id, mode, undefined, false, 'draft', undefined, {
          ownProvider: ownProvider as never,
        }),
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(f.claim).not.toHaveBeenCalled();
  });

  it('explains a rejected key or rate limit from the chosen provider', async () => {
    const chosen = { provider: 'openai' as const, apiKey: ownKey, model: 'gpt-a' };
    const limited = fixture(async () => {
      throw new AIProviderError('RATE_LIMITED');
    }, 'openai');
    await expect(
      limited.executor.execute(owner, id, 'hosted', undefined, false, 'draft', undefined, {
        ownProvider: chosen,
      }),
    ).rejects.toMatchObject({ status: 429, message: expect.stringMatching(/Your AI provider/) });
    const rejected = fixture(async () => {
      throw new AIProviderError('KEY_REJECTED');
    }, 'openai');
    await expect(
      rejected.executor.execute(owner, id, 'hosted', undefined, false, 'draft', undefined, {
        ownProvider: chosen,
      }),
    ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/key and model/) });
  });

  it('explains a missing model, an account without credit, and a cut-off answer', async () => {
    const chosen = { provider: 'openai' as const, apiKey: ownKey, model: 'gpt-a' };
    for (const [code, pattern] of [
      ['MODEL_UNAVAILABLE', /Pick another model/],
      ['NO_CREDIT', /no credit or billing/],
      ['CUT_OFF', /stopped before its answer was finished/],
    ] as const) {
      const f = fixture(async () => {
        throw new AIProviderError(code);
      }, 'openai');
      await expect(
        f.executor.execute(owner, id, 'hosted', undefined, false, 'draft', undefined, {
          ownProvider: chosen,
        }),
      ).rejects.toMatchObject({ message: expect.stringMatching(pattern) });
      expect(f.fail).toHaveBeenCalled();
    }
  });

  it('refuses, and audits, a chosen provider the request could not resolve', async () => {
    const f = fixture(hostedChat, 'gemini');
    await expect(
      f.executor.execute(owner, id, 'hosted', undefined, false, 'draft', undefined, {
        ownProviderError: 'Add a ChatGPT key in Settings first',
      }),
    ).rejects.toMatchObject({ status: 400, message: 'Add a ChatGPT key in Settings first' });
    expect(f.claim).not.toHaveBeenCalled();
    expect(audit.recordRunDenial).toHaveBeenCalledWith(owner, id, 'invalid-mode', 'execute');
  });

  it('keeps grounded knowledge answers local-only', async () => {
    const f = fixture(hostedChat, 'gemini');
    await expect(
      f.executor.execute(owner, id, 'hosted', undefined, false, 'knowledge'),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.claim).not.toHaveBeenCalled();
  });
});

describe('browser mode: a local model on the visitor’s own computer (KAN-86)', () => {
  it('relays the model call to the browser and records a labelled local draft for review', async () => {
    const f = fixture();
    const relay = createBrowserRelay();
    const executor = createRunExecutor({ relay, browserTimeoutMs: 5000 });
    const running = executor.execute(owner, id, 'browser');
    let prompt = relay.take(browserRelayKey(owner, id));
    for (let tries = 0; !prompt && tries < 50; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      prompt = relay.take(browserRelayKey(owner, id));
    }
    expect(prompt).toMatchObject({ kind: 'chat' });
    // The prompt carries the same review-only instructions and untrusted context as other modes.
    expect(prompt!.messages[0].content).toMatch(/human review only/);
    relay.submit(browserRelayKey(owner, id), { attemptId: prompt!.attemptId, text: 'Local draft' });
    const result = await running;
    expect(result.status).toBe('awaiting-approval');
    expect(result.result).toMatchObject({
      text: 'Local draft',
      provider: 'browser-ollama',
      simulation: false,
      label: expect.stringMatching(/Ollama on your computer/),
    });
    expect(f.claim.mock.calls[0][5]).toBe('browser');
    // The longer browser deadline is used for the claim.
    expect(f.claim.mock.calls[0][3]).toBe(5000);
  });

  it('fails the run with a clear message when the browser cannot reach Ollama', async () => {
    const f = fixture();
    const relay = createBrowserRelay();
    const executor = createRunExecutor({ relay, browserTimeoutMs: 5000 });
    const running = executor.execute(owner, id, 'browser');
    let prompt = relay.take(browserRelayKey(owner, id));
    for (let tries = 0; !prompt && tries < 50; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      prompt = relay.take(browserRelayKey(owner, id));
    }
    relay.submit(browserRelayKey(owner, id), {
      attemptId: prompt!.attemptId,
      error: 'unavailable',
    });
    await expect(running).rejects.toMatchObject({
      status: 503,
      message: expect.stringMatching(/could not reach Ollama/),
    });
    expect(f.fail).toHaveBeenCalled();
  });

  it('caps how many local drafts the whole site holds open at once', async () => {
    fixture();
    const relay = createBrowserRelay();
    const executor = createRunExecutor({ relay, browserTimeoutMs: 5000, browserRunsMax: 1 });
    const controller = new AbortController();
    const started = executor.execute(owner, id, 'browser', controller.signal).catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await expect(executor.execute(agent, id, 'browser')).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/Too many local drafts/),
    });
    controller.abort();
    await started;
    expect(relay.size()).toBe(0);
  });

  it('leaves nothing waiting after a run times out', async () => {
    fixture();
    const relay = createBrowserRelay();
    const executor = createRunExecutor({ relay, browserTimeoutMs: 30 });
    await expect(executor.execute(owner, id, 'browser')).rejects.toMatchObject({
      message: expect.stringMatching(/took too long/),
    });
    expect(relay.size()).toBe(0);
  });

  it('keeps grounded knowledge answers off browser mode', async () => {
    const f = fixture();
    const executor = createRunExecutor({ relay: createBrowserRelay() });
    await expect(
      executor.execute(owner, id, 'browser', undefined, false, 'knowledge'),
    ).rejects.toMatchObject({
      status: 400,
    });
    expect(f.claim).not.toHaveBeenCalled();
  });
});
