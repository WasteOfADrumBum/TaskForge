import { createOwnedHandoff, listOwnedHandoffs, HandoffError } from '../../services/handoffService';
import { ContextUnavailableError } from '../../services/contextService';
import type { Request, Response } from 'express';
import { isDemoAccount } from '../../services/demoService';
import {
  isKeyedProvider,
  isModelId,
  isKeyShapeFor,
  type KeyedConfiguration,
  type KeyedProvider,
} from '../../ai/keyedProviders';
import { readSavedKeyState } from '../../services/aiKeyService';
import { User } from '../../models/userModel';
import { RUN_INPUT_MAX, RUN_KEY_PATTERN } from '../../models/runModel';
import {
  createOwnedRun,
  getOwnedRun,
  listOwnedRuns,
  listPendingRuns,
  reviewRun,
  RunInputError,
} from '../../services/runService';
import { runExecutor, RunExecutionError } from '../../services/runService/execution';
import {
  recordRunDenial,
  listOwnedDenials,
  AuditUnavailableError,
} from '../../services/auditService';
import { isObjectIdString } from '../../utils/objectId';
import { browserRelay, browserRelayKey, readBrowserSubmission } from '../../ai/browserRelay';
const owner = (req: Request) => req.userId as string;
const notFound = (res: Response) => res.status(404).json({ message: 'Run not found' });

export const createRunHandler = async (req: Request, res: Response) => {
  const body = req.body as unknown;
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return res.status(400).json({ message: 'Invalid run input' });
  const { taskId, agentId, input } = body as Record<string, unknown>;
  const key = req.get('Idempotency-Key');
  if (!isObjectIdString(taskId) || !isObjectIdString(agentId))
    return res.status(400).json({ message: 'Invalid task or agent' });
  if (typeof input !== 'string' || !input.trim() || input.length > RUN_INPUT_MAX)
    return res.status(400).json({ message: 'Run input must be 1–8000 characters' });
  if (!key || key !== key.trim() || !RUN_KEY_PATTERN.test(key))
    return res.status(400).json({ message: 'Valid Idempotency-Key is required' });
  try {
    const result = await createOwnedRun(owner(req), {
      taskId,
      agentId,
      input,
      idempotencyKey: key,
    });
    return res.status(result.created ? 201 : 200).json({ run: result.run });
  } catch (error) {
    if (error instanceof RunInputError)
      return res.status(error.status).json({ message: error.message });
    return res.status(500).json({ message: 'Server error' });
  }
};
export const listRunsHandler = async (req: Request, res: Response) => {
  try {
    return res.json({ runs: await listOwnedRuns(owner(req)) });
  } catch {
    return res.status(500).json({ message: 'Server error' });
  }
};
export const getRunHandler = async (req: Request, res: Response) => {
  if (!isObjectIdString(req.params.id)) return notFound(res);
  try {
    const run = await getOwnedRun(owner(req), req.params.id as string);
    return run ? res.json({ run }) : notFound(res);
  } catch {
    return res.status(500).json({ message: 'Server error' });
  }
};
const executionError = (res: Response, error: unknown) => {
  if (res.destroyed || res.writableEnded) return;
  if (error instanceof RunExecutionError || error instanceof RunInputError)
    return res.status(error.status).json({ message: error.message });
  if (error instanceof AuditUnavailableError)
    return res.status(503).json({ message: error.message });
  return res.status(503).json({ message: 'Run execution is temporarily unavailable' });
};
export const PROVIDER_KEY_HEADER = 'x-ai-provider-key';
// The user's chosen bring-your-own-key provider for a hosted run (KAN-85). The key comes from
// this request (a key kept only in the browser tab) or the user's encrypted saved key.
const PROVIDER_NAMES: Record<KeyedProvider, string> = {
  anthropic: 'Claude',
  openai: 'ChatGPT',
  gemini: 'Gemini',
  xai: 'Grok',
  meta: 'Muse',
};
const CHOICE_NAMES: Record<string, string> = { simulation: 'Simulation only', local: 'Local' };
// Which provider a hosted run uses. A provider named in the request wins; otherwise the saved
// Settings choice decides on the server, so a page that sends no provider cannot override it.
const resolveOwnProvider = async (
  req: Request,
): Promise<{ config?: KeyedConfiguration; error?: string }> => {
  const header = req.headers['x-ai-provider'];
  const user = await User.findById(owner(req))
    .select('aiSettings')
    .lean<{ aiSettings?: { provider?: string; model?: string } }>();
  const choice = user?.aiSettings;
  let provider: unknown = header;
  if (provider === undefined || provider === '') {
    // A tab-only Gemini key (KAN-83) names its own provider.
    if (readProviderKeyHeader(req) !== undefined) return {};
    if (choice?.provider !== undefined && choice.provider in CHOICE_NAMES)
      return {
        error: `Your AI setting is ${CHOICE_NAMES[choice.provider]}. Change it in Settings to use a hosted model.`,
      };
    if (choice?.provider === undefined || choice.provider === 'free') return {};
    provider = choice.provider;
  }
  if (!isKeyedProvider(provider)) return { error: 'Choose a supported AI provider' };
  const headerKey = readProviderKeyHeader(req);
  if (headerKey !== undefined && !isKeyShapeFor(provider, headerKey))
    return { error: 'The provider key is not in a recognized format' };
  let apiKey = headerKey as string | undefined;
  if (apiKey === undefined) {
    const saved = await readSavedKeyState(owner(req), provider);
    if ('state' in saved)
      return {
        error:
          saved.state === 'unreadable'
            ? `Your saved ${PROVIDER_NAMES[provider]} key can no longer be opened. Save it again in Settings.`
            : `Add a ${PROVIDER_NAMES[provider]} key in Settings first`,
      };
    apiKey = saved.key;
  }
  let model = req.headers['x-ai-model'];
  if (model === undefined || model === '')
    model = choice?.provider === provider ? choice.model : undefined;
  if (!isModelId(model))
    return { error: `Pick a ${PROVIDER_NAMES[provider]} model in Settings first` };
  return { config: { provider, apiKey, model } };
};

// Local mode runs only when Settings say so, so a page cannot pick it against the saved choice.
const resolveBrowserChoice = async (req: Request): Promise<{ error?: string }> => {
  const user = await User.findById(owner(req))
    .select('aiSettings')
    .lean<{ aiSettings?: { provider?: string } }>();
  return user?.aiSettings?.provider === 'local'
    ? {}
    : { error: 'Choose a local model in Settings to run drafts on your computer.' };
};
const readProviderKeyHeader = (req: Request): unknown => {
  const value = req.headers[PROVIDER_KEY_HEADER];
  // A missing or empty header means the site's own configuration; anything else is checked later.
  return value === undefined || value === '' ? undefined : value;
};
export const executeRunGuard = async (req: Request, res: Response) => {
  const controller = new AbortController();
  const disconnected = () => {
    if (!res.writableEnded) controller.abort();
  };
  req.once('aborted', disconnected);
  res.once('close', disconnected);
  try {
    if (!isObjectIdString(req.params.id)) {
      await recordRunDenial(owner(req), null, 'run-not-found');
      return notFound(res);
    }
    const body = req.body as unknown;
    const mode =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).mode
        : undefined;
    const own: { config?: KeyedConfiguration; error?: string } =
      mode === 'hosted'
        ? await resolveOwnProvider(req)
        : mode === 'browser'
          ? await resolveBrowserChoice(req)
          : {};
    // A demo account (KAN-87) never spends the site's free hosted quota: it gets simulation, or
    // hosted on the visitor's own key.
    if (
      !own.config &&
      !own.error &&
      mode === 'hosted' &&
      readProviderKeyHeader(req) === undefined &&
      (await isDemoAccount(owner(req)))
    ) {
      return res.status(403).json({
        message:
          'The demo runs simulation only. Add your own key in Settings, or create an account to use the free hosted model.',
      });
    }
    const run = await runExecutor.execute(
      owner(req),
      req.params.id as string,
      mode,
      controller.signal,
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).includeProject === undefined
          ? false
          : (body as Record<string, unknown>).includeProject
        : false,
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).workflow === undefined
          ? 'draft'
          : (body as Record<string, unknown>).workflow
        : 'draft',
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).researchSources
        : undefined,
      // A visitor's own hosted-model key travels only in this header, for this one run. It is
      // passed straight to the executor and is never stored, logged or echoed (KAN-83).
      // A provider that could not be resolved is refused by the executor, after its ownership
      // check, so the refusal is audited like every other one.
      own.error !== undefined
        ? { ownProviderError: own.error }
        : own.config
          ? { ownProvider: own.config }
          : { providerKey: readProviderKeyHeader(req) },
    );
    if (!res.destroyed && !res.writableEnded) return res.json({ run });
  } catch (error) {
    return executionError(res, error);
  } finally {
    req.removeListener('aborted', disconnected);
    res.removeListener('close', disconnected);
  }
};
// Local mode (KAN-86): the visitor's browser asks for the model call its run is waiting on, runs
// it on Ollama on their own computer, and posts the answer back. Only the run's owner can see or
// answer it, and only while that exact call is waiting.
// Waits up to 20 seconds for a prompt, so a browser checks in a few times a minute, not every second.
const browserPromptWaitMs = () => {
  const configured = Number(process.env.BROWSER_PROMPT_WAIT_MS ?? 20000);
  return Number.isFinite(configured) ? Math.min(Math.max(configured, 0), 25000) : 20000;
};
export const browserPromptHandler = async (req: Request, res: Response) => {
  if (!isObjectIdString(req.params.id)) return notFound(res);
  const key = browserRelayKey(owner(req), req.params.id as string);
  const deadline = Date.now() + browserPromptWaitMs();
  let gone = false;
  res.once('close', () => {
    gone = true;
  });
  let prompt = browserRelay.take(key);
  while (!prompt && !gone && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    prompt = browserRelay.take(key);
  }
  if (gone || res.writableEnded) return;
  return prompt ? res.json({ prompt }) : res.status(204).end();
};
export const browserResultHandler = (req: Request, res: Response) => {
  if (!isObjectIdString(req.params.id)) return notFound(res);
  const submission = readBrowserSubmission(req.body);
  if (!submission) return res.status(400).json({ message: 'The local model answer is not valid' });
  return browserRelay.submit(browserRelayKey(owner(req), req.params.id as string), submission)
    ? res.status(204).end()
    : res.status(409).json({ message: 'That model call is no longer waiting for an answer' });
};
export const cancelRunHandler = async (req: Request, res: Response) => {
  try {
    if (!isObjectIdString(req.params.id)) {
      await recordRunDenial(owner(req), null, 'run-not-found', 'cancel');
      return notFound(res);
    }
    return res.json({ run: await runExecutor.cancel(owner(req), req.params.id as string) });
  } catch (error) {
    return executionError(res, error);
  }
};
export const runAuditHandler = async (req: Request, res: Response) => {
  if (!isObjectIdString(req.params.id)) return notFound(res);
  try {
    const run = await getOwnedRun(owner(req), req.params.id as string);
    return run ? res.json({ runId: run.id, events: run.auditEvents }) : notFound(res);
  } catch {
    return res.status(503).json({ message: 'Audit reading is temporarily unavailable' });
  }
};
export const denialAuditHandler = async (req: Request, res: Response) => {
  try {
    return res.json({ events: await listOwnedDenials(owner(req)) });
  } catch {
    return res.status(503).json({ message: 'Audit reading is temporarily unavailable' });
  }
};

export const pendingReviewsHandler = async (req: Request, res: Response) => {
  if (Object.keys(req.query).some((key) => key !== 'agentId'))
    return res.status(400).json({ message: 'Invalid pending review filter' });
  const agentId = req.query.agentId;
  if (agentId !== undefined && (!isObjectIdString(agentId) || agentId.length !== 24))
    return res.status(400).json({ message: 'Invalid agent filter' });
  try {
    return res.json({ runs: await listPendingRuns(owner(req), agentId as string | undefined) });
  } catch {
    return res.status(503).json({ message: 'Pending reviews are temporarily unavailable' });
  }
};
export const reviewRunHandler = async (req: Request, res: Response) => {
  try {
    if (!isObjectIdString(req.params.id)) {
      await recordRunDenial(owner(req), null, 'run-not-found', 'review');
      return notFound(res);
    }
    const body = req.body as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return res.status(400).json({ message: 'Invalid review input' });
    const { decision, version, resultDigest, note } = body as Record<string, unknown>;
    if (
      (decision !== 'approved' && decision !== 'rejected') ||
      typeof version !== 'number' ||
      !Number.isSafeInteger(version) ||
      version < 0 ||
      typeof resultDigest !== 'string' ||
      resultDigest.length !== 64 ||
      !/^[a-f0-9]{64}$/.test(resultDigest) ||
      (note !== undefined && (typeof note !== 'string' || note.length > 2000))
    )
      return res.status(400).json({
        message:
          'Review requires a decision, exact version/digest, and optional note of at most 2000 characters',
      });
    const run = await reviewRun(
      owner(req),
      req.params.id as string,
      version,
      decision,
      resultDigest,
      note as string | undefined,
    );
    if (!run) {
      await recordRunDenial(owner(req), req.params.id as string, 'run-not-found', 'review');
      return notFound(res);
    }
    return res.json({ run });
  } catch (error) {
    if (error instanceof RunInputError && error.status === 409) {
      try {
        await recordRunDenial(owner(req), req.params.id as string, 'state-conflict', 'review');
      } catch (auditError) {
        return executionError(res, auditError);
      }
    }
    return executionError(res, error);
  }
};

export const handoffRunHandler = async (req: Request, res: Response) => {
  if (!isObjectIdString(req.params.id)) {
    try {
      await recordRunDenial(owner(req), null, 'run-not-found', 'handoff');
    } catch (error) {
      return executionError(res, error);
    }
    return notFound(res);
  }
  const body = req.body as Record<string, unknown> | null;
  const key = req.get('Idempotency-Key');
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    !isObjectIdString(body.taskId) ||
    !isObjectIdString(body.agentId) ||
    typeof body.input !== 'string' ||
    !body.input.trim() ||
    body.input.length > RUN_INPUT_MAX ||
    !Number.isSafeInteger(body.version) ||
    (body.version as number) < 0 ||
    typeof body.resultDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(body.resultDigest) ||
    !key ||
    key !== key.trim() ||
    !RUN_KEY_PATTERN.test(key)
  ) {
    try {
      await recordRunDenial(owner(req), req.params.id as string, 'invalid-handoff', 'handoff');
    } catch (error) {
      return executionError(res, error);
    }
    return res.status(400).json({ message: 'Invalid handoff input or retry key' });
  }
  try {
    const result = await createOwnedHandoff(owner(req), req.params.id as string, {
      taskId: body.taskId as string,
      agentId: body.agentId as string,
      input: body.input,
      version: body.version as number,
      resultDigest: body.resultDigest,
      idempotencyKey: key,
    });
    return res.status(result.created ? 201 : 200).json({ run: result.run });
  } catch (error) {
    if (error instanceof HandoffError)
      return res.status(error.status).json({ message: error.message });
    if (error instanceof ContextUnavailableError) {
      try {
        await recordRunDenial(owner(req), req.params.id as string, error.reason, 'handoff');
      } catch (auditError) {
        return executionError(res, auditError);
      }
      return res.status(400).json({ message: 'Approved source context is invalid or too large' });
    }
    return executionError(res, error);
  }
};
export const handoffHistoryHandler = async (req: Request, res: Response) => {
  if (!isObjectIdString(req.params.id)) return notFound(res);
  try {
    const runs = await listOwnedHandoffs(owner(req), req.params.id as string);
    return runs ? res.json({ runs }) : notFound(res);
  } catch {
    return res.status(503).json({ message: 'Handoff history is temporarily unavailable' });
  }
};
