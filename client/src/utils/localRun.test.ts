import { afterEach, describe, expect, it, vi } from 'vitest';
import * as runs from '../api/runs';
import * as local from './localOllama';
import { executeBrowserRun } from './localRun';

vi.mock('../api/runs', () => ({
  RunApiError: class RunApiError extends Error {
    constructor(
      public readonly status: number,
      message: string,
    ) {
      super(message);
    }
  },
  executeRun: vi.fn(),
  getBrowserPrompt: vi.fn(),
  postBrowserResult: vi.fn(async () => undefined),
}));
afterEach(() => vi.restoreAllMocks());

const base = {
  token: 't',
  id: 'run-1',
  includeProject: false,
  workflow: 'draft' as const,
  baseUrl: 'http://127.0.0.1:11434',
  model: 'llama3.2',
  pollMs: 1,
};
const prompt = {
  attemptId: '0f8fad5b-d9cb-469f-a165-70867728950e',
  kind: 'chat' as const,
  messages: [{ role: 'user' as const, content: 'x' }],
};

describe('executeBrowserRun (KAN-86)', () => {
  it('says an over-long answer was too long, not that the model failed', async () => {
    let fail: (error: Error) => void = () => {};
    vi.mocked(runs.executeRun).mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }) as never,
    );
    vi.mocked(runs.getBrowserPrompt).mockResolvedValue(prompt);
    vi.spyOn(local, 'runLocalModel').mockResolvedValue({ text: 'Long draft' });
    vi.mocked(runs.postBrowserResult)
      .mockImplementationOnce(async () => {
        throw new runs.RunApiError(413, 'Request body too large');
      })
      .mockImplementationOnce(async () => {
        fail(new Error('Run draft execution failed'));
      });
    await expect(executeBrowserRun(base)).rejects.toThrow(/longer than TaskForge can keep/);
  });

  it('keeps the server’s own message when the run had already ended', async () => {
    let fail: (error: Error) => void = () => {};
    vi.mocked(runs.executeRun).mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }) as never,
    );
    vi.mocked(runs.getBrowserPrompt).mockResolvedValue(prompt);
    vi.spyOn(local, 'runLocalModel').mockResolvedValue({ text: 'Late draft' });
    vi.mocked(runs.postBrowserResult).mockImplementation(async () => {
      fail(new Error('Your local model took too long.'));
      throw new runs.RunApiError(409, 'No longer waiting');
    });
    await expect(executeBrowserRun(base)).rejects.toThrow('Your local model took too long.');
  });

  it('stops asking for prompts when the page aborts the run', async () => {
    const controller = new AbortController();
    vi.mocked(runs.executeRun).mockImplementation(
      (_t, _i, _m, _p, signal) =>
        new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(new Error('aborted')));
        }) as never,
    );
    vi.mocked(runs.getBrowserPrompt).mockResolvedValue(null);
    const running = executeBrowserRun({ ...base, signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await expect(running).rejects.toThrow('aborted');
    const calls = vi.mocked(runs.getBrowserPrompt).mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(vi.mocked(runs.getBrowserPrompt).mock.calls.length).toBe(calls);
  });

  it('answers the waiting prompt with the local model while the run is open', async () => {
    let finish: (value: unknown) => void = () => {};
    vi.mocked(runs.executeRun).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
    );
    vi.mocked(runs.getBrowserPrompt).mockResolvedValueOnce(null).mockResolvedValue(prompt);
    vi.spyOn(local, 'runLocalModel').mockResolvedValue({ text: 'Local draft' });
    vi.mocked(runs.postBrowserResult).mockImplementation(async () => {
      finish({ id: 'run-1', status: 'awaiting-approval' });
    });
    await expect(executeBrowserRun(base)).resolves.toMatchObject({ status: 'awaiting-approval' });
    expect(runs.executeRun).toHaveBeenCalledWith(
      't',
      'run-1',
      'browser',
      false,
      undefined,
      'draft',
      undefined,
    );
    expect(runs.postBrowserResult).toHaveBeenCalledWith('t', 'run-1', {
      attemptId: prompt.attemptId,
      text: 'Local draft',
    });
  });

  it('tells the server at once and explains the local problem when Ollama cannot be reached', async () => {
    let fail: (error: Error) => void = () => {};
    vi.mocked(runs.executeRun).mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }) as never,
    );
    vi.mocked(runs.getBrowserPrompt).mockResolvedValue(prompt);
    vi.spyOn(local, 'runLocalModel').mockRejectedValue(new local.LocalModelError('origin-blocked'));
    vi.mocked(runs.postBrowserResult).mockImplementation(async () => {
      fail(new Error('Your browser could not reach Ollama on your computer.'));
    });
    await expect(executeBrowserRun(base)).rejects.toThrow(/OLLAMA_ORIGINS/);
    expect(runs.postBrowserResult).toHaveBeenCalledWith('t', 'run-1', {
      attemptId: prompt.attemptId,
      error: 'unavailable',
    });
  });
});
