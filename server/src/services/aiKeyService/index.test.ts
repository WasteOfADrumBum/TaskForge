jest.mock('../../models/aiProviderKeyModel', () => ({
  AiProviderKey: {
    find: jest.fn(),
    findOne: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
    collection: { createIndex: jest.fn(async () => 'ok') },
  },
}));

import { randomBytes } from 'node:crypto';
import { AiProviderKey } from '../../models/aiProviderKeyModel';
import {
  AiKeyUnavailableError,
  openKey,
  readEncryptionKey,
  listSavedKeys,
  readSavedKey,
  readSavedKeyState,
  saveKey,
  sealKey,
} from '.';

const secret = randomBytes(32);
const plaintext = 'sk-test-provider-key-0123456789abcd';
const owner = '0123456789abcdef01234567';

describe('aiKeyService', () => {
  const saved = process.env.AI_KEY_ENCRYPTION_KEY;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.AI_KEY_ENCRYPTION_KEY = secret.toString('base64');
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.AI_KEY_ENCRYPTION_KEY;
    else process.env.AI_KEY_ENCRYPTION_KEY = saved;
  });

  it('takes 32 bytes as hex or base64, hashes other long random values, refuses short ones', () => {
    expect(readEncryptionKey(secret.toString('base64'))?.equals(secret)).toBe(true);
    expect(readEncryptionKey(secret.toString('hex'))?.equals(secret)).toBe(true);
    expect(readEncryptionKey('g'.repeat(40))?.length).toBe(32);
    expect(readEncryptionKey(randomBytes(16).toString('base64'))).toBeNull();
    expect(readEncryptionKey('')).toBeNull();
  });

  it('seals with AES-256-GCM bound to the owner and provider', () => {
    const sealed = sealKey(owner, 'openai', plaintext, secret);
    expect(JSON.stringify(sealed)).not.toContain(plaintext);
    expect(openKey(owner, 'openai', sealed, secret)).toBe(plaintext);
    // Moved to another account or provider, or tampered with, it will not open.
    expect(() => openKey('f'.repeat(24), 'openai', sealed, secret)).toThrow();
    expect(() => openKey(owner, 'anthropic', sealed, secret)).toThrow();
    const tampered = {
      ...sealed,
      ciphertext: Buffer.from('x' + sealed.ciphertext).toString('base64'),
    };
    expect(() => openKey(owner, 'openai', tampered, secret)).toThrow();
    // Two seals of the same key differ (fresh IV each time).
    expect(sealKey(owner, 'openai', plaintext, secret).iv).not.toBe(sealed.iv);
  });

  it('stores only ciphertext and the last four characters', async () => {
    await expect(saveKey(owner, 'openai', plaintext)).resolves.toEqual({
      provider: 'openai',
      last4: 'abcd',
    });
    const [filter, update, options] = jest.mocked(AiProviderKey.updateOne).mock
      .calls[0] as unknown as [unknown, unknown, unknown];
    expect(filter).toEqual({ owner, provider: 'openai' });
    expect(options).toEqual({ upsert: true });
    expect(JSON.stringify(update)).not.toContain(plaintext);
    expect(update).toMatchObject({ $set: { last4: 'abcd', keyVersion: 1 } });
  });

  it('refuses to save without the server secret', async () => {
    delete process.env.AI_KEY_ENCRYPTION_KEY;
    await expect(saveKey(owner, 'openai', plaintext)).rejects.toBeInstanceOf(AiKeyUnavailableError);
    expect(AiProviderKey.updateOne).not.toHaveBeenCalled();
  });

  it('reads a saved key back, and treats one it cannot open as missing', async () => {
    const sealed = sealKey(owner, 'xai', plaintext, secret);
    const lean = (value: unknown) => ({ select: () => ({ lean: async () => value }) }) as never;
    jest.mocked(AiProviderKey.findOne).mockReturnValueOnce(lean(sealed));
    await expect(readSavedKey(owner, 'xai')).resolves.toBe(plaintext);
    jest
      .mocked(AiProviderKey.findOne)
      .mockReturnValueOnce(lean(sealKey(owner, 'xai', plaintext, randomBytes(32))));
    await expect(readSavedKey(owner, 'xai')).resolves.toBeNull();
    jest.mocked(AiProviderKey.findOne).mockReturnValueOnce(lean(null));
    await expect(readSavedKey(owner, 'xai')).resolves.toBeNull();
  });

  it('tells a missing key from one it can no longer open, and flags it in the list', async () => {
    const lean = (value: unknown) => ({ select: () => ({ lean: async () => value }) }) as never;
    jest.mocked(AiProviderKey.findOne).mockReturnValueOnce(lean(null));
    await expect(readSavedKeyState(owner, 'xai')).resolves.toEqual({ state: 'missing' });
    jest
      .mocked(AiProviderKey.findOne)
      .mockReturnValueOnce(lean(sealKey(owner, 'xai', plaintext, randomBytes(32))));
    await expect(readSavedKeyState(owner, 'xai')).resolves.toEqual({ state: 'unreadable' });
    const savedAt = new Date();
    jest.mocked(AiProviderKey.find).mockReturnValueOnce(
      lean([
        {
          provider: 'xai',
          ...sealKey(owner, 'xai', plaintext, secret),
          last4: 'abcd',
          updatedAt: savedAt,
        },
        {
          provider: 'openai',
          ...sealKey(owner, 'openai', plaintext, randomBytes(32)),
          last4: 'abcd',
          updatedAt: savedAt,
        },
      ]),
    );
    await expect(listSavedKeys(owner)).resolves.toEqual([
      { provider: 'xai', last4: 'abcd', savedAt },
      { provider: 'openai', last4: 'abcd', savedAt, unreadable: true },
    ]);
  });

  it('will not open a key copied to another account or with a shortened tag', () => {
    const sealed = sealKey(owner, 'openai', plaintext, secret);
    expect(() => openKey('ffffffffffffffffffffffff', 'openai', sealed, secret)).toThrow();
    const short = {
      ...sealed,
      tag: Buffer.from(sealed.tag, 'base64').subarray(0, 4).toString('base64'),
    };
    expect(() => openKey(owner, 'openai', short, secret)).toThrow();
  });

  it('turns a save that races another save into a plain update', async () => {
    jest
      .mocked(AiProviderKey.updateOne)
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }))
      .mockResolvedValueOnce({} as never);
    await expect(saveKey(owner, 'openai', plaintext)).resolves.toMatchObject({ last4: 'abcd' });
    expect(AiProviderKey.updateOne).toHaveBeenCalledTimes(2);
  });
});
