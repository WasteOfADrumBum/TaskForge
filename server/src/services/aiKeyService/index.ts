import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { isKeyedProvider, isProviderKeyShape, type KeyedProvider } from '../../ai/keyedProviders';
import { AiProviderKey } from '../../models/aiProviderKeyModel';
import { createRunIndexGuard } from '../runService';

// Saved AI provider keys (KAN-85): AES-256-GCM with a random 96-bit IV per key and the owner and
// provider bound in as associated data, so a sealed key cannot be moved to another account or
// provider. The plaintext key leaves this module only to call that provider.
export class AiKeyUnavailableError extends Error {
  constructor(public readonly reason: 'not-configured' | 'index') {
    super(reason);
    this.name = 'AiKeyUnavailableError';
  }
}

// AI_KEY_ENCRYPTION_KEY is 32 random bytes as hex (64 characters) or base64 (44 characters). Any
// other random value of at least 32 characters (such as one from Render's Generate button) is
// accepted and hashed to 32 bytes with SHA-256. Shorter values are refused.
export const readEncryptionKey = (value = process.env.AI_KEY_ENCRYPTION_KEY): Buffer | null => {
  const text = value?.trim();
  if (!text) return null;
  if (/^[0-9a-f]{64}$/i.test(text)) return Buffer.from(text, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(text)) return Buffer.from(text, 'base64');
  return text.length >= 32 ? createHash('sha256').update(text).digest() : null;
};
export const savingKeysAvailable = () => readEncryptionKey() !== null;

const associated = (owner: string, provider: KeyedProvider) =>
  Buffer.from(`taskforge-ai-key-v1:${owner}:${provider}`);

export const sealKey = (owner: string, provider: KeyedProvider, plaintext: string, key: Buffer) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(associated(owner, provider));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
};

export const openKey = (
  owner: string,
  provider: KeyedProvider,
  sealed: { ciphertext: string; iv: string; tag: string },
  key: Buffer,
) => {
  const iv = Buffer.from(sealed.iv, 'base64');
  const tag = Buffer.from(sealed.tag, 'base64');
  // A full 16-byte tag only: a shortened tag would weaken the integrity check.
  if (iv.length !== 12 || tag.length !== 16) throw new TypeError('sealed key is malformed');
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAAD(associated(owner, provider));
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(Buffer.from(sealed.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
};

const guard = createRunIndexGuard(() =>
  AiProviderKey.collection.createIndex(
    { owner: 1, provider: 1 },
    { unique: true, maxTimeMS: 5000 },
  ),
);
const ensureIndex = async () => {
  try {
    await guard();
  } catch {
    throw new AiKeyUnavailableError('index');
  }
};

export interface SavedKeySummary {
  provider: KeyedProvider;
  last4: string;
  savedAt: Date;
  // True when the key is stored but can no longer be opened, for example after the server
  // secret changed. The person needs to save it again.
  unreadable?: true;
}
interface SealedRow {
  provider: KeyedProvider;
  ciphertext: string;
  iv: string;
  tag: string;
  last4: string;
  updatedAt: Date;
}
const opens = (owner: string, row: SealedRow, key: Buffer | null) => {
  if (!key) return null;
  try {
    const plaintext = openKey(owner, row.provider, row, key);
    return isProviderKeyShape(plaintext) ? plaintext : null;
  } catch {
    return null;
  }
};

export const listSavedKeys = async (owner: string): Promise<SavedKeySummary[]> => {
  const rows = await AiProviderKey.find({ owner })
    .select('provider ciphertext iv tag last4 updatedAt')
    .lean<SealedRow[]>();
  const key = readEncryptionKey();
  return rows.map((row) => ({
    provider: row.provider,
    last4: row.last4,
    savedAt: row.updatedAt,
    ...(opens(owner, row, key) === null && { unreadable: true as const }),
  }));
};

export const saveKey = async (owner: string, provider: KeyedProvider, plaintext: string) => {
  const key = readEncryptionKey();
  if (!key) throw new AiKeyUnavailableError('not-configured');
  if (!isKeyedProvider(provider) || !isProviderKeyShape(plaintext))
    throw new TypeError('invalid key');
  await ensureIndex();
  const sealed = sealKey(owner, provider, plaintext, key);
  // keyVersion records which server secret sealed the key. Rotating that secret is not built
  // yet: after a change, saved keys show as unreadable and must be saved again.
  const write = () =>
    AiProviderKey.updateOne(
      { owner, provider },
      { $set: { ...sealed, keyVersion: 1, last4: plaintext.slice(-4) } },
      { upsert: true },
    );
  try {
    await write();
  } catch (error) {
    // Two saves at once can race on the unique index; the second becomes a plain update.
    if ((error as { code?: unknown }).code !== 11000) throw error;
    await write();
  }
  return { provider, last4: plaintext.slice(-4) };
};

export const deleteKey = async (owner: string, provider: KeyedProvider) =>
  (await AiProviderKey.deleteOne({ owner, provider })).deletedCount === 1;

// The saved key for one provider, or why there is none: nothing saved, or saved but no longer
// readable (for example after the server secret changed). Never logged.
export const readSavedKeyState = async (
  owner: string,
  provider: KeyedProvider,
): Promise<{ key: string } | { state: 'missing' | 'unreadable' }> => {
  const row = await AiProviderKey.findOne({ owner, provider })
    .select('provider ciphertext iv tag last4 updatedAt')
    .lean<SealedRow | null>();
  if (!row) return { state: 'missing' };
  const plaintext = opens(owner, { ...row, provider }, readEncryptionKey());
  return plaintext === null ? { state: 'unreadable' } : { key: plaintext };
};
export const readSavedKey = async (owner: string, provider: KeyedProvider) => {
  const result = await readSavedKeyState(owner, provider);
  return 'key' in result ? result.key : null;
};
