import { afterEach, describe, expect, it, vi } from 'vitest';
import * as runs from '../api/runs';
import * as local from './localOllama';
import { executeBrowserRun } from './localRun';

vi.mock('../api/runs', () => ({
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
