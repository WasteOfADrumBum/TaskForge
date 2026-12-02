export type ProviderErrorCode =
  | 'DISABLED'
  | 'INVALID_CONFIGURATION'
  | 'UNAVAILABLE'
  | 'INVALID_REQUEST'
  | 'INVALID_OUTPUT'
  | 'UNSUPPORTED'
  | 'CANCELLED'
  | 'TIMEOUT'
  | 'BUSY'
  | 'RATE_LIMITED'
  | 'KEY_REJECTED'
  | 'MODEL_UNAVAILABLE'
  | 'NO_CREDIT'
  | 'CUT_OFF';

const errorMessages: Record<ProviderErrorCode, string> = {
  DISABLED: 'AI execution is disabled',
  INVALID_CONFIGURATION: 'Invalid AI provider configuration',
  UNAVAILABLE: 'AI provider is unavailable',
  INVALID_REQUEST: 'Invalid AI request',
  INVALID_OUTPUT: 'AI output did not match the required schema',
  UNSUPPORTED: 'AI provider does not support this capability',
  CANCELLED: 'AI request was cancelled',
  TIMEOUT: 'AI request deadline exceeded',
  BUSY: 'AI provider still has an unfinished request',
  RATE_LIMITED: 'AI provider rate limit reached',
  KEY_REJECTED: 'AI provider rejected the request or key',
  MODEL_UNAVAILABLE: 'AI provider does not offer that model to this key',
  NO_CREDIT: 'AI provider account has no credit or billing set up',
  CUT_OFF: 'AI provider stopped before the answer was finished',
};

export class AIProviderError extends Error {
  constructor(public readonly code: ProviderErrorCode) {
    super(errorMessages[code]);
    this.name = 'AIProviderError';
  }
}
