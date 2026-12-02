import { createAIProvider } from './provider';
import {
  BROWSER_PROVIDER_ID,
  BROWSER_TEXT_MAX_BYTES,
  BROWSER_VALUE_MAX_BYTES,
  browserRelayKey,
  createBrowserRelay,
  readBrowserSubmission,
} from './browserRelay';

const messages = [
  { role: 'system' as const, content: 'Draft for review.' },
  { role: 'user' as const, content: '{"request":"x"}' },
];
const key = browserRelayKey('OwnerA', 'RunB');
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('browser relay (KAN-86)', () => {
  it('hands a waiting chat call to the browser and resolves it with the answer', async () => {
    const relay = createBrowserRelay();
    const provider = createAIProvider(relay.adapterFor(key));
    expect(relay.take(key)).toBeNull();
    const pending = provider.chat(messages, { timeoutMs: 5000 });
    await flush();
    const prompt = relay.take(key)!;
    expect(prompt).toMatchObject({ kind: 'chat', messages });
    expect(relay.submit(key, { attemptId: prompt.attemptId, text: 'Local draft' })).toBe(true);
    await expect(pending).resolves.toMatchObject({
      value: 'Local draft',
      provider: BROWSER_PROVIDER_ID,
      simulation: false,
    });
    expect(relay.size()).toBe(0);
  });

  it('passes the schema for structured output and still validates the answer', async () => {
    const relay = createBrowserRelay();
    const provider = createAIProvider(relay.adapterFor(key));
    const schema = {
      jsonSchema: { type: 'object' },
      validate: (value: unknown): value is { summary: string } =>
        typeof (value as { summary?: unknown }).summary === 'string',
    };
    const good = provider.structuredOutput(messages, schema, { timeoutMs: 5000 });
    await flush();
    const first = relay.take(key)!;
    expect(first).toMatchObject({ kind: 'structured', schema: { type: 'object' } });
    relay.submit(key, { attemptId: first.attemptId, value: { summary: 'ok' } });
    await expect(good).resolves.toMatchObject({ value: { summary: 'ok' } });

    const bad = provider.structuredOutput(messages, schema, { timeoutMs: 5000 });
    await flush();
    relay.submit(key, { attemptId: relay.take(key)!.attemptId, value: { other: 1 } });
    await expect(bad).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it('refuses a stale, foreign or mismatched answer, and a reported failure fails the call', async () => {
    const relay = createBrowserRelay();
    const provider = createAIProvider(relay.adapterFor(key));
    const pending = provider.chat(messages, { timeoutMs: 5000 });
    await flush();
    const prompt = relay.take(key)!;
    const other = browserRelayKey('OwnerC', 'RunB');
    expect(relay.take(other)).toBeNull();
    expect(relay.submit(other, { attemptId: prompt.attemptId, text: 'x' })).toBe(false);
    expect(
      relay.submit(key, { attemptId: '00000000-0000-4000-8000-000000000000', text: 'x' }),
    ).toBe(false);
    expect(relay.submit(key, { attemptId: prompt.attemptId, error: 'unavailable' })).toBe(true);
    await expect(pending).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(relay.submit(key, { attemptId: prompt.attemptId, text: 'late' })).toBe(false);

    const wrongKind = provider.chat(messages, { timeoutMs: 5000 });
    await flush();
    relay.submit(key, { attemptId: relay.take(key)!.attemptId, value: { x: 1 } });
    await expect(wrongKind).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it('drops the waiting call when the run times out or is cancelled', async () => {
    const relay = createBrowserRelay();
    const provider = createAIProvider(relay.adapterFor(key));
    await expect(provider.chat(messages, { timeoutMs: 20 })).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    await flush();
    expect(relay.take(key)).toBeNull();
    const controller = new AbortController();
    const cancelled = provider.chat(messages, { signal: controller.signal, timeoutMs: 5000 });
    await flush();
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ code: 'CANCELLED' });
    await flush();
    expect(relay.size()).toBe(0);
  });

  it('reads only a bounded, well-formed submission', () => {
    const attemptId = '0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(readBrowserSubmission({ attemptId, text: 'ok' })).toEqual({ attemptId, text: 'ok' });
    expect(readBrowserSubmission({ attemptId, value: { a: 1 } })).toEqual({
      attemptId,
      value: { a: 1 },
    });
    expect(readBrowserSubmission({ attemptId, error: 'unavailable' })).toEqual({
      attemptId,
      error: 'unavailable',
    });
    for (const bad of [
      null,
      [],
      { attemptId: 'nope', text: 'ok' },
      { attemptId, text: '   ' },
      { attemptId, text: 'x'.repeat(BROWSER_TEXT_MAX_BYTES + 1) },
      // Counted in UTF-8 bytes, so non-ASCII text cannot slip past the stored-result limit.
      { attemptId, text: 'é'.repeat(BROWSER_TEXT_MAX_BYTES / 2 + 1) },
      { attemptId, value: [1] },
      { attemptId, value: { big: 'x'.repeat(BROWSER_VALUE_MAX_BYTES) } },
      // Deep nesting is refused rather than thrown on.
      {
        attemptId,
        value: JSON.parse('{"a":'.repeat(20000) + '1' + '}'.repeat(20000)) as unknown,
      },
      { attemptId, error: 'boom' },
      { attemptId, text: 'ok', extra: true },
    ])
      expect(readBrowserSubmission(bad)).toBeNull();
  });
});
