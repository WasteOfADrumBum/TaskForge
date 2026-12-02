import type { Request, Response } from 'express';
import { AIProviderError } from '../../ai/errors';
import {
  isKeyedProvider,
  isModelId,
  isKeyShapeFor,
  listProviderModels,
} from '../../ai/keyedProviders';
import { getHostedStatus } from '../../ai/provider';
import { AI_CHOICES, User, type AiChoice } from '../../models/userModel';
import {
  AiKeyUnavailableError,
  deleteKey,
  listSavedKeys,
  readSavedKeyState,
  saveKey,
  savingKeysAvailable,
} from '../../services/aiKeyService';
import { isDemoAccount } from '../../services/demoService';

// Settings › AI provider (KAN-85). Keys arrive only in request bodies over HTTPS, are never
// logged or echoed, and come back only as provider, last four characters and saved date.
const body = (req: Request) =>
  req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body as Record<string, unknown>)
    : {};
const owner = (req: Request) => String(req.userId);
const noStore = (res: Response) => res.set('Cache-Control', 'no-store');

export const getAiSettings = async (req: Request, res: Response) => {
  noStore(res);
  try {
    const user = await User.findById(owner(req))
      .select('aiSettings demoExpiresAt')
      .lean<{ aiSettings?: { provider: AiChoice; model?: string }; demoExpiresAt?: Date }>();
    const demo = Boolean(user?.demoExpiresAt);
    return res.json({
      selected: user?.aiSettings ?? { provider: 'simulation' },
      savedKeys: await listSavedKeys(owner(req)),
      // Demo accounts are deleted after two hours, so they never keep a key.
      canSaveKeys: savingKeysAvailable() && !demo,
      freeAvailable: getHostedStatus().siteKey && !demo,
    });
  } catch {
    return res.status(503).json({ message: 'AI settings are temporarily unavailable' });
  }
};

export const putAiChoice = async (req: Request, res: Response) => {
  noStore(res);
  const { provider, model } = body(req);
  if (typeof provider !== 'string' || !(AI_CHOICES as readonly string[]).includes(provider))
    return res.status(400).json({ message: 'Choose a supported AI option' });
  if (model !== undefined && model !== null && model !== '' && !isModelId(model))
    return res.status(400).json({ message: 'That model name is not valid' });
  try {
    const aiSettings = {
      provider,
      ...(typeof model === 'string' && model && { model }),
    };
    await User.updateOne({ _id: owner(req) }, { $set: { aiSettings } });
    return res.json({ selected: aiSettings });
  } catch {
    return res.status(503).json({ message: 'AI settings are temporarily unavailable' });
  }
};

export const putSavedKey = async (req: Request, res: Response) => {
  noStore(res);
  const provider = req.params.provider;
  const { key } = body(req);
  if (!isKeyedProvider(provider)) return res.status(404).json({ message: 'Unknown provider' });
  if (!isKeyShapeFor(provider, key))
    return res.status(400).json({ message: 'That does not look like an API key' });
  try {
    if (await isDemoAccount(owner(req)))
      return res.status(403).json({ message: 'Create an account to save a key.' });
    const saved = await saveKey(owner(req), provider, key);
    return res.json({ provider: saved.provider, last4: saved.last4 });
  } catch (error) {
    if (error instanceof AiKeyUnavailableError && error.reason === 'not-configured')
      return res.status(503).json({
        message: 'Saving keys is not set up on this site yet. Use “This tab only” instead.',
      });
    return res.status(503).json({ message: 'Saving keys is temporarily unavailable' });
  }
};

export const deleteSavedKey = async (req: Request, res: Response) => {
  noStore(res);
  const provider = req.params.provider;
  if (!isKeyedProvider(provider)) return res.status(404).json({ message: 'Unknown provider' });
  try {
    await deleteKey(owner(req), provider);
    return res.status(200).json({ message: 'Deleted' });
  } catch {
    return res.status(503).json({ message: 'Deleting keys is temporarily unavailable' });
  }
};

// Test connection: list the models the key can use. Uses the key in the request (a tab-only key)
// or else the saved one. Spends no tokens.
export const testConnection = async (req: Request, res: Response) => {
  noStore(res);
  const provider = req.params.provider;
  const { key } = body(req);
  if (!isKeyedProvider(provider)) return res.status(404).json({ message: 'Unknown provider' });
  if (key !== undefined && !isKeyShapeFor(provider, key))
    return res.status(400).json({ message: 'That does not look like an API key' });
  try {
    // Demo accounts are throwaway, so they cannot use the site to check keys.
    if (await isDemoAccount(owner(req)))
      return res.status(403).json({ message: 'Create an account to test a key.' });
    let apiKey = key as string | undefined;
    if (apiKey === undefined) {
      const saved = await readSavedKeyState(owner(req), provider);
      if ('state' in saved)
        return res.status(400).json({
          message:
            saved.state === 'unreadable'
              ? 'Your saved key can no longer be opened. Save it again.'
              : 'Add a key first',
        });
      apiKey = saved.key;
    }
    const models = await listProviderModels(provider, apiKey);
    return res.json({ ok: true, models });
  } catch (error) {
    if (error instanceof AIProviderError) {
      const message =
        error.code === 'KEY_REJECTED'
          ? 'The provider rejected this key. Check it was copied whole and is active.'
          : error.code === 'NO_CREDIT'
            ? 'The key works, but that account has no credit or billing set up yet.'
            : error.code === 'RATE_LIMITED'
              ? 'The provider is rate limiting this key. Try again in a minute.'
              : 'The provider could not be reached. Try again in a moment.';
      return res.status(200).json({ ok: false, code: error.code, message });
    }
    return res.status(503).json({ message: 'Testing is temporarily unavailable' });
  }
};
