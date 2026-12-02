import { authenticatedFetch, readAuthenticatedJson } from './authenticatedFetch';
import { API_URL, authHeaders, getErrorMessage } from './http';
import type { BrowserPrompt, LocalAnswer } from '../utils/localOllama';
import {
  getRunId,
  type AgentRun,
  type ReviewDecision,
  type RunWorkflow,
  type SuppliedResearchSource,
  type RunAuditEvent,
  type RunInput,
  type RunProviderStatus,
  type RunExecutionMode,
} from '../types/run';

export const getRunApprovals = async (
  token: string,
  agentId: string,
  signal?: AbortSignal,
): Promise<AgentRun[]> => {
  const response = await authenticatedFetch(
    API_URL + '/api/runs/approvals?agentId=' + encodeURIComponent(agentId),
    { signal, headers: authHeaders(token) },
  );
  if (!response.ok)
    throw new Error(await getErrorMessage(response, 'Unable to load drafts', token));
  return (await readAuthenticatedJson<{ runs: AgentRun[] }>(response, token)).runs;
};

// Send the exact version/digest shown to the human. Never retry an uncertain decision.
export const reviewRunDraft = async (
  token: string,
  run: AgentRun,
  decision: ReviewDecision,
  note: string,
  signal?: AbortSignal,
): Promise<AgentRun> => {
  if (!run.resultDigest || run.status !== 'awaiting-approval')
    throw new Error('Refresh before reviewing this draft.');
  const response = await authenticatedFetch(API_URL + '/api/runs/' + getRunId(run) + '/review', {
    method: 'POST',
    signal,
    headers: authHeaders(token),
    body: JSON.stringify({ decision, version: run.version, resultDigest: run.resultDigest, note }),
  });
  if (!response.ok)
    throw new Error(await getErrorMessage(response, 'Unable to record decision', token));
  return (await readAuthenticatedJson<{ run: AgentRun }>(response, token)).run;
};

export class RunApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const readRunEndpoint = async <T>(
  token: string,
  path: string,
  signal?: AbortSignal,
): Promise<T> => {
  const response = await authenticatedFetch(API_URL + path, {
    signal,
    headers: authHeaders(token),
  });
  if (!response.ok)
    throw new RunApiError(
      response.status,
      await getErrorMessage(response, 'Unable to load run activity', token),
    );
  return readAuthenticatedJson<T>(response, token);
};
export const getRuns = async (token: string, signal?: AbortSignal): Promise<AgentRun[]> =>
  (await readRunEndpoint<{ runs: AgentRun[] }>(token, '/api/runs', signal)).runs;
export const getRun = async (token: string, id: string, signal?: AbortSignal): Promise<AgentRun> =>
  (await readRunEndpoint<{ run: AgentRun }>(token, '/api/runs/' + encodeURIComponent(id), signal))
    .run;
export const getRunAudit = async (
  token: string,
  id: string,
  signal?: AbortSignal,
): Promise<RunAuditEvent[]> =>
  (
    await readRunEndpoint<{ events: RunAuditEvent[] }>(
      token,
      '/api/runs/' + encodeURIComponent(id) + '/audit',
      signal,
    )
  ).events;
export const getRunProviderStatus = (
  token: string,
  signal?: AbortSignal,
): Promise<RunProviderStatus> => readRunEndpoint(token, '/api/ai/status', signal);
const writeRunEndpoint = async (
  token: string,
  path: string,
  body: unknown,
  signal?: AbortSignal,
  key?: string,
  extraHeaders: Record<string, string> = {},
): Promise<AgentRun> => {
  const response = await authenticatedFetch(API_URL + path, {
    method: 'POST',
    signal,
    headers: {
      ...authHeaders(token),
      ...(key ? { 'Idempotency-Key': key } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new RunApiError(
      response.status,
      await getErrorMessage(response, 'Unable to update run', token),
    );
  return (await readAuthenticatedJson<{ run: AgentRun }>(response, token)).run;
};
export const createRun = (token: string, input: RunInput, key: string, signal?: AbortSignal) =>
  writeRunEndpoint(
    token,
    '/api/runs',
    { taskId: input.taskId, agentId: input.agentId, input: input.input },
    signal,
    key,
  );
export const executeRun = (
  token: string,
  id: string,
  mode: RunExecutionMode,
  includeProject = false,
  signal?: AbortSignal,
  workflow: RunWorkflow = 'draft',
  researchSources?: SuppliedResearchSource[],
  // A visitor's own Gemini key for a hosted run, sent only in this header (KAN-83), or the
  // chosen bring-your-own-key provider, model and an optional tab-only key (KAN-85).
  hosted?: string | { provider: string; model: string; key?: string },
) =>
  writeRunEndpoint(
    token,
    '/api/runs/' + encodeURIComponent(id) + '/execute',
    {
      mode,
      includeProject,
      ...(workflow !== 'draft' && { workflow }),
      ...(workflow === 'research' && { researchSources: researchSources ?? [] }),
    },
    signal,
    undefined,
    mode !== 'hosted' || !hosted
      ? {}
      : typeof hosted === 'string'
        ? { 'X-AI-Provider-Key': hosted }
        : {
            'X-AI-Provider': hosted.provider,
            'X-AI-Model': hosted.model,
            ...(hosted.key && { 'X-AI-Provider-Key': hosted.key }),
          },
  );
// Local mode (KAN-86): the model call a browser run is waiting on, or null when none is waiting.
export const getBrowserPrompt = async (
  token: string,
  id: string,
  signal?: AbortSignal,
): Promise<BrowserPrompt | null> => {
  const response = await authenticatedFetch(
    API_URL + '/api/runs/' + encodeURIComponent(id) + '/browser-prompt',
    { signal, headers: authHeaders(token) },
  );
  if (response.status === 204) return null;
  if (!response.ok)
    throw new RunApiError(
      response.status,
      await getErrorMessage(response, 'Unable to reach the run', token),
    );
  return (await readAuthenticatedJson<{ prompt: BrowserPrompt }>(response, token)).prompt;
};
export const postBrowserResult = async (
  token: string,
  id: string,
  body: { attemptId: string } & (LocalAnswer | { error: 'unavailable' | 'invalid-output' }),
  signal?: AbortSignal,
) => {
  const response = await authenticatedFetch(
    API_URL + '/api/runs/' + encodeURIComponent(id) + '/browser-result',
    {
      method: 'POST',
      signal,
      headers: authHeaders(token),
      body: JSON.stringify(body),
    },
  );
  if (!response.ok)
    throw new RunApiError(
      response.status,
      await getErrorMessage(response, 'Unable to send the local answer', token),
    );
};
export const cancelRun = (token: string, id: string, signal?: AbortSignal) =>
  writeRunEndpoint(token, '/api/runs/' + encodeURIComponent(id) + '/cancel', {}, signal);
