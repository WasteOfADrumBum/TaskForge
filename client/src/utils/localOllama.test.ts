import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_OLLAMA_URL,
  LocalModelError,
  isLocalModelName,
  listLocalModels,
  localProblemMessage,
  normalizeOllamaUrl,
  readOllamaUrl,
  runLocalModel,
  saveOllamaUrl,
} from './localOllama';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('local Ollama (KAN-86)', () => {
  it('accepts only this computer’s address and remembers a changed one', () => {
    expect(normalizeOllamaUrl('http://localhost:11434/')).toBe('http://localhost:11434');
    expect(normalizeOllamaUrl('http://[::1]:8080')).toBe('http://[::1]:8080');
    for (const bad of [
      'http://192.168.1.5:11434',
      'https://127.0.0.1',
      'http://127.0.0.1.evil.com',
      'ftp://localhost',
    ])
      expect(normalizeOllamaUrl(bad)).toBeNull();
    expect(readOllamaUrl()).toBe(DEFAULT_OLLAMA_URL);
    expect(saveOllamaUrl('http://localhost:9999')).toBe(true);
    expect(readOllamaUrl()).toBe('http://localhost:9999');
    expect(saveOllamaUrl('http://10.0.0.2:11434')).toBe(false);
    localStorage.setItem('taskforge.ollamaUrl', 'http://evil.example');
    expect(readOllamaUrl()).toBe(DEFAULT_OLLAMA_URL);
  });

  it('lists local chat models, leaving out cloud and embedding models', async () => {
    const fetch = vi.fn(async () =>
      json({
        models: [
          { name: 'llama3.2:latest' },
          { name: 'gpt-oss:120b-cloud' },
          { name: 'nomic-embed-text:latest' },
          { name: 'gemma3:4b' },
          // A cloud model renamed with "ollama cp" still reports where it runs.
          {
            name: 'mymodel:latest',
            remote_host: 'https://ollama.com:443',
            remote_model: 'gpt-oss:120b',
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(listLocalModels(DEFAULT_OLLAMA_URL)).resolves.toEqual([
      'gemma3:4b',
      'llama3.2:latest',
    ]);
    expect(fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:11434/api/tags',
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    );
    expect(isLocalModelName('kimi-k2:1t-cloud')).toBe(false);
  });

  it('tells a stopped Ollama from one that blocks this site, and one with no models', async () => {
    // The real request fails; a no-cors probe succeeds, so Ollama is up but refusing this site.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.mode === 'no-cors') return new Response(null, { status: 200 });
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(listLocalModels(DEFAULT_OLLAMA_URL)).rejects.toMatchObject({
      problem: 'origin-blocked',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(listLocalModels(DEFAULT_OLLAMA_URL)).rejects.toMatchObject({
      problem: 'not-running',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ models: [] })),
    );
    await expect(listLocalModels(DEFAULT_OLLAMA_URL)).rejects.toMatchObject({
      problem: 'no-models',
    });
    expect(localProblemMessage('origin-blocked', 'https://task.onesmall.company')).toMatch(
      /OLLAMA_ORIGINS to https:\/\/task\.onesmall\.company/,
    );
  });

  it('runs a chat prompt, and a structured one with the schema as the format', async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string) as { format?: unknown };
      return json({ message: { content: body.format ? '{"summary":"ok"}' : 'Local draft' } });
    });
    vi.stubGlobal('fetch', fetch);
    const messages = [{ role: 'user' as const, content: 'Draft it' }];
    await expect(
      runLocalModel(DEFAULT_OLLAMA_URL, 'llama3.2', { attemptId: 'a', kind: 'chat', messages }),
    ).resolves.toEqual({ text: 'Local draft' });
    const schema = { type: 'object' };
    await expect(
      runLocalModel(DEFAULT_OLLAMA_URL, 'llama3.2', {
        attemptId: 'b',
        kind: 'structured',
        messages,
        schema,
      }),
    ).resolves.toEqual({ value: { summary: 'ok' } });
    const sent = JSON.parse((fetch.mock.calls[1][1] as RequestInit).body as string);
    expect(sent).toMatchObject({ model: 'llama3.2', stream: false, format: schema });
    // The context window fits the prompt, so Ollama does not drop TaskForge's instructions.
    expect(sent.options).toMatchObject({ temperature: 0, num_ctx: 8192 });
    const big = [{ role: 'user' as const, content: 'x'.repeat(30000) }];
    await runLocalModel(DEFAULT_OLLAMA_URL, 'llama3.2', {
      attemptId: 'c',
      kind: 'chat',
      messages: big,
    });
    expect(JSON.parse((fetch.mock.calls[2][1] as RequestInit).body as string).options.num_ctx).toBe(
      16384,
    );
    await expect(
      runLocalModel(DEFAULT_OLLAMA_URL, 'llama3.2', {
        attemptId: 'd',
        kind: 'chat',
        messages: [{ role: 'user', content: 'x'.repeat(90000) }],
      }),
    ).rejects.toMatchObject({ problem: 'too-long' });
  });

  it('reports a missing model or an unusable answer', async () => {
    const prompt = {
      attemptId: 'a',
      kind: 'structured' as const,
      messages: [{ role: 'user' as const, content: 'x' }],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'model not found' }, 404)),
    );
    await expect(runLocalModel(DEFAULT_OLLAMA_URL, 'llama3.2', prompt)).rejects.toBeInstanceOf(
      LocalModelError,
    );
    await expect(runLocalModel(DEFAULT_OLLAMA_URL, 'llama3.2', prompt)).rejects.toMatchObject({
      problem: 'model-missing',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ message: { content: 'not json' } })),
    );
    await expect(runLocalModel(DEFAULT_OLLAMA_URL, 'llama3.2', prompt)).rejects.toMatchObject({
      problem: 'bad-reply',
    });
    await expect(runLocalModel(DEFAULT_OLLAMA_URL, 'qwen:cloud', prompt)).rejects.toMatchObject({
      problem: 'model-missing',
    });
  });
});
