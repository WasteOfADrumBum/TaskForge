import { RunApiError, executeRun, getBrowserPrompt, postBrowserResult } from '../api/runs';
import { SessionExpiredError } from './session';
import type { RunWorkflow, SuppliedResearchSource } from '../types/run';
import { LocalModelError, localProblemMessage, runLocalModel } from './localOllama';

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

// Runs a draft in local mode (KAN-86). The server claims the run and keeps every check; while that
// request is open, this page fetches each model call it waits on, runs it on Ollama on this
// computer, and sends the answer back. The page must stay open until the run finishes.
export const executeBrowserRun = async (options: {
  token: string;
  id: string;
  includeProject: boolean;
  workflow: RunWorkflow;
  researchSources?: SuppliedResearchSource[];
  signal?: AbortSignal;
  baseUrl: string;
  model: string;
  pollMs?: number;
}) => {
  const { token, id, baseUrl, model, pollMs = 1000 } = options;
  const relay = new AbortController();
  const stop = () => relay.abort();
  options.signal?.addEventListener('abort', stop, { once: true });
  // Why the local side failed, when it did; the server's own message is used otherwise.
  let problem: string | null = null;
  const execution = executeRun(
    token,
    id,
    'browser',
    options.includeProject,
    options.signal,
    options.workflow,
    options.researchSources,
  );
  const relayMessage = (error: unknown) =>
    error instanceof RunApiError && error.status === 413
      ? localProblemMessage('too-long')
      : error instanceof RunApiError && error.status === 429
        ? 'Too many local model requests from this account. Wait a few minutes, then run it again.'
        : null;
  const answerPrompts = async () => {
    while (!relay.signal.aborted) {
      let prompt;
      try {
        // The server holds this request open for a while when no prompt is waiting yet.
        prompt = await getBrowserPrompt(token, id, relay.signal);
      } catch (error) {
        if (relay.signal.aborted || error instanceof SessionExpiredError) return;
        problem = relayMessage(error) ?? problem;
        await pause(pollMs * 5, relay.signal);
        continue;
      }
      if (!prompt) {
        await pause(pollMs, relay.signal);
        continue;
      }
      problem = null;
      let answer;
      try {
        answer = await runLocalModel(baseUrl, model, prompt, relay.signal);
      } catch (error) {
        if (relay.signal.aborted) return;
        const local = error instanceof LocalModelError ? error : new LocalModelError('bad-reply');
        problem = localProblemMessage(local.problem);
        // Tell the server at once, so the run fails now rather than at its deadline.
        await postBrowserResult(token, id, {
          attemptId: prompt.attemptId,
          error:
            local.problem === 'bad-reply' || local.problem === 'too-long'
              ? 'invalid-output'
              : 'unavailable',
        }).catch(() => undefined);
        continue;
      }
      try {
        await postBrowserResult(token, id, { attemptId: prompt.attemptId, ...answer });
      } catch (error) {
        if (relay.signal.aborted || error instanceof SessionExpiredError) return;
        // A 409 means the run already ended; its own message explains why.
        problem = relayMessage(error);
        if (problem)
          await postBrowserResult(token, id, {
            attemptId: prompt.attemptId,
            error: 'invalid-output',
          }).catch(() => undefined);
      }
    }
  };
  const answering = answerPrompts();
  try {
    return await execution;
  } catch (error) {
    // Let the answering loop finish first, so its reason is known.
    stop();
    await answering;
    // The browser knows why the local side failed better than the server does.
    if (problem) throw new Error(problem, { cause: error });
    throw error;
  } finally {
    stop();
    options.signal?.removeEventListener('abort', stop);
    await answering;
  }
};
