import { describe, expect, it } from 'vitest';
import { hostedProviderName } from './aiProviderNames';

describe('hostedProviderName', () => {
  it('names the provider that wrote the draft, and Gemini when it is not recorded', () => {
    expect(hostedProviderName({ provider: 'anthropic' })).toBe('Anthropic Claude');
    expect(hostedProviderName({ provider: 'meta' })).toBe('Meta Muse');
    expect(hostedProviderName({})).toBe('Google Gemini API');
    expect(hostedProviderName(null)).toBe('Google Gemini API');
  });
});
