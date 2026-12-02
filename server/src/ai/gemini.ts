import { AIProviderError } from './errors';
import { readJson } from './ollama';
import type { ChatMessage, ProviderAdapter } from './provider';

// Hosted free-tier provider (KAN-83). Google's Gemini API offers a no-cost tier. The key is
// sent only in the x-goog-api-key header, never in a URL, and is never logged or persisted.
export const GEMINI_DEFAULT_MODEL = 'gemini-3.1-flash-lite';
export const GEMINI_LABEL = 'Hosted model draft (Google Gemini API).';
const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';

export interface GeminiConfiguration {
  apiKey: string;
  model: string;
}

// Keys are opaque; accept only a plausible header-safe token so nothing odd reaches a header.
export const isGeminiKeyShape = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{20,200}$/.test(value);

export const readGeminiModel = (model = process.env.GEMINI_MODEL) => {
  const value = model === undefined || model === '' ? GEMINI_DEFAULT_MODEL : model;
  if (!/^gemini-[a-z0-9][a-z0-9.-]{0,62}$/.test(value))
    throw new AIProviderError('INVALID_CONFIGURATION');
  return value;
};

// The site's own key, from the server environment. Returns null when none is configured.
export const readSiteGeminiConfiguration = (
  env: { GEMINI_API_KEY?: string; GEMINI_MODEL?: string } = process.env,
): GeminiConfiguration | null => {
  const apiKey = env.GEMINI_API_KEY;
  if (apiKey === undefined || apiKey === '') return null;
  if (!isGeminiKeyShape(apiKey)) throw new AIProviderError('INVALID_CONFIGURATION');
  return { apiKey, model: readGeminiModel(env.GEMINI_MODEL) };
};

// Gemini's responseJsonSchema supports a subset of JSON Schema. Send only those keywords;
// length limits and the rest are still enforced by each workflow's own validator afterwards.
const SCHEMA_KEYWORDS = new Set([
  'type',
  'enum',
  'items',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'properties',
  'additionalProperties',
  'required',
  'anyOf',
  'description',
  'title',
]);
export const toGeminiSchema = (schema: unknown): unknown => {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const node = schema as Record<string, unknown>;
  // Gemini documents enum for strings and numbers only, so a nullable type or enum becomes
  // anyOf: the non-null branch plus { type: 'null' }.
  const nullable =
    (Array.isArray(node.type) && node.type.includes('null')) ||
    (Array.isArray(node.enum) && node.enum.includes(null));
  if (nullable) {
    const types = Array.isArray(node.type) ? node.type.filter((t) => t !== 'null') : [node.type];
    const rest: Record<string, unknown> = { ...node };
    delete rest.type;
    delete rest.enum;
    const values = Array.isArray(node.enum) ? node.enum.filter((v) => v !== null) : undefined;
    const branches = types
      .filter((type) => type !== undefined)
      .map((type) => toGeminiSchema({ ...rest, type, ...(values && { enum: values }) }));
    return { anyOf: [...branches, { type: 'null' }] };
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (!SCHEMA_KEYWORDS.has(key)) continue;
    if (key === 'properties' && value && typeof value === 'object') {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [name, toGeminiSchema(child)]),
      );
    } else if (key === 'items' || key === 'anyOf' || key === 'additionalProperties') {
      out[key] = typeof value === 'boolean' ? value : toGeminiSchema(value);
    } else out[key] = value;
  }
  return out;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toRequest = (messages: readonly ChatMessage[]) => {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const contents = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }],
    }));
  if (!contents.length) throw new AIProviderError('INVALID_REQUEST');
  return { ...(system && { systemInstruction: { parts: [{ text: system }] } }), contents };
};

export const createGeminiAdapter = (
  config: GeminiConfiguration,
  options: { fetch?: typeof globalThis.fetch } = {},
): ProviderAdapter => {
  if (!isGeminiKeyShape(config.apiKey)) throw new AIProviderError('INVALID_CONFIGURATION');
  const model = readGeminiModel(config.model);
  const fetchRequest = options.fetch ?? globalThis.fetch;
  const generate = async (
    messages: readonly ChatMessage[],
    signal: AbortSignal,
    schema?: Record<string, unknown>,
    json = false,
  ) => {
    let response: Response;
    try {
      response = await fetchRequest(
        `${GEMINI_ORIGIN}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          // A redirect would carry the key elsewhere, so refuse to follow one.
          redirect: 'error',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey },
          body: JSON.stringify({
            ...toRequest(messages),
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 4096,
              ...(json && { responseMimeType: 'application/json' }),
              ...(schema && { responseJsonSchema: toGeminiSchema(schema) }),
            },
          }),
          signal,
        },
      );
    } catch {
      // Never surface the underlying error: it can echo request details.
      throw new AIProviderError(signal.aborted ? 'CANCELLED' : 'UNAVAILABLE');
    }
    // Map the two failures a visitor can act on; everything else stays generic. Bodies are
    // discarded unread so nothing from the request can be echoed.
    if (response.status === 429) {
      void response.body?.cancel().catch(() => {});
      throw new AIProviderError('RATE_LIMITED');
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      void response.body?.cancel().catch(() => {});
      throw new AIProviderError('KEY_REJECTED');
    }
    const result = await readJson(response, signal);
    const candidate = Array.isArray(result.candidates) ? result.candidates[0] : undefined;
    if (
      !isRecord(candidate) ||
      candidate.finishReason !== 'STOP' ||
      !isRecord(candidate.content) ||
      !Array.isArray(candidate.content.parts)
    )
      throw new AIProviderError('INVALID_OUTPUT');
    // Thinking models can return thought parts; only answer text counts.
    const text = candidate.content.parts
      .filter((part) => isRecord(part) && part.thought !== true && typeof part.text === 'string')
      .map((part) => (part as { text: string }).text)
      .join('');
    if (!text.trim()) throw new AIProviderError('INVALID_OUTPUT');
    return text;
  };
  return {
    id: 'gemini',
    simulation: false,
    label: GEMINI_LABEL,
    chat: (messages, { signal }) => generate(messages, signal),
    structuredOutput: async (messages, { signal }, schema) => {
      const text = await generate(messages, signal, schema, true);
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new AIProviderError('INVALID_OUTPUT');
      }
    },
  };
};
