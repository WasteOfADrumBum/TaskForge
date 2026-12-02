import { executeRun, getBrowserPrompt, postBrowserResult } from '../api/runs';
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
  let problem: LocalModelError | null = null;
  const execution = executeRun(
    token,
    id,
    'browser',
    options.includeProject,
    options.signal,
    options.workflow,
    options.researchSources,
  );
  const answerPrompts = async () => {
    while (!relay.signal.aborted) {
      let prompt;
      try {
        prompt = await getBrowserPrompt(token, id, relay.signal);
      } catch {
        if (relay.signal.aborted) return;
        await pause(pollMs, relay.signal);
        continue;
      }
      if (!prompt) {
        await pause(pollMs, relay.signal);
        continue;
      }
      try {
        const answer = await runLocalModel(baseUrl, model, prompt, relay.signal);
        await postBrowserResult(token, id, { attemptId: prompt.attemptId, ...answer });
      } catch (error) {
        if (relay.signal.aborted) return;
        problem = error instanceof LocalModelError ? error : new LocalModelError('bad-reply');
        // Tell the server at once, so the run fails now rather than at its deadline.
        await postBrowserResult(token, id, {
          attemptId: prompt.attemptId,
          error: problem.problem === 'bad-reply' ? 'invalid-output' : 'unavailable',
        }).catch(() => undefined);
      }
    }
  };
  const answering = answerPrompts();
  try {
    return await execution;
  } catch (error) {
    // The browser knows why the local call failed better than the server does.
    if (problem) throw new Error(localProblemMessage((problem as LocalModelError).problem));
    throw error;
  } finally {
    stop();
    options.signal?.removeEventListener('abort', stop);
    await answering;
  }
};
