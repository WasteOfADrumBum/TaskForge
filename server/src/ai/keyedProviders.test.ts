import { AIProviderError } from './errors';
import {
  createKeyedAdapter,
  isProviderKeyShape,
  listProviderModels,
  parseJsonReply,
} from './keyedProviders';

const key = 'test-provider-key-0123456789abcdef';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const signal = new AbortController().signal;
const messages = [
  { role: 'system' as const, content: 'Be brief.' },
  { role: 'user' as const, content: 'Hello' },
];

describe('keyed providers', () => {
  it('calls OpenAI-compatible chat completions with a bearer key and never follows redirects', async () => {
    for (const [provider, origin, tokens] of [
      ['openai', 'https://api.openai.com/v1', 'max_completion_tokens'],
      ['xai', 'https://api.x.ai/v1', 'max_tokens'],
      ['meta', 'https://api.meta.ai/v1', 'max_tokens'],
    ] as const) {
      const fetchFn = jest
        .fn()
        .mockResolvedValue(
          json({ choices: [{ finish_reason: 'stop', message: { content: 'Hi' } }] }),
        );
      const adapter = createKeyedAdapter(
        { provider, apiKey: key, model: 'm-1' },
        { fetch: fetchFn },
      );
      await expect(adapter.chat(messages, { signal })).resolves.toBe('Hi');
      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe(origin + '/chat/completions');
      expect(init.redirect).toBe('error');
      expect(init.headers.authorization).toBe('Bearer ' + key);
      const body = JSON.parse(init.body);
      expect(body).toMatchObject({ model: 'm-1', [tokens]: 4096 });
      expect(body.messages).toEqual(messages);
      expect(adapter.id).toBe(provider);
    }
  });

  it('calls Anthropic Messages with x-api-key and a separate system prompt', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValue(
        json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"a":1}' }] }),
      );
    const adapter = createKeyedAdapter(
      { provider: 'anthropic', apiKey: key, model: 'claude-haiku-5-5' },
      { fetch: fetchFn },
    );
    await expect(
      adapter.structuredOutput(messages, { signal }, { type: 'object' }),
    ).resolves.toEqual({
      a: 1,
    });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe(key);
    expect(init.headers['anthropic-version']).toBe('2023-06-01');
    const body = JSON.parse(init.body);
    expect(body.system).toMatch(/JSON Schema/);
    expect(body.system).toMatch(/Be brief/);
    expect(body.messages).toEqual([{ role: 'user', content: 'Hello' }]);
  });

  it('maps rejected keys and rate limits, and rejects cut-off or empty answers', async () => {
    const make = (response: Response) =>
      createKeyedAdapter(
        { provider: 'openai', apiKey: key, model: 'gpt-x' },
        { fetch: jest.fn().mockResolvedValue(response) },
      );
    await expect(make(json({}, 401)).chat(messages, { signal })).rejects.toMatchObject({
      code: 'KEY_REJECTED',
    });
    await expect(make(json({}, 429)).chat(messages, { signal })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    await expect(
      make(json({ choices: [{ finish_reason: 'length', message: { content: 'cut' } }] })).chat(
        messages,
        { signal },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it('refuses malformed keys and models before any request', () => {
    expect(isProviderKeyShape('short')).toBe(false);
    expect(isProviderKeyShape('sk-ant-api03-' + 'a'.repeat(40))).toBe(true);
    expect(() =>
      createKeyedAdapter({ provider: 'openai', apiKey: 'bad key!', model: 'gpt-x' }),
    ).toThrow(AIProviderError);
    expect(() => createKeyedAdapter({ provider: 'openai', apiKey: key, model: '../etc' })).toThrow(
      AIProviderError,
    );
  });

  it('parses a JSON reply, with or without code fences', () => {
    expect(parseJsonReply('```json\n{"x":2}\n```')).toEqual({ x: 2 });
    expect(() => parseJsonReply('not json')).toThrow(AIProviderError);
  });

  it('lists only chat models a key can use, for each provider', async () => {
    const openai = jest.fn().mockResolvedValue(
      json({
        data: [{ id: 'gpt-b' }, { id: 'gpt-a' }, { id: 'text-embedding-3' }, { id: 'dall-e-3' }],
      }),
    );
    await expect(listProviderModels('openai', key, { fetch: openai })).resolves.toEqual([
      'gpt-a',
      'gpt-b',
    ]);
    expect(openai.mock.calls[0][0]).toBe('https://api.openai.com/v1/models');

    const gemini = jest.fn().mockResolvedValue(
      json({
        models: [
          { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        ],
      }),
    );
    await expect(listProviderModels('gemini', key, { fetch: gemini })).resolves.toEqual([
      'gemini-3-flash',
    ]);
    expect(gemini.mock.calls[0][1].headers['x-goog-api-key']).toBe(key);
    expect(gemini.mock.calls[0][0]).not.toContain(key);

    const anthropic = jest.fn().mockResolvedValue(json({ data: [{ id: 'claude-haiku-5-5' }] }));
    await expect(listProviderModels('anthropic', key, { fetch: anthropic })).resolves.toEqual([
      'claude-haiku-5-5',
    ]);
    const rejected = jest.fn().mockResolvedValue(json({}, 401));
    await expect(listProviderModels('xai', key, { fetch: rejected })).rejects.toMatchObject({
      code: 'KEY_REJECTED',
    });
  });
});
