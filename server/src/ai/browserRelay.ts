import { randomUUID } from 'node:crypto';

import { AIProviderError } from './errors';
import type { ChatMessage, ProviderAdapter } from './provider';

// Local mode on the live site (KAN-86): the visitor's own browser runs the model on their own
// computer through Ollama, and this relay hands it each prompt and takes back the answer. The server
// never calls the visitor's machine. The run keeps the same claim, authorization, audit and human
// review path as every other mode; only the model call is relayed.
export const BROWSER_PROVIDER_ID = 'browser-ollama';
export const BROWSER_LABEL =
  'Local model draft reported by your browser from Ollama on your computer. The server did not run or check the model.';
// A relayed answer is bounded in UTF-8 bytes to what a run can store: the stored result holds the
// text, and for structured workflows a formatted copy as well, within 64 KiB.
export const BROWSER_TEXT_MAX_BYTES = 48000;
export const BROWSER_VALUE_MAX_BYTES = 24000;
const BROWSER_VALUE_MAX_DEPTH = 16;
// The waiting relay calls the whole site holds at once, whoever they belong to.
export const BROWSER_RUNS_MAX = 25;

export interface BrowserPrompt {
  attemptId: string;
  kind: 'chat' | 'structured';
  messages: readonly ChatMessage[];
  schema?: Record<string, unknown>;
}
interface Pending extends BrowserPrompt {
  resolve: (value: unknown) => void;
  reject: (error: AIProviderError) => void;
}
export type BrowserSubmission =
  | { attemptId: string; text: string }
  | { attemptId: string; value: unknown }
  | { attemptId: string; error: 'unavailable' | 'invalid-output' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const bytes = (text: string) => Buffer.byteLength(text, 'utf8');
// Shallow enough to serialize safely; a deeply nested value is refused, not thrown on.
const shallow = (value: unknown, depth = 0): boolean => {
  if (depth > BROWSER_VALUE_MAX_DEPTH) return false;
  if (Array.isArray(value)) return value.every((entry) => shallow(entry, depth + 1));
  if (isRecord(value)) return Object.values(value).every((entry) => shallow(entry, depth + 1));
  return true;
};

// Parses an untrusted submission body. Anything else is refused before it touches a pending run.
export const readBrowserSubmission = (body: unknown): BrowserSubmission | null => {
  if (!isRecord(body) || typeof body.attemptId !== 'string' || !UUID.test(body.attemptId))
    return null;
  const keys = Object.keys(body);
  if (keys.length !== 2) return null;
  if (typeof body.text === 'string') {
    if (!body.text.trim() || bytes(body.text) > BROWSER_TEXT_MAX_BYTES) return null;
    return { attemptId: body.attemptId, text: body.text };
  }
  if ('value' in body) {
    if (!isRecord(body.value) || !shallow(body.value)) return null;
    if (bytes(JSON.stringify(body.value)) > BROWSER_VALUE_MAX_BYTES) return null;
    return { attemptId: body.attemptId, value: body.value };
  }
  if (body.error === 'unavailable' || body.error === 'invalid-output')
    return { attemptId: body.attemptId, error: body.error };
  return null;
};

// Owner and run, lower-cased, exactly as the executor keys its runs.
export const browserRelayKey = (owner: string, id: string) =>
  owner.toLowerCase() + ':' + id.toLowerCase();

export const createBrowserRelay = () => {
  // One pending model call per run, keyed by owner and run, so nobody else can read or answer it.
  const pending = new Map<string, Pending>();
  const wait = (
    key: string,
    kind: BrowserPrompt['kind'],
    messages: readonly ChatMessage[],
    signal: AbortSignal,
    schema?: Record<string, unknown>,
  ) =>
    new Promise<unknown>((resolve, reject) => {
      if (signal.aborted) return reject(new AIProviderError('CANCELLED'));
      if (pending.has(key)) return reject(new AIProviderError('BUSY'));
      const attemptId = randomUUID();
      const settle = () => {
        signal.removeEventListener('abort', abort);
        if (pending.get(key)?.attemptId === attemptId) pending.delete(key);
      };
      const abort = () => {
        settle();
        reject(new AIProviderError('CANCELLED'));
      };
      signal.addEventListener('abort', abort, { once: true });
      pending.set(key, {
        attemptId,
        kind,
        messages,
        ...(schema && { schema }),
        resolve: (value) => {
          settle();
          resolve(value);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      });
    });
  return {
    adapterFor: (key: string): ProviderAdapter => ({
      id: BROWSER_PROVIDER_ID,
      simulation: false,
      label: BROWSER_LABEL,
      chat: async (messages, { signal }) => {
        const value = await wait(key, 'chat', messages, signal);
        if (typeof value !== 'string') throw new AIProviderError('INVALID_OUTPUT');
        return value;
      },
      structuredOutput: (messages, { signal }, schema) =>
        wait(key, 'structured', messages, signal, schema),
    }),
    // The prompt the browser should run now, if any. Copies only what the browser needs.
    take: (key: string): BrowserPrompt | null => {
      const entry = pending.get(key);
      if (!entry) return null;
      return {
        attemptId: entry.attemptId,
        kind: entry.kind,
        messages: entry.messages.map(({ role, content }) => ({ role, content })),
        ...(entry.schema && { schema: entry.schema }),
      };
    },
    // Settles the pending call. False when nothing matches, so a stale or foreign answer is refused.
    submit: (key: string, submission: BrowserSubmission) => {
      const entry = pending.get(key);
      if (!entry || entry.attemptId !== submission.attemptId) return false;
      if ('error' in submission)
        entry.reject(
          new AIProviderError(
            submission.error === 'unavailable' ? 'UNAVAILABLE' : 'INVALID_OUTPUT',
          ),
        );
      else if ('text' in submission) {
        if (entry.kind !== 'chat') entry.reject(new AIProviderError('INVALID_OUTPUT'));
        else entry.resolve(submission.text);
      } else if (entry.kind !== 'structured') entry.reject(new AIProviderError('INVALID_OUTPUT'));
      else entry.resolve(submission.value);
      return true;
    },
    size: () => pending.size,
  };
};
export type BrowserRelay = ReturnType<typeof createBrowserRelay>;
export const browserRelay = createBrowserRelay();
