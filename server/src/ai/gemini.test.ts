import { AIProviderError } from './errors';
import {
  GEMINI_DEFAULT_MODEL,
  createGeminiAdapter,
  isGeminiKeyShape,
  readGeminiModel,
  readSiteGeminiConfiguration,
  toGeminiSchema,
} from './gemini';
import { createAIProvider, getHostedStatus, resolveHostedProvider } from './provider';

const apiKey = 'test-provider-key-0123456789abcdef';
const signal = new AbortController().signal;
const reply = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
const answer = (text: string, extra: Record<string, unknown> = {}) =>
  reply({
    candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text }] }, ...extra }],
  });

describe('Gemini adapter', () => {
  it('sends the key only in its header, never in the URL, and refuses redirects', async () => {
    const fetch = jest.fn(async () => answer('Hello draft'));
    const adapter = createGeminiAdapter({ apiKey, model: 'gemini-2.5-flash-lite' }, { fetch });
    await expect(
      adapter.chat(
        [
          { role: 'system', content: 'Rules' },
          { role: 'user', content: 'Draft' },
        ],
        { signal },
      ),
    ).resolves.toBe('Hello draft');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent',
    );
    expect(url).not.toContain(apiKey);
    expect(init.redirect).toBe('error');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(apiKey);
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Rules' }] });
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'Draft' }] }]);
    expect(body.generationConfig.temperature).toBe(0);
  });

  it('asks for JSON with a supported schema subset and parses the answer', async () => {
    const fetch = jest.fn(async () => answer('{"summary":"ok"}'));
    const adapter = createGeminiAdapter({ apiKey, model: 'gemini-2.5-flash' }, { fetch });
    const schema = {
      type: 'object',
      additionalProperties: false,
      required: ['summary'],
      properties: { summary: { type: 'string', minLength: 1, maxLength: 10, pattern: '.*' } },
    };
    await expect(
      adapter.structuredOutput([{ role: 'user', content: 'x' }], { signal }, schema),
    ).resolves.toEqual({ summary: 'ok' });
    const body = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['summary'],
      properties: { summary: { type: 'string' } },
    });
  });

  it('ignores thought parts and rejects empty, truncated or failed answers', async () => {
    const thoughtful = reply({
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ text: 'thinking', thought: true }, { text: 'Final' }] },
        },
      ],
    });
    const adapter = (response: Response) =>
      createGeminiAdapter({ apiKey, model: 'gemini-2.5-flash' }, { fetch: async () => response });
    await expect(
      adapter(thoughtful).chat([{ role: 'user', content: 'x' }], { signal }),
    ).resolves.toBe('Final');
    for (const [response, code] of [
      [answer('cut', { finishReason: 'MAX_TOKENS' }), 'CUT_OFF'],
      [answer('   '), 'INVALID_OUTPUT'],
      [reply({ candidates: [] }), 'INVALID_OUTPUT'],
      [reply({ error: { message: 'quota' } }, { status: 429 }), 'RATE_LIMITED'],
      [reply({ error: { message: 'bad key' } }, { status: 400 }), 'KEY_REJECTED'],
      [reply({ error: { message: 'denied' } }, { status: 403 }), 'KEY_REJECTED'],
      [reply({ error: { message: 'down' } }, { status: 503 }), 'UNAVAILABLE'],
      [
        reply({ error: { message: 'models/x is not found' } }, { status: 404 }),
        'MODEL_UNAVAILABLE',
      ],
    ] as const) {
      await expect(
        adapter(response).chat([{ role: 'user', content: 'x' }], { signal }),
      ).rejects.toMatchObject({
        code,
      });
    }
  });

  it('turns a network error into a generic error that cannot echo request details', async () => {
    const adapter = createGeminiAdapter(
      { apiKey, model: 'gemini-2.5-flash' },
      {
        fetch: async () => {
          throw new Error('failed with ' + apiKey);
        },
      },
    );
    const error = await adapter.chat([{ role: 'user', content: 'x' }], { signal }).catch((e) => e);
    expect(error).toBeInstanceOf(AIProviderError);
    expect(error.code).toBe('UNAVAILABLE');
    expect(String(error.message)).not.toContain(apiKey);
  });

  it('labels results as hosted, not simulated, through the shared provider guard', async () => {
    const provider = createAIProvider(
      createGeminiAdapter(
        { apiKey, model: 'gemini-2.5-flash' },
        { fetch: async () => answer('Draft') },
      ),
    );
    await expect(provider.chat([{ role: 'user', content: 'x' }])).resolves.toMatchObject({
      value: 'Draft',
      provider: 'gemini',
      simulation: false,
    });
  });
});

describe('Gemini configuration', () => {
  it('accepts only header-safe keys and Gemini model ids', () => {
    expect(isGeminiKeyShape(apiKey)).toBe(true);
    for (const bad of [
      'short',
      'has space ' + apiKey,
      apiKey + '\n',
      42,
      undefined,
      'x'.repeat(201),
    ])
      expect(isGeminiKeyShape(bad)).toBe(false);
    expect(readGeminiModel(undefined)).toBe(GEMINI_DEFAULT_MODEL);
    expect(readGeminiModel('gemini-3.1-flash-lite')).toBe('gemini-3.1-flash-lite');
    for (const bad of ['gpt-4', 'gemini-../x', 'gemini-a b', 'gemini-A'])
      expect(() => readGeminiModel(bad)).toThrow(AIProviderError);
  });

  it('reads the site key from the environment and reports status without echoing it', () => {
    expect(readSiteGeminiConfiguration({})).toBeNull();
    expect(readSiteGeminiConfiguration({ GEMINI_API_KEY: apiKey })).toEqual({
      apiKey,
      model: GEMINI_DEFAULT_MODEL,
    });
    expect(() => readSiteGeminiConfiguration({ GEMINI_API_KEY: 'bad key' })).toThrow(
      AIProviderError,
    );
    const configured = getHostedStatus({ GEMINI_API_KEY: apiKey } as NodeJS.ProcessEnv);
    expect(configured).toMatchObject({
      siteKey: true,
      reason: 'configured',
      ownKeySupported: true,
    });
    expect(JSON.stringify(configured)).not.toContain(apiKey);
    expect(getHostedStatus({} as NodeJS.ProcessEnv)).toMatchObject({
      siteKey: false,
      reason: 'no_site_key',
    });
    expect(getHostedStatus({ GEMINI_API_KEY: 'bad key' } as NodeJS.ProcessEnv)).toMatchObject({
      siteKey: false,
      reason: 'invalid_configuration',
    });
  });

  it('builds a hosted provider from a visitor key, and is disabled without any key', () => {
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      expect(resolveHostedProvider(apiKey).id).toBe('gemini');
      expect(() => resolveHostedProvider('bad key')).toThrow(AIProviderError);
      expect(() => resolveHostedProvider()).toThrow(expect.objectContaining({ code: 'DISABLED' }));
    } finally {
      if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
    }
  });

  it('turns nullable types and enums into anyOf with a null branch', () => {
    expect(
      toGeminiSchema({ type: ['string', 'null'], enum: ['a', 'b', null], minLength: 1 }),
    ).toEqual({
      anyOf: [{ type: 'string', enum: ['a', 'b'] }, { type: 'null' }],
    });
    expect(toGeminiSchema({ type: ['string', 'null'] })).toEqual({
      anyOf: [{ type: 'string' }, { type: 'null' }],
    });
  });

  it('strips unsupported schema keywords recursively', () => {
    expect(
      toGeminiSchema({
        type: 'array',
        minItems: 1,
        items: { type: 'string', enum: ['a'], maxLength: 3, format: 'x' },
      }),
    ).toEqual({
      type: 'array',
      minItems: 1,
      items: { type: 'string', enum: ['a'] },
    });
  });
});
