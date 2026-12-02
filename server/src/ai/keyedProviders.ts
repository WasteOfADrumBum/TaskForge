import { AIProviderError } from './errors';
import { createGeminiAdapter } from './gemini';
import { readJson } from './ollama';
import type { ChatMessage, ProviderAdapter } from './provider';

// Bring-your-own-key providers (KAN-85). US companies only, by the owner's decision. Each key is
// used for one provider instance per run or test, sent only in a header, never logged, and never
// followed through a redirect.
export const KEYED_PROVIDERS = ['anthropic', 'openai', 'gemini', 'xai', 'meta'] as const;
export type KeyedProvider = (typeof KEYED_PROVIDERS)[number];
export const isKeyedProvider = (value: unknown): value is KeyedProvider =>
  typeof value === 'string' && (KEYED_PROVIDERS as readonly string[]).includes(value);

export const PROVIDER_LABELS: Record<KeyedProvider, string> = {
  anthropic: 'Hosted model draft (Anthropic Claude).',
  openai: 'Hosted model draft (OpenAI ChatGPT).',
  gemini: 'Hosted model draft (Google Gemini API).',
  xai: 'Hosted model draft (xAI Grok).',
  meta: 'Hosted model draft (Meta Muse).',
};

// OpenAI-compatible chat completions APIs.
const OPENAI_COMPATIBLE: Partial<Record<KeyedProvider, string>> = {
  openai: 'https://api.openai.com/v1',
  xai: 'https://api.x.ai/v1',
  meta: 'https://api.meta.ai/v1',
};
const ANTHROPIC_ORIGIN = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2023-06-01';
const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com/v1beta';

// Keys are opaque; accept only a plausible header-safe token so nothing odd reaches a header.
export const isProviderKeyShape = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_.-]{20,300}$/.test(value);
// Model ids from a provider's own list; bounded and header/URL safe.
export const isModelId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(value);

export interface KeyedConfiguration {
  provider: KeyedProvider;
  apiKey: string;
  model: string;
}

type Fetch = typeof globalThis.fetch;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const send = async (fetchRequest: Fetch, url: string, init: RequestInit, signal: AbortSignal) => {
  let response: Response;
  try {
    response = await fetchRequest(url, { ...init, redirect: 'error', signal });
  } catch {
    // Never surface the underlying error: it can echo request details.
    throw new AIProviderError(signal.aborted ? 'CANCELLED' : 'UNAVAILABLE');
  }
  // Map the failures a person can act on; bodies are discarded unread so nothing is echoed.
  if (response.status === 429) {
    void response.body?.cancel().catch(() => {});
    throw new AIProviderError('RATE_LIMITED');
  }
  if ([400, 401, 403, 404].includes(response.status)) {
    void response.body?.cancel().catch(() => {});
    throw new AIProviderError('KEY_REJECTED');
  }
  return readJson(response, signal);
};

// The schema rides in the instructions; every workflow validates the parsed result afterwards.
const withJsonInstruction = (
  messages: readonly ChatMessage[],
  schema?: Record<string, unknown>,
): ChatMessage[] => [
  {
    role: 'system',
    content:
      'Reply with one JSON value only, no prose and no code fences.' +
      (schema ? ' It must match this JSON Schema: ' + JSON.stringify(schema) : ''),
  },
  ...messages,
];

export const parseJsonReply = (text: string): unknown => {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    throw new AIProviderError('INVALID_OUTPUT');
  }
};

const openAiCompatibleAdapter = (
  config: KeyedConfiguration,
  origin: string,
  fetchRequest: Fetch,
): ProviderAdapter => {
  const generate = async (messages: readonly ChatMessage[], signal: AbortSignal) => {
    const result = await send(
      fetchRequest,
      origin + '/chat/completions',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + config.apiKey,
        },
        body: JSON.stringify({
          model: config.model,
          messages: messages.map(({ role, content }) => ({ role, content })),
          // OpenAI's newer models take max_completion_tokens; the others take max_tokens.
          ...(config.provider === 'openai'
            ? { max_completion_tokens: 4096 }
            : { max_tokens: 4096 }),
        }),
      },
      signal,
    );
    const choice = Array.isArray(result.choices) ? result.choices[0] : undefined;
    const message = isRecord(choice) ? choice.message : undefined;
    if (
      !isRecord(choice) ||
      (choice.finish_reason !== 'stop' && choice.finish_reason !== undefined) ||
      !isRecord(message) ||
      typeof message.content !== 'string' ||
      !message.content.trim()
    )
      throw new AIProviderError('INVALID_OUTPUT');
    return message.content;
  };
  return {
    id: config.provider,
    simulation: false,
    label: PROVIDER_LABELS[config.provider],
    chat: (messages, { signal }) => generate(messages, signal),
    structuredOutput: async (messages, { signal }, schema) =>
      parseJsonReply(await generate(withJsonInstruction(messages, schema), signal)),
  };
};

const anthropicAdapter = (config: KeyedConfiguration, fetchRequest: Fetch): ProviderAdapter => {
  const generate = async (messages: readonly ChatMessage[], signal: AbortSignal) => {
    const system = messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const turns = messages
      .filter((message) => message.role !== 'system')
      .map(({ role, content }) => ({ role, content }));
    if (!turns.length) throw new AIProviderError('INVALID_REQUEST');
    const result = await send(
      fetchRequest,
      ANTHROPIC_ORIGIN + '/messages',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 4096,
          ...(system && { system }),
          messages: turns,
        }),
      },
      signal,
    );
    if (result.stop_reason !== 'end_turn' || !Array.isArray(result.content))
      throw new AIProviderError('INVALID_OUTPUT');
    const text = result.content
      .filter((block) => isRecord(block) && block.type === 'text' && typeof block.text === 'string')
      .map((block) => (block as { text: string }).text)
      .join('');
    if (!text.trim()) throw new AIProviderError('INVALID_OUTPUT');
    return text;
  };
  return {
    id: 'anthropic',
    simulation: false,
    label: PROVIDER_LABELS.anthropic,
    chat: (messages, { signal }) => generate(messages, signal),
    structuredOutput: async (messages, { signal }, schema) =>
      parseJsonReply(await generate(withJsonInstruction(messages, schema), signal)),
  };
};

export const createKeyedAdapter = (
  config: KeyedConfiguration,
  options: { fetch?: Fetch } = {},
): ProviderAdapter => {
  if (!isKeyedProvider(config.provider) || !isProviderKeyShape(config.apiKey))
    throw new AIProviderError('INVALID_CONFIGURATION');
  if (!isModelId(config.model)) throw new AIProviderError('INVALID_CONFIGURATION');
  const fetchRequest = options.fetch ?? globalThis.fetch;
  if (config.provider === 'gemini') {
    if (!/^gemini-[a-z0-9][a-z0-9.-]{0,62}$/.test(config.model))
      throw new AIProviderError('INVALID_CONFIGURATION');
    return createGeminiAdapter({ apiKey: config.apiKey, model: config.model }, options);
  }
  if (config.provider === 'anthropic') return anthropicAdapter(config, fetchRequest);
  return openAiCompatibleAdapter(config, OPENAI_COMPATIBLE[config.provider]!, fetchRequest);
};

// "Test connection": list the models this key can use. It spends no tokens and proves the key.
const CHAT_MODEL: Record<KeyedProvider, RegExp> = {
  anthropic: /^claude-/,
  openai: /^(?:gpt-|o\d|chatgpt-)/,
  gemini: /^gemini-/,
  xai: /^grok-/,
  meta: /^muse-/,
};
const EXCLUDED =
  /(?:embed|image|imagine|audio|realtime|transcribe|tts|whisper|dall-e|vision-preview|search|moderation|video|voice)/i;

export const listProviderModels = async (
  provider: KeyedProvider,
  apiKey: string,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<string[]> => {
  if (!isProviderKeyShape(apiKey)) throw new AIProviderError('INVALID_REQUEST');
  const fetchRequest = options.fetch ?? globalThis.fetch;
  const signal = options.signal ?? AbortSignal.timeout(15_000);
  let ids: unknown[] = [];
  if (provider === 'gemini') {
    const result = await send(
      fetchRequest,
      GEMINI_ORIGIN + '/models?pageSize=200',
      { headers: { 'x-goog-api-key': apiKey } },
      signal,
    );
    ids = (Array.isArray(result.models) ? result.models : [])
      .filter(
        (model) =>
          isRecord(model) &&
          Array.isArray(model.supportedGenerationMethods) &&
          model.supportedGenerationMethods.includes('generateContent'),
      )
      .map((model) => String((model as { name?: unknown }).name ?? '').replace(/^models\//, ''));
  } else {
    const result = await send(
      fetchRequest,
      (provider === 'anthropic' ? ANTHROPIC_ORIGIN : OPENAI_COMPATIBLE[provider]!) +
        '/models' +
        (provider === 'anthropic' ? '?limit=100' : ''),
      {
        headers:
          provider === 'anthropic'
            ? { 'x-api-key': apiKey, 'anthropic-version': ANTHROPIC_VERSION }
            : { authorization: 'Bearer ' + apiKey },
      },
      signal,
    );
    ids = (Array.isArray(result.data) ? result.data : []).map((model) =>
      isRecord(model) ? model.id : undefined,
    );
  }
  const models = [
    ...new Set(
      ids.filter(
        (id): id is string => isModelId(id) && CHAT_MODEL[provider].test(id) && !EXCLUDED.test(id),
      ),
    ),
  ].sort();
  return models.slice(0, 100);
};
