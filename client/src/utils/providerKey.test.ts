import { afterEach, expect, it, vi } from 'vitest';
import {
  clearProviderKey,
  readProviderKey,
  readTabKey,
  saveProviderKey,
  saveTabKey,
} from './providerKey';
import { expireSession } from './session';

const key = 'test-provider-key-0123456789abcdef';
afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

it('keeps a well-formed key in this tab only and clears it', () => {
  expect(readProviderKey()).toBeNull();
  expect(saveProviderKey('  ' + key + '  ')).toBe(true);
  expect(readProviderKey()).toBe(key);
  expect(localStorage.getItem('taskforge.aiProviderKey')).toBeNull();
  clearProviderKey();
  expect(readProviderKey()).toBeNull();
});

it('rejects malformed keys and ignores a tampered stored value', () => {
  for (const bad of ['short', 'has spaces in the key value', key + '!', 'x'.repeat(201)])
    expect(saveProviderKey(bad)).toBe(false);
  sessionStorage.setItem('taskforge.aiProviderKey', 'not a key\nvalue');
  expect(readProviderKey()).toBeNull();
});

it('treats blocked storage as no key without throwing', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(readProviderKey()).toBeNull();
  expect(saveProviderKey(key)).toBe(false);
  expect(() => clearProviderKey()).not.toThrow();
});

it('removes the key when the session expires', () => {
  saveProviderKey(key);
  expireSession(vi.fn());
  expect(readProviderKey()).toBeNull();
});

it('removes every provider’s tab-only key when the session expires', () => {
  for (const provider of ['anthropic', 'openai', 'gemini', 'xai', 'meta'] as const)
    expect(saveTabKey(provider, key)).toBe(true);
  expireSession(vi.fn());
  for (const provider of ['anthropic', 'openai', 'gemini', 'xai', 'meta'] as const)
    expect(readTabKey(provider)).toBeNull();
});
