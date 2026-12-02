import { AIProviderError } from './errors';

// Turns a provider's failed HTTP response into an error a person can act on. The body is read
// only far enough to recognise a few well-known failure kinds and is never surfaced, logged or
// echoed, because it can repeat parts of the request.
const PEEK_MAX_BYTES = 8192;
const peek = async (response: Response): Promise<string> => {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (bytes < PEEK_MAX_BYTES) {
      const chunk = await reader.read();
      if (chunk.done) break;
      chunks.push(chunk.value);
      bytes += chunk.value.byteLength;
    }
    return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, PEEK_MAX_BYTES));
  } catch {
    return '';
  } finally {
    void reader.cancel().catch(() => {});
  }
};

const NO_CREDIT =
  /insufficient_quota|credit balance is too low|(?:no|any|purchase|enough) credits?\b|payment required/;
const UNKNOWN_MODEL =
  /model[^.]{0,80}(?:not[ _]found|does not exist|not supported|is not available|unknown)|(?:invalid|unknown|unsupported)[ _]model/;

// Null when the status is not one of the failures mapped here; the caller then treats it as a
// generic outage.
export const classifyFailure = async (response: Response): Promise<AIProviderError | null> => {
  const status = response.status;
  if (![400, 401, 402, 403, 404, 429].includes(status)) return null;
  const body = (await peek(response)).toLowerCase();
  if (status === 402 || NO_CREDIT.test(body)) return new AIProviderError('NO_CREDIT');
  if (status === 429) return new AIProviderError('RATE_LIMITED');
  if (status === 404 || ((status === 400 || status === 403) && UNKNOWN_MODEL.test(body)))
    return new AIProviderError('MODEL_UNAVAILABLE');
  return new AIProviderError('KEY_REJECTED');
};
