// Local mode (KAN-86): TaskForge in this browser talks straight to Ollama on the visitor's own
// computer. The site's server never reaches the visitor's machine; it hands this page each prompt
// and takes back the answer for the same human review as every other draft.
export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const STORAGE_KEY = 'taskforge.ollamaUrl';
// Only this computer: a page must never be pointed at another machine on the network.
const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::[1-9]\d{0,4})?\/?$/;
// Ollama's ":cloud" models run on ollama.com, not on this computer, so they are not offered.
const CLOUD = /(?:^|[:/-])cloud(?:$|[:/-])/i;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}(?::[A-Za-z0-9._-]{1,60})?$/;
const RESULT_MAX_CHARACTERS = 64000;

// US-made open models that run well on a laptop, smallest first.
export const SUGGESTED_LOCAL_MODELS = [
  { name: 'llama3.2', note: 'Meta, about 2 GB, a good first choice' },
  { name: 'gemma3', note: 'Google, about 3 GB' },
  { name: 'phi4-mini', note: 'Microsoft, about 2.5 GB' },
  { name: 'gpt-oss:20b', note: 'OpenAI, about 13 GB, needs 16 GB of memory or more' },
] as const;

export const normalizeOllamaUrl = (value: string): string | null => {
  const text = value.trim();
  if (!LOOPBACK.test(text)) return null;
  return text.replace(/\/$/, '');
};
export const readOllamaUrl = (): string => {
  try {
    return normalizeOllamaUrl(localStorage.getItem(STORAGE_KEY) ?? '') ?? DEFAULT_OLLAMA_URL;
  } catch {
    return DEFAULT_OLLAMA_URL;
  }
};
export const saveOllamaUrl = (value: string): boolean => {
  const url = normalizeOllamaUrl(value);
  if (!url) return false;
  try {
    if (url === DEFAULT_OLLAMA_URL) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, url);
    return true;
  } catch {
    return false;
  }
};
export const isLocalModelName = (value: unknown): value is string =>
  typeof value === 'string' && MODEL_NAME.test(value) && !CLOUD.test(value);

export type LocalProblem =
  'not-running' | 'origin-blocked' | 'no-models' | 'model-missing' | 'bad-reply' | 'too-slow';
export class LocalModelError extends Error {
  constructor(public readonly problem: LocalProblem) {
    super(problem);
    this.name = 'LocalModelError';
  }
}
export const localProblemMessage = (problem: LocalProblem, origin = window.location.origin) =>
  ({
    'not-running':
      'Ollama is not answering on this computer. Start the Ollama app (or run “ollama serve”), then try again. Some browsers also ask before a site can reach this computer; allow it if asked.',
    'origin-blocked': `Ollama is running but blocked this site. Set OLLAMA_ORIGINS to ${origin} as shown in the steps, then restart Ollama.`,
    'no-models':
      'Ollama is running but has no models yet. Download one first, for example “ollama pull llama3.2”.',
    'model-missing':
      'Ollama does not have the chosen model any more. Test the connection again and pick one it has.',
    'bad-reply':
      'Your local model’s answer was not in a form TaskForge can use. Try a larger model, or run it again.',
    'too-slow': 'Your local model took too long. Try a smaller model, or run it again.',
  })[problem];

// A cross-origin request that fails outright looks the same whether Ollama is stopped or is
// refusing this site, so check once without reading anything: an opaque answer means it is up.
const diagnoseUnreachable = async (baseUrl: string, signal?: AbortSignal) => {
  try {
    await fetch(baseUrl + '/api/version', { mode: 'no-cors', signal });
    return new LocalModelError('origin-blocked');
  } catch {
    return new LocalModelError('not-running');
  }
};
const request = async (baseUrl: string, path: string, init: RequestInit) => {
  try {
    return await fetch(baseUrl + path, { ...init, redirect: 'error', credentials: 'omit' });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw await diagnoseUnreachable(baseUrl, init.signal ?? undefined);
  }
};

// The chat models Ollama has on this computer.
export const listLocalModels = async (baseUrl: string, signal?: AbortSignal) => {
  const url = normalizeOllamaUrl(baseUrl);
  if (!url) throw new LocalModelError('not-running');
  const response = await request(url, '/api/tags', { signal });
  if (!response.ok) throw new LocalModelError('bad-reply');
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new LocalModelError('bad-reply');
  }
  const listed = (body as { models?: unknown }).models;
  const names = (Array.isArray(listed) ? listed : [])
    .map((model) => (model as { name?: unknown } | null)?.name)
    .filter((name): name is string => isLocalModelName(name) && !/embed/i.test(name));
  if (!names.length) throw new LocalModelError('no-models');
  return [...new Set(names)].sort();
};

export interface BrowserPrompt {
  attemptId: string;
  kind: 'chat' | 'structured';
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  schema?: Record<string, unknown>;
}
export type LocalAnswer = { text: string } | { value: Record<string, unknown> };

// Runs one prompt on the chosen local model. Structured prompts ask Ollama for JSON matching the
// schema; the server validates the answer again before it becomes a draft.
export const runLocalModel = async (
  baseUrl: string,
  model: string,
  prompt: BrowserPrompt,
  signal?: AbortSignal,
): Promise<LocalAnswer> => {
  const url = normalizeOllamaUrl(baseUrl);
  if (!url || !isLocalModelName(model)) throw new LocalModelError('model-missing');
  const response = await request(url, '/api/chat', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: prompt.messages.map(({ role, content }) => ({ role, content })),
      stream: false,
      ...(prompt.kind === 'structured' && { format: prompt.schema ?? 'json' }),
      options: { temperature: 0 },
    }),
  });
  if (response.status === 404) throw new LocalModelError('model-missing');
  if (!response.ok) throw new LocalModelError('bad-reply');
  let content: unknown;
  try {
    content = ((await response.json()) as { message?: { content?: unknown } }).message?.content;
  } catch {
    throw new LocalModelError('bad-reply');
  }
  if (typeof content !== 'string' || !content.trim() || content.length > RESULT_MAX_CHARACTERS)
    throw new LocalModelError('bad-reply');
  if (prompt.kind === 'chat') return { text: content };
  try {
    const value = JSON.parse(content) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('shape');
    return { value: value as Record<string, unknown> };
  } catch {
    throw new LocalModelError('bad-reply');
  }
};
